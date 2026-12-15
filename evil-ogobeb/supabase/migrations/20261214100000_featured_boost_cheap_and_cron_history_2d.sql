-- Cheaper featured-lift job, and a shorter cron history (owner, 2026-12-14: "make it cost effective"; measured on production, 13 minutes of traffic).
--   1. refresh_featured_viewer_boosts() (20261130110000) took about 100 ms a run with disk reads, 2,880 times a day: its first step looked for lives that carry a lift by reading the whole
--      live_streams table (about 53,000 rows, almost all ended lives). Now: a small partial index on the lives that carry a lift (live_streams_boosted_idx: empty almost always), and the function
--      returns at once, before taking its lock, when no live carries a lift and no featured live is running. Behaviour is unchanged when there IS work (the same body after the guard): the
--      tests of 20261130110000 run against it unchanged, plus scripts/db/tests/featured_boost_cheap_test.sql for the guard itself (a leftover lift on an ended or un-featured live is still cleared).
--   2. The cron history (cron.job_run_details) is kept 2 days instead of 7: the hourly job 'prune-cron-history' (20261205120000) now calls prune_cron_history(interval '2 days', 50000). The
--      backlog (about 5 days, roughly 100,000 rows, 177 MB table) goes in 50,000-row slices on the next hourly runs, never one big burst on the small disk. Postgres reuses the freed space.
-- Additive and a function body change of the lift function only (same name, arguments and result; the trigger and the job call it unchanged). One small index on live_streams: the build needs a
-- moment of write lock on that busy table (lock_timeout makes it give up instead of queueing every heartbeat behind it: simply run it again).
-- Rollback: supabase/rollbacks/20261214100000_down.sql (the earlier function body, the index dropped, the job back to the default 7 days).
set local lock_timeout = '5s';

create index if not exists live_streams_boosted_idx on public.live_streams (id) where featured_boost <> 0;

create or replace function public.refresh_featured_viewer_boosts()
returns integer
language plpgsql security definer set search_path = public
as $$
declare
  v_level integer;
  v_enabled boolean;
  v_min integer;
  v_changed integer := 0;
  v_n integer;
  v_real integer;
  v_shown integer;
  v_boost integer;
  r record;
begin
  -- NOTHING TO DO is what the 30-second job finds almost every time: no live carries a lift and no featured live is running. Two lookups through small indexes
  -- (live_streams_boosted_idx, and the existing partial index on status = 'live'), instead of reading the whole table. Runs before the lock on purpose.
  if not exists (select 1 from public.live_streams where featured_boost <> 0)
     and not exists (select 1 from public.live_streams where status = 'live' and featured_rank is not null) then
    return 0;
  end if;

  -- one run at a time (the 30-second job and a click in the panel can meet)
  perform pg_advisory_xact_lock(hashtext('refresh_featured_viewer_boosts'));

  -- the setting (no row = On with no minimum: the plain lift)
  select enabled, minimum_shown into v_enabled, v_min from public.featured_boost_settings where singleton;
  v_enabled := coalesce(v_enabled, true);
  v_min := coalesce(v_min, 0);

  -- 1. a live that ended, or is not featured any more (or the lift is switched Off), keeps no lift: its shown count goes back to the real one
  update public.live_streams
     set viewer_count = greatest(viewer_count - featured_boost, 0), featured_boost = 0
   where featured_boost <> 0 and (status <> 'live' or featured_rank is null or not v_enabled);
  get diagnostics v_n = row_count;
  v_changed := v_changed + v_n;
  if not v_enabled then
    return v_changed;
  end if;

  -- 2. the count to beat: the most watched running live that is not featured, or one below the minimum, whichever is more
  select coalesce(max(s.viewer_count), 0) into v_level
    from public.live_streams s
   where s.status = 'live' and s.featured_rank is null;
  v_level := greatest(v_level, v_min - 1);

  -- 3. from the lowest priority to the top: each featured live shows at least one more than everything below it
  for r in
    select s.id, s.featured_boost, s.viewer_count
      from public.live_streams s
     where s.status = 'live' and s.featured_rank is not null
     order by s.featured_rank desc, s.id desc
  loop
    select count(*) into v_real from public.live_stream_viewers where live_stream_id = r.id and left_at is null;
    v_shown := greatest(v_real, v_level + 1);
    v_boost := v_shown - v_real;
    if r.featured_boost <> v_boost or r.viewer_count <> v_shown then
      update public.live_streams set featured_boost = v_boost, viewer_count = v_shown where id = r.id;
      v_changed := v_changed + 1;
    end if;
    v_level := v_shown;
  end loop;

  return v_changed;
end;
$$;

-- the cron history: 2 days, in slices of 50,000 rows an hour
do $$
begin
  perform cron.unschedule('prune-cron-history');
exception when others then null;
end $$;
select cron.schedule('prune-cron-history', '41 * * * *', $cron$ select public.prune_cron_history(interval '2 days', 50000) $cron$);
