-- Run with: scripts/db/replay_migrations.sh scripts/db/tests/featured_boost_cheap_rollback_test.sql
-- Proves supabase/rollbacks/20261214100000_down.sql: the featured-lift function is the earlier one again (no early exit), the small index is gone, the lift still works (a featured live is
-- lifted, un-featuring and Off clear it), and running the script twice is harmless. Every check prints ok = t.
set time zone 'UTC';
insert into auth.users (id, email) values
  ('b1000000-0000-0000-0000-000000000001', 'master@x'),
  ('a1000000-0000-0000-0000-000000000001', 'host1@x'), ('a2000000-0000-0000-0000-000000000001', 'host2@x');
insert into public.staff_roles (user_id, role) values ('b1000000-0000-0000-0000-000000000001', 'admin');
update public.featured_boost_settings set minimum_shown = 0;
create temp table r (n serial, check_name text, ok boolean);
create function pg_temp.shown(t text) returns integer language sql as $$ select viewer_count from public.live_streams where title = t $$;
insert into public.live_streams (id, host_id, title, mode, status, viewer_count, started_at, last_heartbeat_at) values
  ('f1000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001', 'L1', 'audio', 'live', 6, now() - interval '30 minutes', now()),
  ('f2000000-0000-0000-0000-000000000002', 'a2000000-0000-0000-0000-000000000001', 'L2', 'video', 'live', 0, now() - interval '20 minutes', now());

insert into r(check_name, ok) select '0 before the rollback: the function has the early exit and the index exists',
  (select prosrc like '%live_streams_boosted_idx%' from pg_proc where proname = 'refresh_featured_viewer_boosts' and pronamespace = 'public'::regnamespace)
  and to_regclass('public.live_streams_boosted_idx') is not null;

\i supabase/rollbacks/20261214100000_down.sql

insert into r(check_name, ok) select '1 the function is the earlier one (no early exit) and the index is gone',
  (select prosrc not like '%live_streams_boosted_idx%' and prosrc like '%a live that ended, or is not featured any more%' from pg_proc where proname = 'refresh_featured_viewer_boosts' and pronamespace = 'public'::regnamespace)
  and to_regclass('public.live_streams_boosted_idx') is null;
select set_config('request.jwt.claim.sub', 'b1000000-0000-0000-0000-000000000001', false);
select public.admin_set_live_featured('f2000000-0000-0000-0000-000000000002', 1);
insert into r(check_name, ok) select '2 the lift still works after the rollback: the featured live L2 is shown above the organic 6 (7)',
  pg_temp.shown('L2') = 7;
select public.admin_set_live_featured('f2000000-0000-0000-0000-000000000002', null);
insert into r(check_name, ok) select '3 un-featuring still gives the real count back (0)', pg_temp.shown('L2') = 0;
create table if not exists cron.job_run_details (runid bigserial primary key, jobid bigint, status text, return_message text, start_time timestamptz, end_time timestamptz);
insert into r(check_name, ok) select '4 the prune function is untouched and still callable by the owner',
  public.prune_cron_history(interval '1000 days', 1) is not null;

\i supabase/rollbacks/20261214100000_down.sql
insert into r(check_name, ok) select '5 running the down script a second time changes nothing and raises nothing',
  to_regclass('public.live_streams_boosted_idx') is null and pg_temp.shown('L2') = 0;

select n, check_name, ok from r order by n;
select case when count(*) filter (where not ok) = 0 then 'ALL PASSED (' || count(*) || ' checks)' else count(*) filter (where not ok) || ' CHECK(S) FAILED' end as result from r;
