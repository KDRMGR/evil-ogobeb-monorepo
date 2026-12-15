-- Down script for supabase/migrations/20261205120000_prune_cron_history.sql  (the hourly pruning of pg_cron's run history)
-- Applied BY HAND only, when that migration has to be undone. It removes the hourly job and the function; nothing else depends on them. The history rows the job already deleted do NOT come
-- back (they were logs of past runs, not data the app or the panel uses), and after this the table grows again by about 20,800 rows a day until something prunes it.
set local lock_timeout = '5s';

do $$
begin
  perform cron.unschedule('prune-cron-history');
exception when others then null;
end $$;

drop function if exists public.prune_cron_history(interval, integer);
