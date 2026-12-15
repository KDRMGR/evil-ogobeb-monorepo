-- Run with: scripts/db/replay_migrations.sh scripts/db/tests/leader_bonus_rewards_test.sql
-- Proves 20261208100000: a Leader bonus (3 piggy bank, 4 daily board, 5 weekly board) is paid once per round, only when it is small against what the player really bet on that game
-- (1% for the piggy bank, 50% for a board, counting the rewards already paid), without the 6-hour rule of an ordinary win; 6 and unknown kinds are still refused; bets and ordinary
-- wins behave as before. The last line must read failed = 0.
insert into auth.users (id, email) values ('b1000000-0000-0000-0000-0000000000b2', 'p1@x'), ('e1000000-0000-0000-0000-0000000000e6', 'super@x');
insert into public.staff_roles (user_id, role) values ('e1000000-0000-0000-0000-0000000000e6', 'super_admin');
update public.profiles set date_of_birth = '1990-01-01' where id = 'b1000000-0000-0000-0000-0000000000b2';
insert into public.wallet_ledger (profile_id, kind, currency, amount, reference_table, note) values ('b1000000-0000-0000-0000-0000000000b2', 'purchase', 'coins', 100000, 'coin_purchases', 'funds');
select set_config('request.jwt.claim.sub', 'e1000000-0000-0000-0000-0000000000e6', false);
update public.app_config set feature_flags = coalesce(feature_flags, '{}'::jsonb) || '{"games_enabled": true, "leader_games_enabled": true}'::jsonb where id;
select set_config('request.jwt.claim.sub', '', false);
update public.game_config set max_bet = 100000, daily_loss_limit = 0, daily_win_limit = 0, max_payout_multiple = 10 where id;

create temp table u as select p ->> 'uid' as uid, p ->> 'token' as tok from (select public.leader_issue_token('b1000000-0000-0000-0000-0000000000b2') as p) x;
create temp table res (name text, ok boolean);
create or replace function pg_temp.go(p_order text, p_game text, p_round text, p_coin bigint, p_type int, p_reward int) returns jsonb language sql as
  $$ select public.leader_apply_coin(uid, tok, p_order, p_game, p_round, p_coin, p_type, p_reward, '1', '0') from u $$;
create or replace function pg_temp.coins() returns bigint language sql as $$ select coins from public.wallets where profile_id = 'b1000000-0000-0000-0000-0000000000b2' $$;
create or replace function pg_temp.row(p_order text) returns public.game_transactions language sql as $$ select * from public.game_transactions where transaction_id = 'leader:' || p_order $$;
-- an older round written straight into the history (no wallet change): what the player did days ago
create or replace function pg_temp.past(p_order text, p_game text, p_type int, p_coin bigint, p_age interval, p_ext text default 'leader') returns void language sql as $$
  insert into public.game_transactions (transaction_id, profile_id, game_uid, game_id, game_type, type, coin, status, reason, ext, created_at)
  select 'leader:' || p_order, 'b1000000-0000-0000-0000-0000000000b2', uid::bigint, 'leader:' || p_game, 'leader:' || p_game, p_type, p_coin, 'ok', 'success', p_ext, now() - p_age from u
$$;
-- one statement per step, then one statement to judge it: a single statement would not see what its own call wrote
create temp table a (r jsonb, before bigint);
create or replace function pg_temp.step(p_order text, p_game text, p_round text, p_coin bigint, p_type int, p_reward int) returns void language plpgsql as $$
declare v_before bigint; v_r jsonb;
begin
  v_before := pg_temp.coins();
  v_r := pg_temp.go(p_order, p_game, p_round, p_coin, p_type, p_reward);
  delete from a;
  insert into a values (v_r, v_before);
end $$;
create or replace function pg_temp.paid(p_amount bigint) returns boolean language sql as $$ select (r ->> 'ok')::boolean and pg_temp.coins() = before + p_amount and (r ->> 'coin')::bigint = pg_temp.coins() from a $$;
create or replace function pg_temp.refused(p_code int, p_msg text) returns boolean language sql as $$ select not (r ->> 'ok')::boolean and (r ->> 'code')::int = p_code and r ->> 'msg' = p_msg and pg_temp.coins() = before from a $$;

select pg_temp.step('n1', '101', 'day-1', 10, 2, 3);
insert into res select '1 a piggy bank claim with no bet on the game is refused and kept', pg_temp.refused(10002, 'reward without a bet') and (pg_temp.row('n1')).status = 'rejected';

select pg_temp.step('bet-101', '101', 'r1', 10000, 1, 2);
insert into res select '2 a bet still takes the coins', pg_temp.paid(-10000);

select pg_temp.step('p1', '101', 'day-1', 50, 2, 3);
insert into res select '3 a piggy bank of 0.5% is paid', pg_temp.paid(50);
insert into res select '3b it is marked as a bonus and has a game_win ledger row',
  (pg_temp.row('p1')).ext = 'leader:reward:3' and (pg_temp.row('p1')).status = 'ok' and (pg_temp.row('p1')).type = 1
  and (select count(*) = 1 from public.wallet_ledger where kind = 'game_win' and note = 'leader:101' and amount = 50);

