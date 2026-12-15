-- Prune pg_cron's run history (owner, 2026-12-05: "prune the cron history", after the Disk IO Budget warning).
--
-- cron.job_run_details keeps one row for EVERY run of EVERY pg_cron job and nothing ever removed them: 1,064,146 rows (183 MB, 10% of the database) from 16 Sep to 5 Dec, about 20,800
-- a day (the 15-second jobs make most of them). Nobody reads them except scripts/prod/healthcheck.sh (the last 15 minutes) and a human looking for "did that job run on Tuesday?", so a week is plenty.
--
--   prune_cron_history(keep, batch)   deletes runs that ENDED more than `keep` ago (default 7 days), at most `batch` rows per call (default 100000), oldest first. A run that has not ended
--                                     (end_time null) is never deleted. Returns how many rows it deleted. Not callable by app users (only the cron job, which runs as the database owner).
--   cron job 'prune-cron-history'     every hour at minute 41, like the other prune-* jobs (agora token log, SUD events, Leader events), which run daily at 03:xx UTC.
--
-- Why a batch cap and hourly: the first runs have a backlog of about 920,000 rows. 100,000 an hour clears it in about ten hours without one big burst on a small disk that has just been
-- through a Disk IO Budget warning; after that each run deletes only the last hour's worth (about 900 rows) and the retained table (about 145,000 rows) is read from memory.
-- The deletes pick their rows through the primary key (oldest runid first) and remove them by row address (Tid Scan): no scan of the whole table.
-- The file does not shrink at once: Postgres reuses the freed space, and autovacuum gives the empty end of the file back as the table settles.
-- Additive only: one new function and one new job; nothing the Play app or the panel uses is touched.
-- Rollback: supabase/rollbacks/20261205120000_down.sql (removes the job and the function; the history rows already deleted do not come back, they were logs).
set local lock_timeout = '5s';

create or replace function public.prune_cron_history(p_keep interval default interval '7 days', p_batch integer default 100000)
returns integer
language plpgsql security definer set search_path = pg_catalog, public
as $$
declare
  v_n integer;
begin
  delete from cron.job_run_details
   where ctid = any (array(
     select ctid from cron.job_run_details
      where end_time < now() - p_keep
      order by runid
      limit greatest(coalesce(p_batch, 100000), 1)));
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke all on function public.prune_cron_history(interval, integer) from public, anon, authenticated;

do $$
begin
  perform cron.unschedule('prune-cron-history');
exception when others then null;
end $$;
select cron.schedule('prune-cron-history', '41 * * * *', $cron$ select public.prune_cron_history() $cron$);
