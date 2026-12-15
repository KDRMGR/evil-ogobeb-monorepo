-- Which LiveKit SERVER a MS cloud live runs on (owner, 2026-12-05: "keep both ... three-way switch ... keep Insanger hidden and off").
-- Until now MS cloud meant ONE server (LiveCore, the LIVEKIT_* secrets). A second server ("insanger", webrtc.insanger-cloud.com, also LiveKit) can now sit next to it, and the choice is made
-- PER LIVE, because a live stays on one server for its whole life (like rtc_provider): a viewer who joins an hour later must land where the host is.
--
--   live_streams.rtc_server   'livecore' | 'insanger'; NULL = 'livecore' (every live made so far). Set ONLY by the trigger below on insert, never by the phone: the app sends whatever it
--                             likes in an insert (the insert grant is table-wide), so the trigger overwrites it; no column grant lets a phone UPDATE it.
--   livekit_server_for_new()  the server a NEW MS cloud live gets: 'insanger' only when BOTH switches in app_config.feature_flags are true, otherwise 'livecore':
--                               insanger_allowed        the unlock. Absent / false = Insanger is hidden everywhere (panel shows nothing) and can never be chosen. Set by hand, deliberately,
--                                                       when the vendor has given us proper credentials (docs/INSANGER_SERVER.md).
--                               insanger_for_new_lives  the choice, shown in the panel's Release Settings only while insanger_allowed is true. Default off.
--   The Edge Functions `livekit-token` / `staff-live-token` read rtc_server to pick the URL, key and secret for a room. The app needs no change: it connects to the URL each token answer carries.
--
-- Additive: one nullable column (no table rewrite), one NOT VALID-then-validated check, two new functions, one BEFORE INSERT trigger. An Agora live gets NULL. Nothing existing is touched.
-- Rollback: supabase/rollbacks/20261205100000_down.sql.
set local lock_timeout = '5s';

alter table public.live_streams add column if not exists rtc_server text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'live_streams_rtc_server_check') then
    alter table public.live_streams
      add constraint live_streams_rtc_server_check check (rtc_server is null or rtc_server in ('livecore', 'insanger')) not valid;
  end if;
end $$;
alter table public.live_streams validate constraint live_streams_rtc_server_check;

create or replace function public.livekit_server_for_new()
returns text
language sql stable security definer set search_path = public
as $$
  select case when coalesce(
           (select (c.feature_flags -> 'insanger_allowed') = 'true'::jsonb and (c.feature_flags -> 'insanger_for_new_lives') = 'true'::jsonb
              from public.app_config c where c.id),
           false)
         then 'insanger' else 'livecore' end;
$$;
revoke execute on function public.livekit_server_for_new() from public, anon, authenticated;

create or replace function public.live_streams_set_rtc_server()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  new.rtc_server := case when new.rtc_provider = 'livekit' then public.livekit_server_for_new() else null end;
  return new;
end;
$$;
revoke execute on function public.live_streams_set_rtc_server() from public, anon, authenticated;

drop trigger if exists live_streams_set_rtc_server on public.live_streams;
create trigger live_streams_set_rtc_server
  before insert on public.live_streams
  for each row execute function public.live_streams_set_rtc_server();
