-- Repay the Leader bonus rewards that were refused before 20261208100000 (owner, 2026-12-08: "repay the old refused rewards"). Apply AFTER 20261208100000.
-- What is repaid: every claim the old function refused with "reward type is not accepted" (those rows have ext = 'leader'; a refusal by the new function has ext = 'leader:reward:N'),
-- worked out at the moment this runs, so claims refused while the change was waiting are included. A claim is skipped (and the reason kept) when the same player, game, round and
-- amount was already counted, when it was paid again after the fix, or when the player had not bet at least twice that amount on that game in the 22 days before it.
-- The coins go in as ordinary `game_win` ledger rows: no notification, and the old game_transactions rows stay `rejected`, so no win strip fires and no daily win limit is touched.
-- Everything is logged in leader_reward_repayments, and nothing can be repaid twice. Down script: supabase/rollbacks/20261208110000_down.sql.
set local lock_timeout = '5s';

create table if not exists public.leader_reward_repayments (
  transaction_id text primary key,
  game_transaction_id uuid not null,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  game_type text not null,
  round_id text not null,
  coin bigint not null check (coin > 0),
  claimed_at timestamptz not null,
  paid boolean not null,
  why text not null,
  created_at timestamptz not null default now(),
  undone_at timestamptz
);
alter table public.leader_reward_repayments enable row level security;
revoke all on table public.leader_reward_repayments from public, anon, authenticated;

create or replace function public._repay_refused_leader_rewards() returns table (outcome text, claims bigint, coins bigint)
language plpgsql security definer set search_path = public
as $$
#variable_conflict use_column
begin
  -- decide first, without locking any wallet; the coins are written in one short step at the end
  drop table if exists pg_temp._repay;
  create temp table _repay as
  with refused as (
    select t.id, t.transaction_id, t.profile_id, t.game_type, coalesce(t.remark, '') as round_id, t.coin, t.created_at,
           row_number() over (partition by t.profile_id, t.game_type, coalesce(t.remark, ''), t.coin order by t.created_at, t.transaction_id) as nth
      from public.game_transactions t
     where t.transaction_id like 'leader:%' and t.type = 1 and t.status = 'rejected' and t.reason = 'reward type is not accepted' and t.ext = 'leader' and t.coin > 0
  )
  select r.*,
         case
           when not exists (select 1 from public.wallets w where w.profile_id = r.profile_id) then 'no wallet'
           when r.nth > 1 then 'same claim twice'
           when exists (select 1 from public.game_transactions p
                         where p.profile_id = r.profile_id and p.created_at >= r.created_at and p.game_type = r.game_type and p.status = 'ok'
                           and p.ext like 'leader:reward:%' and coalesce(p.remark, '') = r.round_id and p.coin = r.coin) then 'already paid'
           when r.coin * 2 > (select coalesce(sum(b.coin), 0) from public.game_transactions b
                               where b.profile_id = r.profile_id and b.created_at > r.created_at - interval '22 days' and b.created_at <= r.created_at
                                 and b.status = 'ok' and b.type = 0 and b.game_type = r.game_type) then 'not backed by bets'
           else 'repaid'
         end as why
    from refused r
   where not exists (select 1 from public.leader_reward_repayments x where x.transaction_id = r.transaction_id);

  insert into public.leader_reward_repayments (transaction_id, game_transaction_id, profile_id, game_type, round_id, coin, claimed_at, paid, why)
  select s.transaction_id, s.id, s.profile_id, s.game_type, s.round_id, s.coin, s.created_at, s.why = 'repaid', s.why from _repay s where s.why <> 'no wallet';

  insert into public.wallet_ledger (profile_id, kind, currency, amount, reference_table, reference_id, note)
  select s.profile_id, 'game_win', 'coins', s.coin, 'game_transactions', s.id, left(s.game_type, 60) from _repay s where s.why = 'repaid' order by s.profile_id;

  return query select s.why, count(*), coalesce(sum(s.coin), 0)::bigint from _repay s group by s.why order by s.why;
  drop table _repay;
end;
$$;
revoke execute on function public._repay_refused_leader_rewards() from public, anon, authenticated;

select * from public._repay_refused_leader_rewards();
