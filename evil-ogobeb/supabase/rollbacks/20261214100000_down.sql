-- Down script for supabase/migrations/20261214100000_featured_boost_cheap_and_cron_history_2d.sql
-- Applied BY HAND only. The featured-lift function is put back exactly as 20261130110000 defined it (no early exit), the small index goes, and the cron history job is back to the default
-- of 7 days. Rows already pruned from the cron history stay gone (they were old job logs). Safe to run twice.
begin;
set local lock_timeout = '5s';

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

drop index if exists public.live_streams_boosted_idx;

do $$
begin
  perform cron.unschedule('prune-cron-history');
exception when others then null;
end $$;
select cron.schedule('prune-cron-history', '41 * * * *', $cron$ select public.prune_cron_history() $cron$);

commit;
