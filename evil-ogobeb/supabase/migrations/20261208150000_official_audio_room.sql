-- An OFFICIAL audio room that stays open 24/7 (owner, 2026-12-08: "it should not be closed, it will remain on 24/7, you just have to assign admin there").
--
-- It is an ordinary audio live of an account the staff choose (so every app, old ones too, lists it, joins it, takes seats, chats and gifts in it), with two differences:
--   1. the job that ends a live whose host stopped answering leaves it alone (no phone has to stay on air);
--   2. a Master / Super Admin picks its room admins from the panel (the same room admins every host can pick in the app: kick, ban, chat off, mute / lock / clear seats).
-- Which lives are official is kept in a table of its own, NOT a column of live_streams: any signed-in user may insert a live_streams row, so a column could be set by anyone.
-- It adds no live hours to anyone: salary and Lucky Box count up to the last heartbeat, and an official room gets none.
-- It is only closed on purpose (the panel's Close, Kill stream, or a ban of the account).
--
-- Changes ONE existing function body (end_stale_live_streams, run every minute): the same statement plus "and not an official room". Everything else is new.
-- Rollback: supabase/rollbacks/20261208150000_down.sql.
set local lock_timeout = '5s';

create table if not exists public.official_rooms (
  stream_id uuid primary key references public.live_streams (id) on delete cascade,
  created_by uuid not null,
  created_at timestamptz not null default now()
);
alter table public.official_rooms enable row level security;
-- the app needs to know (it must not tell people the host seems to have left); only the functions here write it
drop policy if exists "Signed-in users see which rooms are official" on public.official_rooms;
create policy "Signed-in users see which rooms are official" on public.official_rooms for select to authenticated using (true);
revoke all on public.official_rooms from anon, authenticated;
grant select on public.official_rooms to authenticated;

create or replace function public.end_stale_live_streams()
returns void
language plpgsql security definer set search_path = public
as $$
begin
  update public.live_streams s
  set status = 'ended', ended_at = now()
  where s.status = 'live' and s.last_heartbeat_at < now() - interval '90 seconds'
    and not exists (select 1 from public.official_rooms o where o.stream_id = s.id);
end;
$$;

-- Open an official audio room for an account. Returns the new live's id.
create or replace function public.admin_open_official_room(p_host uuid, p_title text, p_seats integer default 8)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_title text := btrim(coalesce(p_title, ''));
  v_seats integer := coalesce(p_seats, 8);
  v_id uuid;
  v_hash bigint := 2166136261;      -- 0x811C9DC5
  v_text text;
  i integer;
begin
  if not coalesce(public.is_admin_or_above(), false) then
    raise exception 'Only a Master or Super Admin can open an official room';
  end if;
  if p_host is null or not exists (select 1 from public.profiles where id = p_host) then
    raise exception 'Choose the account the official room belongs to';
  end if;
  if char_length(v_title) < 1 or char_length(v_title) > 80 then
    raise exception 'Give the room a title (1 to 80 characters)';
  end if;
  if v_seats not in (4, 8, 12, 16) then
    raise exception 'Choose 4, 8, 12 or 16 seats';
  end if;
  if coalesce(public.is_ghost(p_host), false) then
    raise exception 'A monitoring (ghost) account cannot have a room';
  end if;
  if exists (select 1 from public.staff_roles where user_id = p_host) then
    raise exception 'A staff account cannot have a room (the app refuses staff accounts)';
  end if;
  if exists (select 1 from public.live_streams where host_id = p_host and status = 'live') then
    raise exception 'This account is already live';
  end if;

  -- the same uid every phone works out from the account id (lib/services/livekit_session.dart liveKitUidOf)
  v_text := lower(btrim(p_host::text));
  for i in 1..char_length(v_text) loop
    v_hash := ((v_hash # ascii(substr(v_text, i, 1))::bigint) * 16777619) & 4294967295;
  end loop;
  if v_hash = 0 then v_hash := 1; end if;

  -- the same insert a phone makes (its triggers run: a banned account is refused, followers are told, the media server is written on the row)
  insert into public.live_streams (host_id, title, category, mode, rtc_provider, host_agora_uid, seat_count)
  values (p_host, v_title, 'Chatting', 'audio', 'livekit', v_hash, v_seats)
  returning id into v_id;

  insert into public.official_rooms (stream_id, created_by) values (v_id, auth.uid());
  insert into public.audit_logs (actor_id, action, target, severity)
  values (auth.uid(), 'official_room.opened', v_id::text || ' host ' || p_host::text || ' "' || left(v_title, 80) || '"', 'info');
  return v_id;
end;
$$;
revoke execute on function public.admin_open_official_room(uuid, text, integer) from public, anon;
grant execute on function public.admin_open_official_room(uuid, text, integer) to authenticated;

-- Give or take away a room admin of a running official room. Room admins belong to the room's ACCOUNT, so they stay if the room is closed and opened again.
create or replace function public.admin_set_official_room_admin(p_stream uuid, p_admin uuid, p_on boolean)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_host uuid;
begin
  if not coalesce(public.is_admin_or_above(), false) then
    raise exception 'Only a Master or Super Admin can choose the admins of an official room';
  end if;
  select s.host_id into v_host
    from public.live_streams s join public.official_rooms o on o.stream_id = s.id
   where s.id = p_stream and s.status = 'live';
  if v_host is null then
    raise exception 'This is not a running official room';
  end if;

  if coalesce(p_on, false) then
    if p_admin = v_host then
      raise exception 'That is the room''s own account';
    end if;
    if p_admin is null or not exists (select 1 from public.profiles where id = p_admin) or coalesce(public.is_ghost(p_admin), false) then
      raise exception 'That person cannot be an admin';
    end if;
    if exists (select 1 from public.staff_roles where user_id = p_admin) then
      raise exception 'A staff account cannot be a room admin (the app refuses staff accounts)';
    end if;
    if (select count(*) from public.live_room_admins where host_id = v_host) >= 5
       and not exists (select 1 from public.live_room_admins where host_id = v_host and admin_id = p_admin) then
      raise exception 'A room can have up to 5 admins';
    end if;
    insert into public.live_room_admins (host_id, admin_id) values (v_host, p_admin) on conflict do nothing;
  else
    delete from public.live_room_admins where host_id = v_host and admin_id = p_admin;
  end if;
  insert into public.audit_logs (actor_id, action, target, severity)
  values (auth.uid(), case when coalesce(p_on, false) then 'official_room.admin_added' else 'official_room.admin_removed' end,
          p_stream::text || ' admin ' || coalesce(p_admin::text, '?'), 'info');
end;
$$;
revoke execute on function public.admin_set_official_room_admin(uuid, uuid, boolean) from public, anon;
grant execute on function public.admin_set_official_room_admin(uuid, uuid, boolean) to authenticated;
