-- Undoes 20261208150000_official_audio_room. Applied BY HAND only.
-- The stale-live job goes back to ending every live without a heartbeat, so a running official room ENDS within a minute or two of this. Room admins already given stay
-- (they are ordinary room admins of that account; take them off in the app or delete them from live_room_admins).
set local lock_timeout = '5s';

create or replace function public.end_stale_live_streams()
returns void
language plpgsql security definer set search_path = public
as $$
begin
  update public.live_streams
  set status = 'ended', ended_at = now()
  where status = 'live' and last_heartbeat_at < now() - interval '90 seconds';
end;
$$;

drop function if exists public.admin_open_official_room(uuid, text, integer);
drop function if exists public.admin_set_official_room_admin(uuid, uuid, boolean);
drop table if exists public.official_rooms;
