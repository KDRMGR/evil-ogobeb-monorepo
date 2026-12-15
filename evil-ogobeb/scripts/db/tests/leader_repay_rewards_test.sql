-- Run with: scripts/db/replay_migrations.sh scripts/db/tests/leader_repay_rewards_test.sql
-- Proves 20261208110000 (repayment of refused Leader rewards), its undo, and 20261208120000 (payout limit 100) with its undo. The last line must read failed = 0.
insert into auth.users (id, email) values ('b1000000-0000-0000-0000-0000000000b2', 'p1@x'), ('b2000000-0000-0000-0000-0000000000b3', 'p2@x');
create temp table res (name text, ok boolean);
create or replace function pg_temp.p(n int) returns uuid language sql as $$ select case n when 1 then 'b1000000-0000-0000-0000-0000000000b2'::uuid else 'b2000000-0000-0000-0000-0000000000b3'::uuid end $$;
create or replace function pg_temp.coins(n int) returns bigint language sql as $$ select coins from public.wallets where profile_id = pg_temp.p(n) $$;
-- history written straight in, the way the old function left it (no wallet change)
create or replace function pg_temp.row(p_order text, n int, p_game text, p_type int, p_coin bigint, p_status text, p_reason text, p_ext text, p_round text, p_age interval) returns void language sql as $$
  insert into public.game_transactions (transaction_id, profile_id, game_uid, game_id, game_type, type, coin, status, reason, ext, remark, created_at)
  values ('leader:' || p_order, pg_temp.p(n), 10000 + n, 'leader:' || p_game, 'leader:' || p_game, p_type, p_coin, p_status, p_reason, p_ext, p_round, now() - p_age)
$$;
create or replace function pg_temp.refused(p_order text, n int, p_game text, p_coin bigint, p_round text, p_age interval default interval '2 days') returns void language sql as
  $$ select pg_temp.row(p_order, n, p_game, 1, p_coin, 'rejected', 'reward type is not accepted', 'leader', p_round, p_age) $$;
create or replace function pg_temp.bet(p_order text, n int, p_game text, p_coin bigint, p_age interval default interval '3 days') returns void language sql as
  $$ select pg_temp.row(p_order, n, p_game, 0, p_coin, 'ok', 'success', 'leader', 'r', p_age) $$;

select pg_temp.bet('b-101', 1, '101', 100000);
select pg_temp.bet('b-102', 2, '102', 1000);
select pg_temp.refused('a', 1, '101', 500, 'day-1');                       -- owed
select pg_temp.refused('a-twice', 1, '101', 500, 'day-1', interval '1 day'); -- the same claim again
select pg_temp.refused('b', 1, '101', 6000, 'day-1');                      -- same day, another prize (a board): owed, and big enough for a strip
select pg_temp.refused('c', 2, '102', 500, 'day-1');                       -- exactly half of what they bet: owed
select pg_temp.refused('d', 2, '102', 501, 'day-2');                       -- more than half: not backed
select pg_temp.refused('e', 2, '103', 5, 'day-1');                         -- never bet on that game
select pg_temp.refused('f', 1, '101', 70, 'day-3');                        -- claimed again and paid after the fix
select pg_temp.row('f-paid', 1, '101', 1, 70, 'ok', 'success', 'leader:reward:3', 'day-3', interval '1 hour');
select pg_temp.row('other-reason', 1, '101', 1, 900, 'rejected', 'win above the payout limit', 'leader', 'r', interval '2 days');
select pg_temp.row('newcomer', 1, '101', 1, 900, 'rejected', 'reward type is not accepted', 'leader:reward:6', 'r', interval '2 days');
select pg_temp.row('bet-refused', 1, '101', 0, 900, 'rejected', 'daily limit reached', 'leader', 'r', interval '2 days');

create temp table before as select pg_temp.coins(1) as c1, pg_temp.coins(2) as c2, (select count(*) from public.notifications) as notes, (select count(*) from public.game_win_notices) as strips,
  (select count(*) from public.game_transactions where status = 'rejected') as rejected;
create temp table run1 as select * from public._repay_refused_leader_rewards();

