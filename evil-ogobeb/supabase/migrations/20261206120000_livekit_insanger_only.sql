-- LiveCore out of the picture for new lives (owner, 2026-12-06: "take LiveCore out of the picture").
-- After the flip to LiveCore of 20261206100000, lives there died in about 24 s (135 of 149 ended within 3 minutes; the same hours on Insanger: median life 39 min), see docs/INSANGER_SERVER.md.
-- From now on a NEW MS cloud (LiveKit) live is ALWAYS on Insanger, whatever the two flags say, so a stray or mistaken flag can never send a live to LiveCore again.
-- The only switch left for new lives is "MS cloud for new lives" (rtc_livekit_new_lives): on = Insanger, off = Agora (the emergency fallback, unchanged).
-- A body change only (same name, arguments, return type, grants): the trigger live_streams_set_rtc_server calls it for every new MS cloud live. Lives already made keep their server (the column is written once).
-- The two flags stay in app_config.feature_flags, harmless and unread by the database from now on. The 'livecore' value stays allowed by the check constraint because old rows carry it.
-- Down script: supabase/rollbacks/20261206120000_down.sql (the flag-driven choice again).
set local lock_timeout = '5s';

create or replace function public.livekit_server_for_new()
returns text
language sql stable security definer set search_path = public
as $$
  select 'insanger'::text
$$;
