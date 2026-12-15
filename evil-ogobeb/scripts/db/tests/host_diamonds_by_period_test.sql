-- Run with: scripts/db/replay_migrations.sh scripts/db/tests/host_diamonds_by_period_test.sql
-- Proves (20261215100000): the total and the sender list use the app's own period starts (ist_period_start): a gift one minute before the month starts is NOT this month, one a minute after IS;
-- day <= week <= month; senders are added up per person, biggest first, with their gift count; gifts to somebody else, a ghost's gift and an unknown period ('year' means month) behave;
-- the total equals the sum of the list; an ordinary signed-in account can read it and the public (anon) cannot; the rollback runs and the migration applies again.
insert into auth.users (id, email, raw_user_meta_data) select v.id::uuid, v.email, jsonb_build_object('username', 'usr_' || split_part(v.email, '@', 1), 'name', initcap(split_part(v.email, '@', 1)))
  from (values ('00000000-0000-0000-0000-000000000001', 'host@x'), ('00000000-0000-0000-0000-000000000002', 'other@x'), ('00000000-0000-0000-0000-000000000011', 'asha@x'),
               ('00000000-0000-0000-0000-000000000012', 'bela@x'), ('00000000-0000-0000-0000-000000000013', 'ghost@x'), ('00000000-0000-0000-0000-000000000021', 'viewer@x')) v(id, email);
update public.profiles set is_ghost = true where username = 'usr_ghost';
insert into public.gifts (id, name, emoji, price_coins) values ('99999999-0000-0000-0000-000000000001', 'Rose', 'R', 10);
-- the gifts: relative to the real period starts, so the test is the same on any day
insert into public.gift_transactions (sender_id, receiver_id, gift_id, coins, created_at) values
  ('00000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000001', '99999999-0000-0000-0000-000000000001', 100, public.ist_period_start('month') + interval '1 minute'),   -- Asha, in the month
  ('00000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000001', '99999999-0000-0000-0000-000000000001', 50,  public.ist_period_start('month') + interval '2 minutes'),  -- Asha again
  ('00000000-0000-0000-0000-000000000012', '00000000-0000-0000-0000-000000000001', '99999999-0000-0000-0000-000000000001', 300, public.ist_period_start('month') + interval '3 minutes'),  -- Bela, in the month
  ('00000000-0000-0000-0000-000000000012', '00000000-0000-0000-0000-000000000001', '99999999-0000-0000-0000-000000000001', 777, public.ist_period_start('month') - interval '1 minute'),   -- Bela, LAST month: not counted
  ('00000000-0000-0000-0000-000000000013', '00000000-0000-0000-0000-000000000001', '99999999-0000-0000-0000-000000000001', 999, public.ist_period_start('month') + interval '4 minutes'),  -- a ghost: left out of the list
  ('00000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000002', '99999999-0000-0000-0000-000000000001', 5000, public.ist_period_start('month') + interval '5 minutes'); -- to another host
create table public.t_expect as select
  (select coalesce(sum(coins), 0) from public.gift_transactions where receiver_id = '00000000-0000-0000-0000-000000000001' and created_at >= public.ist_period_start('day'))   as day_total,
  (select coalesce(sum(coins), 0) from public.gift_transactions where receiver_id = '00000000-0000-0000-0000-000000000001' and created_at >= public.ist_period_start('week'))  as week_total,
  (select coalesce(sum(coins), 0) from public.gift_transactions where receiver_id = '00000000-0000-0000-0000-000000000001' and created_at >= public.ist_period_start('month')) as month_total;
grant select on public.t_expect to authenticated;
create function public.t_who(p_sub text) returns void language sql as $$ select set_config('request.jwt.claim.sub', p_sub, false) $$;
grant execute on function public.t_who(text) to authenticated;

select public.t_who('00000000-0000-0000-0000-000000000021');   -- an ordinary viewer
set role authenticated;
select '1 the month: Bela 300 (1 gift) above Asha 150 (2 gifts); the ghost, last month and the other host are out' as check, name, diamonds, gifts
  from public.host_diamond_senders('00000000-0000-0000-0000-000000000001', 'month');
select '2 the month total: 450 listed + the ghost''s 999 = 1449 (last month and the other host are out)' as check, public.host_diamond_total('00000000-0000-0000-0000-000000000001', 'month') as total;
select '3 an unknown period means month, and no period means month (expect 1449, 1449)' as check, public.host_diamond_total('00000000-0000-0000-0000-000000000001', 'year') as a, public.host_diamond_total('00000000-0000-0000-0000-000000000001') as b;
select '4 day <= week <= month (expect t)' as check,
       public.host_diamond_total('00000000-0000-0000-0000-000000000001', 'day') <= public.host_diamond_total('00000000-0000-0000-0000-000000000001', 'week')
       and public.host_diamond_total('00000000-0000-0000-0000-000000000001', 'week') <= public.host_diamond_total('00000000-0000-0000-0000-000000000001', 'month') as ordered;
select '5 each period total equals the sum read straight from the records since that period starts (expect t, t, t)' as check,
  public.host_diamond_total('00000000-0000-0000-0000-000000000001', 'day')   = (select day_total from public.t_expect)   as day_ok,
  public.host_diamond_total('00000000-0000-0000-0000-000000000001', 'week')  = (select week_total from public.t_expect)  as week_ok,
  public.host_diamond_total('00000000-0000-0000-0000-000000000001', 'month') = (select month_total from public.t_expect) as month_ok;
select '6 another host has their own (expect 5000, Asha 5000/1)' as check, public.host_diamond_total('00000000-0000-0000-0000-000000000002', 'month') as total,
       (select name || ' ' || diamonds || '/' || gifts from public.host_diamond_senders('00000000-0000-0000-0000-000000000002', 'month') limit 1) as top_sender;
select '7 somebody nobody sent to has 0 and an empty list (expect 0, 0)' as check, public.host_diamond_total('00000000-0000-0000-0000-000000000021') as total, (select count(*) from public.host_diamond_senders('00000000-0000-0000-0000-000000000021')) as people;
select '8 the list carries the name, username and a time (expect Bela, usr_bela, t)' as check, name, username, last_at is not null as has_time from public.host_diamond_senders('00000000-0000-0000-0000-000000000001') limit 1;
reset role;
select '9 the public (anon) cannot call them, a signed-in account can (expect f,f,t,t)' as check,
  has_function_privilege('anon', 'public.host_diamond_total(uuid,text)', 'execute') as anon_total, has_function_privilege('anon', 'public.host_diamond_senders(uuid,text)', 'execute') as anon_list,
  has_function_privilege('authenticated', 'public.host_diamond_total(uuid,text)', 'execute') as auth_total, has_function_privilege('authenticated', 'public.host_diamond_senders(uuid,text)', 'execute') as auth_list;

\i supabase/rollbacks/20261215100000_down.sql
select '10 after the rollback both are gone (expect 0)' as check, count(*) as n from pg_proc where proname in ('host_diamond_total', 'host_diamond_senders');
\i supabase/migrations/20261215100000_host_diamonds_by_period.sql
select '11 the migration applies again (expect 2)' as check, count(*) as n from pg_proc where proname in ('host_diamond_total', 'host_diamond_senders');