select pg_temp.step('p1-again', '101', 'day-1', 1, 2, 3);
insert into res select '4 the same round again under a new order id is not paid', pg_temp.refused(10003, 'reward already claimed');
select pg_temp.step('p1', '101', 'day-1', 50, 2, 3);
insert into res select '5 the same order id again is a repeat', pg_temp.refused(10003, 'repeat order');

select pg_temp.step('p2', '101', 'day-2', 51, 2, 3);
insert into res select '6 the rewards already paid count: 50 + 51 is over 1% of 10000', pg_temp.refused(10002, 'reward above its limit');
select pg_temp.step('p3', '101', 'day-3', 50, 2, 3);
insert into res select '7 exactly 1% is paid', pg_temp.paid(50);

select pg_temp.past('old-103', '103', 0, 10000, interval '2 days');
select pg_temp.step('p103', '103', 'day-1', 50, 2, 3);
insert into res select '8 a bet two days ago backs a piggy bank (no 6-hour rule)', pg_temp.paid(50);
select pg_temp.step('w103', '103', 'r9', 50, 2, 2);
insert into res select '9 an ordinary win still needs a bet in the last 6 hours', pg_temp.refused(10002, 'win without a bet');

select pg_temp.past('old-104', '104', 0, 10000, interval '8 days');
select pg_temp.step('p104', '104', 'day-1', 50, 2, 3);
insert into res select '10 a bet 8 days old is too old for the piggy bank', pg_temp.refused(10002, 'reward without a bet');
select pg_temp.step('k104', '104', 'week-1', 5000, 2, 5);
insert into res select '11 but it backs a weekly board prize (22 days), up to 50%', pg_temp.paid(5000);
select pg_temp.past('old-105', '105', 0, 10000, interval '23 days');
select pg_temp.step('k105', '105', 'week-1', 1, 2, 5);
insert into res select '12 a bet 23 days old backs nothing', pg_temp.refused(10002, 'reward without a bet');

select pg_temp.step('d1', '101', 'day-1', 5000, 2, 4);
insert into res select '13 a daily board prize of 50% is paid; the piggy bank claims do not count against it', pg_temp.paid(5000);
select pg_temp.step('d2', '101', 'day-2', 1, 2, 4);
insert into res select '14 one coin more is over the board limit', pg_temp.refused(10002, 'reward above its limit');

select pg_temp.step('x106', '106', 'day-1', 1, 2, 3);
insert into res select '15 bets on one game do not back a reward on another', pg_temp.refused(10002, 'reward without a bet');

select pg_temp.past('old-107', '107', 0, 10000, interval '1 day');
select pg_temp.past('paid-107', '107', 1, 100, interval '6 days', 'leader:reward:3');
select pg_temp.step('p107', '107', 'day-1', 100, 2, 3);
insert into res select '16 a piggy bank paid 6 days ago no longer counts', pg_temp.paid(100);
select pg_temp.past('old-108', '108', 0, 10000, interval '1 day');
select pg_temp.past('paid-108', '108', 1, 100, interval '4 days', 'leader:reward:3');
select pg_temp.step('p108', '108', 'day-1', 1, 2, 3);
insert into res select '17 one paid 4 days ago still counts', pg_temp.refused(10002, 'reward above its limit');

select pg_temp.step('n6', '101', 'day-9', 1, 2, 6);
insert into res select '18 a newcomer reward (6) is still refused', pg_temp.refused(4005, 'reward type is not accepted');
select pg_temp.step('n7', '101', 'day-9', 1, 2, 7);
insert into res select '19 an unknown kind is refused', pg_temp.refused(4005, 'reward type is not accepted');

select pg_temp.step('w101', '101', 'r1', 20000, 2, 2);
insert into res select '20 an ordinary win after a recent bet is paid as before', pg_temp.paid(20000) and (pg_temp.row('w101')).ext = 'leader';
select pg_temp.step('bet-rt3', '101', 'r2', 100, 1, 3);
insert into res select '21 a bet that carries rewardType 3 is just a bet', pg_temp.paid(-100) and (pg_temp.row('bet-rt3')).ext = 'leader';

select pg_temp.past('old-109', '109', 0, 10000, interval '1 day');
update public.app_config set feature_flags = feature_flags || '{"leader_games_enabled": false}'::jsonb where id;
select pg_temp.step('p109', '109', 'day-1', 50, 2, 3);
insert into res select '22 a bonus already earned is paid while the games are paused, like a win', pg_temp.paid(50);

insert into res select '23 a wrong token claims nothing',
  (public.leader_apply_coin(uid, 'forged', 'forged', '101', 'day-5', 1, 2, 3, '', '') ->> 'code')::int = 10001 from u;
insert into res select '23b no row was written for it', not exists (select 1 from public.game_transactions where transaction_id = 'leader:forged');
insert into res select '24 app users and anon cannot call the function',
  not has_function_privilege('authenticated', 'public.leader_apply_coin(text, text, text, text, text, bigint, integer, integer, text, text)', 'execute')
  and not has_function_privilege('anon', 'public.leader_apply_coin(text, text, text, text, text, bigint, integer, integer, text, text)', 'execute');
insert into res select '25 every wallet equals its ledger',
  not exists (select 1 from public.wallets w where w.coins <> coalesce((select sum(amount) from public.wallet_ledger l where l.profile_id = w.profile_id and l.currency = 'coins'), 0));

select name, ok from res order by split_part(name, ' ', 1);
select count(*) filter (where ok) as passed, count(*) filter (where ok is not true) as failed from res;
