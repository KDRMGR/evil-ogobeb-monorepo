-- Leader games: pay the company's bonus rewards (2026-12-08). Until now only `rewardType` 2 (an ordinary win) was paid; a piggy bank (3), daily leaderboard (4) or weekly leaderboard (5)
-- claim was answered "reward type is not accepted" (4005), kept as `rejected`, and the player got nothing. This replaces the BODY of leader_apply_coin only: same name, arguments,
-- answer shape and grants; no table changes; bets and ordinary wins behave exactly as before. A newcomer task reward (6) is still refused: it has never been sent.
-- Claims refused before this stay refused (a retry of the same orderId answers 10003): paying them is a separate decision.
-- Down script: supabase/rollbacks/20261208100000_down.sql. Test: scripts/db/tests/leader_bonus_rewards_test.sql.
set local lock_timeout = '5s';

create or replace function public.leader_apply_coin(
  p_uid text,
  p_token text,
  p_order_id text,
  p_game_id text,
  p_round_id text,
  p_coin bigint,
  p_type integer,
  p_reward_type integer default 2,
  p_win_id text default null,
  p_room_id text default null
) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_chk jsonb;
  v_profile uuid;
  v_uid bigint;
  v_cfg public.game_config%rowtype;
  v_tx public.game_transactions%rowtype;
  v_claimed uuid;
  v_coins bigint;
  v_bets bigint;
  v_net bigint;
  v_balance bigint;
  v_reason text;
  v_code integer;
  v_type integer;
  v_reward integer := coalesce(p_reward_type, 2);
  v_bonus boolean := p_type = 2 and coalesce(p_reward_type, 2) in (3, 4, 5);
  v_round text := left(coalesce(p_round_id, ''), 200);
  v_ext text;
  v_percent integer;
  v_bet_days integer;
  v_paid_days integer;
  v_paid bigint;
  v_tid text := 'leader:' || coalesce(p_order_id, '');
  v_gtype text := 'leader:' || coalesce(p_game_id, '');
