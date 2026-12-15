-- Run with: scripts/db/replay_migrations.sh scripts/db/tests/prune_cron_history_test.sql
-- Proves (20261205120000): prune_cron_history deletes only runs that ENDED more than the keep time ago (default 7 days; a run just inside the limit and a run that has not ended stay), takes the
-- OLDEST first, never more than the batch cap per call (so a backlog drains over several calls), returns what it deleted, a second call finds nothing left to do, app users cannot call it,
-- and the down script removes the function and leaves the history table alone.
-- The replay's `cron` schema is a stub with no history table, so this test makes its own copy of cron.job_run_details (the real table's columns, as far as the function reads them).
-- Every line prints `ok` = t when it passes.
create table cron.job_run_details (
  jobid bigint, runid bigserial primary key, job_pid integer, database text, username text, command text, status text, return_message text, start_time timestamptz, end_time timestamptz
);
-- 6 runs ended 10 days ago (11 rows in all), 1 ended 7 days + 1 minute ago, 1 ended 6 days 23 hours ago, 1 ended an hour ago, 1 started 10 days ago and never ended (still "running"), 1 just started
insert into cron.job_run_details (jobid, command, status, start_time, end_time)
select 1, 'select 1', 'succeeded', now() - interval '10 days', now() - interval '10 days' from generate_series(1, 6);
insert into cron.job_run_details (jobid, command, status, start_time, end_time) values
  (1, 'select 1', 'succeeded', now() - interval '7 days 2 minutes', now() - interval '7 days 1 minute'),
  (1, 'select 1', 'succeeded', now() - interval '6 days 23 hours 1 minute', now() - interval '6 days 23 hours'),
  (1, 'select 1', 'succeeded', now() - interval '61 minutes', now() - interval '60 minutes'),
  (1, 'select 1', 'running',   now() - interval '10 days', null),
  (1, 'select 1', 'starting',  now(), null);

select '0 eleven rows to start (expect 11)' as check, count(*) as n from cron.job_run_details;

-- 1. a batch cap of 2 deletes only the 2 OLDEST rows
select '1 a batch of 2 deletes 2 (expect 2)' as check, public.prune_cron_history(interval '7 days', 2) as n;
select '1b the two oldest are gone, the rest stay (expect 9 left, lowest runid 3)' as check, count(*) as n, min(runid) as lowest from cron.job_run_details;

-- 2. the default call (7 days, cap 100000) finishes the backlog: 4 old rows + the one that ended 7 days and a minute ago = 5
select '2 the default call deletes the rest of the old ones (expect 5)' as check, public.prune_cron_history() as n;
select '2b what stays: inside the limit, an hour ago, still running, just started (expect 4)' as check, count(*) as n from cron.job_run_details;
select '2c the run that had not ended is still there (expect 1)' as check, count(*) as n from cron.job_run_details where status = 'running' and end_time is null;
select '2d the two finished runs inside the 7 days (6 days 23 hours ago, an hour ago) are still there (expect 2)' as check, count(*) as n from cron.job_run_details where end_time > now() - interval '7 days';

-- 3. nothing left to do
select '3 a second call has nothing to delete (expect 0)' as check, public.prune_cron_history() as n;
select '3b a batch cap of 0 or null is treated as 1, not as "everything" or an error (expect 0, nothing is old)' as check, public.prune_cron_history(interval '7 days', 0) as zero, public.prune_cron_history(interval '7 days', null) as nul;
-- a shorter keep time deletes more (the hour-old run goes with keep = 30 minutes; the unfinished ones still stay)
select '3c keep = 30 minutes deletes the 2 runs older than that (expect 2)' as check, public.prune_cron_history(interval '30 minutes') as n;
select '3d only the two unfinished runs are left (expect 2)' as check, count(*) as n from cron.job_run_details where end_time is null;

-- 4. app users cannot call it
create or replace function pg_temp.try_as(p_role text) returns text language plpgsql as $$
begin
  execute format('set local role %I', p_role);
  begin
    perform public.prune_cron_history();
    reset role;
    return 'ALLOWED';
  exception when insufficient_privilege then
    reset role;
    return 'refused';
  end;
end $$;
select '4 anon is refused (expect refused)' as check, pg_temp.try_as('anon') as r;
select '4b a signed-in user is refused (expect refused)' as check, pg_temp.try_as('authenticated') as r;

-- 5. the down script
\i supabase/rollbacks/20261205120000_down.sql
select '5 the function is gone (expect 0)' as check, count(*) as n from pg_proc where proname = 'prune_cron_history';
select '5b the history table is untouched by the rollback (expect 2)' as check, count(*) as n from cron.job_run_details;
\i supabase/rollbacks/20261205120000_down.sql
select '5c a second rollback is harmless (expect 0)' as check, count(*) as n from pg_proc where proname = 'prune_cron_history';
\i supabase/migrations/20261205120000_prune_cron_history.sql
select '5d re-applied: the function is back (expect 1)' as check, count(*) as n from pg_proc where proname = 'prune_cron_history';
