-- Run with: scripts/db/replay_migrations.sh scripts/db/tests/featured_boost_cheap_test.sql
-- Proves 20261214100000 (cheaper featured-lift job, cron history kept 2 days): the small index on lives that carry a lift exists; the job does NOTHING and writes nothing when no live
-- carries a lift and no featured live runs (the common case); the early exit never skips real work (a featured running live is lifted, a lift left on an ENDED live or on a live that is no longer
-- featured is still cleared, switching the lift Off clears it); and the cron history pruning removes only runs older than 2 days, only a slice at a time, never a run still in progress.
-- The 35 checks of featured_viewer_boost_test.sql run against the same function and must still pass. Every check prints ok = t.
set time zone 'UTC';
insert into auth.users (id, email) values
  ('b1000000-0000-0000-0000-000000000001', 'master@x'),
  ('a1000000-0000-0000-0000-000000000001', 'host1@x'), ('a2000000-0000-0000-0000-000000000001', 'host2@x'),
  ('a3000000-0000-0000-0000-000000000001', 'host3@x'), ('a4000000-0000-0000-0000-000000000001', 'host4@x');
insert into public.staff_roles (user_id, role) values ('b1000000-0000-0000-0000-000000000001', 'admin');
update public.featured_boost_settings set minimum_shown = 0;      -- the plain lift: just above the most watched live that is not featured

create temp table r (n serial, check_name text, ok boolean);
create function pg_temp.shown(t text) returns integer language sql as $$ select viewer_count from public.live_streams where title = t $$;
create function pg_temp.boost(t text) returns integer language sql as $$ select featured_boost from public.live_streams where title = t $$;
create function pg_temp.xmins() returns text language sql as $$ select string_agg(xmin::text, ',' order by id) from public.live_streams $$;

-- four running lives: L1 and L2 organic (7 and 4 watching), L3 and L4 will be featured (nobody watching)
insert into public.live_streams (id, host_id, title, mode, status, viewer_count, started_at, last_heartbeat_at) values
  ('f1000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001', 'L1', 'audio', 'live', 7, now() - interval '40 minutes', now()),
  ('f2000000-0000-0000-0000-000000000002', 'a2000000-0000-0000-0000-000000000001', 'L2', 'video', 'live', 4, now() - interval '30 minutes', now()),
  ('f3000000-0000-0000-0000-000000000003', 'a3000000-0000-0000-0000-000000000001', 'L3', 'audio', 'live', 0, now() - interval '20 minutes', now()),
  ('f4000000-0000-0000-0000-000000000004', 'a4000000-0000-0000-0000-000000000001', 'L4', 'video', 'live', 0, now() - interval '10 minutes', now());

-- 1 the index
insert into r(check_name, ok) select '1 live_streams_boosted_idx exists and covers only the lives that carry a lift (partial: featured_boost <> 0)',
  (select count(*) from pg_indexes where indexname = 'live_streams_boosted_idx' and indexdef ilike '%where%featured_boost%<> 0%') = 1;

-- 2 nothing featured, nothing lifted: the job does nothing and writes nothing
create temp table before_x as select pg_temp.xmins() as x;
create temp table run0 as select public.refresh_featured_viewer_boosts() as changed;
insert into r(check_name, ok) select '2 with nothing featured and nothing lifted the job returns 0 and writes no row at all',
  (select changed from run0) = 0 and pg_temp.xmins() = (select x from before_x);

-- 3 real work is not skipped: a featured running live is lifted above the organic top (7)
select set_config('request.jwt.claim.sub', 'b1000000-0000-0000-0000-000000000001', false);
select public.admin_set_live_featured('f3000000-0000-0000-0000-000000000003', 1);
insert into r(check_name, ok) select '3 featuring L3 lifts it to 8 (just above the organic 7), the others are untouched',
  pg_temp.shown('L3') = 8 and pg_temp.boost('L3') = 8 and pg_temp.shown('L1') = 7 and pg_temp.shown('L2') = 4;
create temp table before_x2 as select pg_temp.xmins() as x;
create temp table run1 as select public.refresh_featured_viewer_boosts() as changed;
insert into r(check_name, ok) select '4 a second run with the lift settled changes nothing',
  (select changed from run1) = 0 and pg_temp.xmins() = (select x from before_x2);