begin
  if p_order_id is null or length(btrim(p_order_id)) = 0 or length(p_order_id) > 120
     or p_game_id is null or length(btrim(p_game_id)) = 0 or length(p_game_id) > 40
     or p_type is null or p_type not in (1, 2)
     or p_coin is null or p_coin < 0 or (p_type = 1 and p_coin = 0) then
    return jsonb_build_object('ok', false, 'code', 4005, 'msg', 'parameter error');
  end if;
  v_chk := public._leader_check(p_uid, p_token);
  if not (v_chk ->> 'ok')::boolean then
    return v_chk;
  end if;
  v_profile := (v_chk ->> 'profile')::uuid;
  select game_uid into v_uid from public.game_players where profile_id = v_profile;
  v_type := case when p_type = 1 then 0 else 1 end;   -- game_transactions: 0 = bet, 1 = win
  -- a bonus (or a refused reward of another kind) is told apart from an ordinary round by `ext`
  v_ext := case when p_type = 2 and v_reward <> 2 then 'leader:reward:' || v_reward else 'leader' end;

  -- claim the order first: a repeat (or a parallel twin) waits here and then gets the stored answer
  insert into public.game_transactions (transaction_id, profile_id, game_uid, game_id, game_type, type, coin, remark, ext)
  -- game_id gets a prefix on purpose: a plain number would be read by the win-notice trigger and the game reports as a Tulasi game id (a wrong name / picture on the strip)
  values (v_tid, v_profile, v_uid, left('leader:' || p_game_id, 40), v_gtype, v_type, p_coin, left(p_round_id, 200), v_ext)
  on conflict (transaction_id) do nothing
  returning id into v_claimed;
  if v_claimed is null then
    select * into v_tx from public.game_transactions where transaction_id = v_tid;
    if v_tx.profile_id is distinct from v_profile then
      return jsonb_build_object('ok', false, 'code', 4005, 'msg', 'order belongs to someone else');
    end if;
    return jsonb_build_object('ok', false, 'code', 10003, 'msg', 'repeat order',
                              'coin', coalesce(v_tx.balance_after, (select coins from public.wallets where profile_id = v_profile)), 'repeat', true);
  end if;

  select coins into v_coins from public.wallets where profile_id = v_profile for update;   -- one change per person at a time
  select * into v_cfg from public.game_config where id;

  if v_coins is null then
    v_reason := 'no wallet'; v_code := 4005;
  elsif p_type = 1 then
    -- a bet
    if not public._leader_enabled() then
      v_reason := 'games are paused'; v_code := 10002;
    elsif v_cfg.max_bet > 0 and p_coin > v_cfg.max_bet then
      v_reason := 'bet above the limit'; v_code := 10002;
    elsif v_coins < p_coin then
      v_reason := 'insufficient balance'; v_code := 4004;
    else
      select coalesce(sum(case when type = 0 then coin else -coin end), 0) into v_net
        from public.game_transactions
       where profile_id = v_profile and status = 'ok' and created_at > now() - interval '24 hours';
      if v_cfg.daily_loss_limit > 0 and v_net + p_coin > v_cfg.daily_loss_limit then
        v_reason := 'daily limit reached'; v_code := 10002;
      elsif v_cfg.daily_win_limit > 0 and -v_net >= v_cfg.daily_win_limit then
        v_reason := 'daily limit reached'; v_code := 10002;
      end if;
    end if;
  elsif v_bonus then
    -- a bonus their game pays out: 3 piggy bank, 4 daily leaderboard, 5 weekly leaderboard. It is claimed on a LATER day than the play that earned it, so the
    -- "a bet in the last 6 hours" rule of an ordinary win does not fit. Instead it must be paid once per round (their roundId is the day of the claim) and be
    -- small against what this player really bet on this game. Their piggy bank is 0.5% of the day's bets; the limit is 1%. A leaderboard prize may be at most 50%.
    -- The rewards already paid are counted over a shorter span than the bets, because they are earned by bets made before them.
    v_percent   := case v_reward when 3 then 1 else 50 end;
    v_bet_days  := case v_reward when 3 then 7 when 4 then 8 else 22 end;
    v_paid_days := case v_reward when 5 then 8 else 5 end;
    if exists (select 1 from public.game_transactions
                where profile_id = v_profile and created_at > now() - interval '30 days' and status = 'ok'
                  and game_type = v_gtype and ext = v_ext and coalesce(remark, '') = v_round) then
      v_reason := 'reward already claimed'; v_code := 10003;
    else
      select coalesce(sum(coin) filter (where type = 0), 0), coalesce(sum(coin) filter (where type = 1 and ext = v_ext and created_at > now() - make_interval(days => v_paid_days)), 0)
        into v_bets, v_paid
        from public.game_transactions
       where profile_id = v_profile and created_at > now() - make_interval(days => v_bet_days) and status = 'ok' and game_type = v_gtype;
      if p_coin > 0 and v_bets = 0 then
        v_reason := 'reward without a bet'; v_code := 10002;
      elsif (v_paid + p_coin) * 100 > v_bets * v_percent then
        v_reason := 'reward above its limit'; v_code := 10002;
      end if;
    end if;
  elsif v_reward <> 2 then
    v_reason := 'reward type is not accepted'; v_code := 4005;
  else
    -- a win: only after a bet on this game, and not out of proportion to what was bet
    select coalesce(sum(coin), 0) into v_bets
      from public.game_transactions
     where profile_id = v_profile and status = 'ok' and type = 0 and game_type = v_gtype and created_at > now() - interval '6 hours';
    if p_coin > 0 and v_bets = 0 then
      v_reason := 'win without a bet'; v_code := 10002;
    elsif p_coin > v_bets * v_cfg.max_payout_multiple then
      v_reason := 'win above the payout limit'; v_code := 10002;
    end if;
  end if;

  if v_reason is not null then
    update public.game_transactions set status = 'rejected', reason = v_reason, balance_after = v_coins where id = v_claimed;
    return jsonb_build_object('ok', false, 'code', v_code, 'msg', v_reason, 'coin', v_coins);
  end if;

  if p_coin > 0 then
    insert into public.wallet_ledger (profile_id, kind, currency, amount, reference_table, reference_id, note)
    values (v_profile, case when p_type = 1 then 'game_bet' else 'game_win' end, 'coins',
            case when p_type = 1 then -p_coin else p_coin end, 'game_transactions', v_claimed, left(v_gtype, 60));
  end if;
  select coins into v_balance from public.wallets where profile_id = v_profile;
  update public.game_transactions set status = 'ok', reason = 'success', balance_after = v_balance where id = v_claimed;
  return jsonb_build_object('ok', true, 'code', 0, 'msg', 'success', 'coin', v_balance);
end;
$$;
revoke execute on function public.leader_apply_coin(text, text, text, text, text, bigint, integer, integer, text, text) from public, anon, authenticated;
grant execute on function public.leader_apply_coin(text, text, text, text, text, bigint, integer, integer, text, text) to service_role;
