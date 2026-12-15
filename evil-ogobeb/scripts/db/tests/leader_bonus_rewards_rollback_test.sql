-- Run with: scripts/db/replay_migrations.sh scripts/db/tests/leader_bonus_rewards_rollback_test.sql
-- Proves supabase/rollbacks/20261208100000_down.sql: bonuses are refused again, bets and ordinary wins still work, coins already paid stay, a second run is harmless and the
-- migration applies again. Every line prints ok = t.
insert into auth.users (id, email) values ('b1000000-0000-0000-0000-0000000000b2', 'p1@x'), ('e1000000-0000-0000-0000-0000000000e6', 'super@x');
insert into public.staff_roles (user_id, role) values ('e1000000-0000-0000-0000-0000000000e6', 'super_admin');
update public.profiles set date_of_birth = '1990-01-01' where id = 'b1000000-0000-0000-0000-0000000000b2';
insert into public.wallet_ledger (profile_id, kind, currency, amount, reference_table, note) values ('b1000000-0000-0000-0000-0000000000b2', 'purchase', 'coins', 100000, 'coin_purchases', 'funds');
select set_config('request.jwt.claim.sub', 'e1000000-0000-0000-0000-0000000000e6', false);
update public.app_config set feature_flags = coalesce(feature_flags, '{}'::jsonb) || '{"games_enabled": true, "leader_games_enabled": true}'::jsonb where id;
select set_config('request.jwt.claim.sub', '', false);
update public.game_config set max_bet = 100000, daily_loss_limit = 0, daily_win_limit = 0, max_payout_multiple = 10 where id;
create temp table u as select p ->> 'uid' as uid, p ->> 'token' as tok from (select public.leader_issue_token('b1000000-0000-0000-0000-0000000000b2') as p) x;
create or replace function pg_temp.go(p_order text, p_round text, p_coin bigint, p_type int, p_reward int) returns int language sql as
  $$ select (public.leader_apply_coin(uid, tok, p_order, '101', p_round, p_coin, p_type, p_reward, '1', '0') ->> 'code')::int from u $$;

select '1 before: a bet and a piggy bank work' as check, pg_temp.go('b1', 'r1', 10000, 1, 2) = 0 and pg_temp.go('p1', 'day-1', 50, 2, 3) = 0 as ok;
\i supabase/rollbacks/20261208100000_down.sql
select '2 rolled back: a piggy bank is refused again (4005)' as check, pg_temp.go('p2', 'day-2', 10, 2, 3) = 4005 as ok;
select '3 bets and ordinary wins still work' as check, pg_temp.go('b2', 'r2', 100, 1, 2) = 0 and pg_temp.go('w1', 'r2', 100, 2, 2) = 0 as ok;
select '4 the bonus already paid stays paid' as check, (select count(*) = 1 from public.wallet_ledger where kind = 'game_win' and amount = 50) as ok;
\i supabase/rollbacks/20261208100000_down.sql
select '5 a second rollback is harmless' as check, pg_temp.go('p3', 'day-3', 10, 2, 3) = 4005 as ok;
\i supabase/migrations/20261208100000_leader_bonus_rewards.sql
select '6 re-applied: a piggy bank is paid again' as check, pg_temp.go('p4', 'day-4', 10, 2, 3) = 0 as ok;
select '7 still closed to app users' as check, not has_function_privilege('authenticated', 'public.leader_apply_coin(text, text, text, text, text, bigint, integer, integer, text, text)', 'execute') as ok;