-- 5 a lift left on an ENDED live (nothing featured is running any more): the guard must not skip it
update public.live_streams set status = 'ended', ended_at = now() where id = 'f3000000-0000-0000-0000-000000000003';
create temp table run2 as select public.refresh_featured_viewer_boosts() as changed;
insert into r(check_name, ok) select '5 the lift left on an ended live (no featured live running) is still cleared: back to its real 0, no lift',
  (select changed from run2) = 1 and pg_temp.boost('L3') = 0 and pg_temp.shown('L3') = 0;

-- 6 a lift left on a running live that is no longer featured (set up as a leftover)
update public.live_streams set featured_boost = 5, viewer_count = viewer_count + 5 where id = 'f2000000-0000-0000-0000-000000000002';
insert into r(check_name, ok) select '6 (set-up) L2 now carries a leftover lift of 5 (shown 9) although it is not featured', pg_temp.shown('L2') = 9 and pg_temp.boost('L2') = 5;
create temp table run3 as select public.refresh_featured_viewer_boosts() as changed;
insert into r(check_name, ok) select '7 the leftover lift on the live that is not featured is cleared (L2 back to 4)',
  (select changed from run3) = 1 and pg_temp.shown('L2') = 4 and pg_temp.boost('L2') = 0;

-- 8 switching the lift Off clears everything at once and featuring lifts nothing while Off
select public.admin_set_live_featured('f4000000-0000-0000-0000-000000000004', 1);
insert into r(check_name, ok) select '8 (set-up) L4 featured: lifted to 8', pg_temp.shown('L4') = 8;
select public.admin_set_featured_boost(false, 0);
insert into r(check_name, ok) select '9 Off: the lift is cleared (L4 back to 0), the featured order stays',
  pg_temp.shown('L4') = 0 and pg_temp.boost('L4') = 0 and (select featured_rank from public.live_streams where title = 'L4') = 1;
create temp table before_x3 as select pg_temp.xmins() as x;
create temp table run4 as select public.refresh_featured_viewer_boosts() as changed;
insert into r(check_name, ok) select '10 while Off, with a featured live running and no lift, the job writes nothing',
  (select changed from run4) = 0 and pg_temp.xmins() = (select x from before_x3);
select public.admin_set_featured_boost(true, 0);
insert into r(check_name, ok) select '11 back On: L4 is lifted again (8)', pg_temp.shown('L4') = 8;

-- 12 the clean-up of the cron history: 2 days, in slices; a run that has not ended is never touched
create table if not exists cron.job_run_details (runid bigserial primary key, jobid bigint, status text, return_message text, start_time timestamptz, end_time timestamptz);
delete from cron.job_run_details;
insert into cron.job_run_details (jobid, status, start_time, end_time)
  select 1, 'succeeded', now() - interval '3 days', now() - interval '3 days' + interval '1 second' from generate_series(1, 60);        -- old: 3 days
insert into cron.job_run_details (jobid, status, start_time, end_time)
  select 1, 'succeeded', now() - interval '1 day', now() - interval '1 day' + interval '1 second' from generate_series(1, 25);         -- recent: 1 day
insert into cron.job_run_details (jobid, status, start_time, end_time) select 1, 'running', now() - interval '4 days', null;          -- old but still running
create temp table p1 as select public.prune_cron_history(interval '2 days', 20) as n;
insert into r(check_name, ok) select '12 prune_cron_history(2 days, 20) deletes exactly one slice of 20 old runs',
  (select n from p1) = 20 and (select count(*) from cron.job_run_details where end_time < now() - interval '2 days') = 40;
create temp table p2 as select public.prune_cron_history(interval '2 days', 50000) as n;
insert into r(check_name, ok) select '13 the next call removes the remaining old runs, keeps the 25 recent ones and the run still in progress',
  (select n from p2) = 40 and (select count(*) from cron.job_run_details) = 26
  and (select count(*) from cron.job_run_details where status = 'running') = 1 and (select count(*) from cron.job_run_details where end_time > now() - interval '2 days') = 25;
create temp table p3 as select public.prune_cron_history(interval '2 days', 50000) as n;
insert into r(check_name, ok) select '14 a third call has nothing to delete',
  (select n from p3) = 0;
insert into r(check_name, ok) select '15 nobody but the database owner can run the clean-up',
  not has_function_privilege('anon', 'public.prune_cron_history(interval, integer)', 'execute') and not has_function_privilege('authenticated', 'public.prune_cron_history(interval, integer)', 'execute');

select n, check_name, ok from r order by n;
select case when count(*) filter (where not ok) = 0 then 'ALL PASSED (' || count(*) || ' checks)' else count(*) filter (where not ok) || ' CHECK(S) FAILED' end as result from r;