insert into res select '1 player 1 gets both prizes that are owed (500 + 6000)', pg_temp.coins(1) = c1 + 6500 from before;
insert into res select '2 player 2 gets the one that is exactly half of their bets', pg_temp.coins(2) = c2 + 500 from before;
insert into res select '3 the summary: 3 repaid (7000), 1 twice, 1 already paid, 2 not backed',
  (select claims = 3 and coins = 7000 from run1 where outcome = 'repaid') and (select claims = 1 from run1 where outcome = 'same claim twice')
  and (select claims = 1 from run1 where outcome = 'already paid') and (select claims = 2 from run1 where outcome = 'not backed by bets') and (select count(*) = 4 from run1);
insert into res select '4 every claim looked at is logged with its reason', (select count(*) = 7 and count(*) filter (where paid) = 3 from public.leader_reward_repayments);
insert into res select '5 the coins are ordinary game_win rows pointing at the refused claim',
  (select count(*) = 3 from public.wallet_ledger l join public.game_transactions t on t.id = l.reference_id where l.kind = 'game_win' and l.currency = 'coins' and t.status = 'rejected' and l.note = t.game_type and l.amount = t.coin);
insert into res select '6 no notification and no win strip', (select count(*) from public.notifications) = notes and (select count(*) from public.game_win_notices) = strips from before;
insert into res select '7 the old records are still rejected', (select count(*) from public.game_transactions where status = 'rejected') = rejected from before;

create temp table run2 as select * from public._repay_refused_leader_rewards();
insert into res select '8 running it again pays nothing', not exists (select 1 from run2) and pg_temp.coins(1) = c1 + 6500 and pg_temp.coins(2) = c2 + 500 from before;
insert into res select '9 app users cannot run it or read the log',
  not has_function_privilege('authenticated', 'public._repay_refused_leader_rewards()', 'execute') and not has_function_privilege('anon', 'public._repay_refused_leader_rewards()', 'execute')
  and not has_table_privilege('authenticated', 'public.leader_reward_repayments', 'select');
insert into res select '10 every wallet equals its ledger',
  not exists (select 1 from public.wallets w where w.coins <> coalesce((select sum(amount) from public.wallet_ledger l where l.profile_id = w.profile_id and l.currency = 'coins'), 0));

-- undo: player 2 has spent most of it, so only what is left comes back
insert into public.wallet_ledger (profile_id, kind, currency, amount, reference_table, note) select pg_temp.p(2), 'game_bet', 'coins', -(pg_temp.coins(2) - 100), 'game_transactions', 'spent';
\i supabase/rollbacks/20261208110000_down.sql
insert into res select '11 undone: player 1 is back where they were', pg_temp.coins(1) = c1 from before;
insert into res select '12 player 2 never goes below zero (the 100 left is taken)', pg_temp.coins(2) = 0;
\i supabase/rollbacks/20261208110000_down.sql
insert into res select '13 a second undo takes nothing more', pg_temp.coins(1) = c1 and pg_temp.coins(2) = 0 from before;
\i supabase/migrations/20261208110000_leader_repay_refused_rewards.sql
insert into res select '14 applying it again never pays the same claim twice', pg_temp.coins(1) = c1 and pg_temp.coins(2) = 0 from before;

-- the payout limit
update public.game_config set max_payout_multiple = 100000 where id;
\i supabase/migrations/20261208120000_game_payout_limit_100.sql
insert into res select '15 the limit goes from 100,000 to 100', (select max_payout_multiple = 100 from public.game_config);
update public.game_config set max_payout_multiple = 60 where id;
\i supabase/migrations/20261208120000_game_payout_limit_100.sql
insert into res select '16 a lower value set on the panel is not raised', (select max_payout_multiple = 60 from public.game_config);
\i supabase/rollbacks/20261208120000_down.sql
insert into res select '17 the undo leaves another value alone', (select max_payout_multiple = 60 from public.game_config);
update public.game_config set max_payout_multiple = 100 where id;
\i supabase/rollbacks/20261208120000_down.sql
insert into res select '18 and puts 100,000 back after a plain apply', (select max_payout_multiple = 100000 from public.game_config);

select name, ok from res order by split_part(name, ' ', 1)::int;
select count(*) filter (where ok) as passed, count(*) filter (where ok is not true) as failed from res;
