-- Run with: scripts/db/replay_migrations.sh scripts/db/tests/official_audio_room_test.sql
-- Proves 20261208150000 (the 24/7 official audio room): only a Master / Super Admin opens one and chooses its admins; the stale-live job leaves it open while still ending
-- ordinary silent lives; its admins have the ordinary room-admin powers; app users can see which room is official but cannot make their own room official; and the undo
-- puts the old job back. The last line must read failed = 0.
set time zone 'UTC';
insert into auth.users (id, email) values
  ('b1000000-0000-0000-0000-000000000001', 'master@x'),
  ('b3000000-0000-0000-0000-000000000003', 'super@x'),
  ('b4000000-0000-0000-0000-000000000004', 'mgr@x'),
  ('a1000000-0000-0000-0000-000000000001', 'official@x'),
  ('c3000000-0000-0000-0000-000000000003', 'ghost@x'),
  ('c4000000-0000-0000-0000-000000000004', 'phonehost@x'),
  ('d1000000-0000-0000-0000-000000000001', 'admin1@x'), ('d2000000-0000-0000-0000-000000000002', 'admin2@x'), ('d3000000-0000-0000-0000-000000000003', 'admin3@x'),
  ('d4000000-0000-0000-0000-000000000004', 'admin4@x'), ('d5000000-0000-0000-0000-000000000005', 'admin5@x'), ('d6000000-0000-0000-0000-000000000006', 'admin6@x'),
  ('e1000000-0000-0000-0000-000000000001', 'visitor@x');
update public.profiles set is_ghost = true where id = 'c3000000-0000-0000-0000-000000000003';
insert into public.agencies (id, name) values ('a0000000-0000-0000-0000-00000000000a', 'Agency A');
insert into public.staff_roles (user_id, role, agency_id) values
  ('b1000000-0000-0000-0000-000000000001', 'admin', null),
  ('b3000000-0000-0000-0000-000000000003', 'super_admin', null),
  ('b4000000-0000-0000-0000-000000000004', 'agency_manager', 'a0000000-0000-0000-0000-00000000000a');

create temp table res (name text, ok boolean);
create temp table room (id uuid);
grant all on res, room to authenticated, anon;
create function pg_temp.as_user(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, false) $$;
create function pg_temp.err(sql text) returns text language plpgsql as $$ begin execute sql; return ''; exception when others then return sqlerrm; end $$;

-- 1 who may open
select pg_temp.as_user('e1000000-0000-0000-0000-000000000001');
insert into res select '1 an ordinary user cannot open one', pg_temp.err($q$select public.admin_open_official_room('a1000000-0000-0000-0000-000000000001', 'x')$q$) like 'Only a Master or Super Admin%';
select pg_temp.as_user('b4000000-0000-0000-0000-000000000004');
insert into res select '2 an agency manager cannot either', pg_temp.err($q$select public.admin_open_official_room('a1000000-0000-0000-0000-000000000001', 'x')$q$) like 'Only a Master or Super Admin%';

-- 3 a Master opens it
select pg_temp.as_user('b1000000-0000-0000-0000-000000000001');
insert into room select public.admin_open_official_room('a1000000-0000-0000-0000-000000000001', '  SABALIVE Official  ');
insert into res select '3 a Master opens an audio room on MS cloud with 8 seats, listed as official',
  exists (select 1 from public.live_streams s join room on room.id = s.id join public.official_rooms o on o.stream_id = s.id
           where s.status = 'live' and s.mode = 'audio' and s.rtc_provider = 'livekit' and s.seat_count = 8 and s.title = 'SABALIVE Official' and s.host_agora_uid > 0
             and s.host_id = 'a1000000-0000-0000-0000-000000000001' and o.created_by = 'b1000000-0000-0000-0000-000000000001');
insert into res select '4 a second room for the same account is refused', pg_temp.err($q$select public.admin_open_official_room('a1000000-0000-0000-0000-000000000001', 'again')$q$) = 'This account is already live';
insert into res select '5 a ghost, a staff account, a bad title and a bad seat count are refused',
  pg_temp.err($q$select public.admin_open_official_room('c3000000-0000-0000-0000-000000000003', 'x')$q$) like 'A monitoring%'
  and pg_temp.err($q$select public.admin_open_official_room('b4000000-0000-0000-0000-000000000004', 'x')$q$) like 'A staff account%'
  and pg_temp.err($q$select public.admin_open_official_room('c4000000-0000-0000-0000-000000000004', '   ')$q$) like 'Give the room a title%'
  and pg_temp.err($q$select public.admin_open_official_room('c4000000-0000-0000-0000-000000000004', 'x', 5)$q$) like 'Choose 4, 8, 12 or 16%';

-- 6 the stale job: an ordinary silent live ends, the official one stays
insert into public.live_streams (id, host_id, title, mode) values ('f4000000-0000-0000-0000-000000000004', 'c4000000-0000-0000-0000-000000000004', 'phone', 'audio');
update public.live_streams set last_heartbeat_at = now() - interval '2 hours' where id in (select id from room) or id = 'f4000000-0000-0000-0000-000000000004';
select public.end_stale_live_streams();
insert into res select '6 the stale-live job ends the silent phone live and leaves the official room open',
  (select status from public.live_streams where id = 'f4000000-0000-0000-0000-000000000004') = 'ended'
  and (select status from public.live_streams s join room on room.id = s.id) = 'live';

-- 7 admins
select public.admin_set_official_room_admin((select id from room), 'd1000000-0000-0000-0000-000000000001', true);
insert into res select '7 a chosen admin may moderate the room, a visitor may not',
  public.is_room_moderator((select id from room), 'd1000000-0000-0000-0000-000000000001')
  and not public.is_room_moderator((select id from room), 'e1000000-0000-0000-0000-000000000001');
select public.admin_set_official_room_admin((select id from room), u, true)
  from unnest(array['d2000000-0000-0000-0000-000000000002', 'd3000000-0000-0000-0000-000000000003', 'd4000000-0000-0000-0000-000000000004', 'd5000000-0000-0000-0000-000000000005']::uuid[]) u;
insert into res select '8 up to 5 admins, no more',
  pg_temp.err(format($q$select public.admin_set_official_room_admin(%L, 'd6000000-0000-0000-0000-000000000006', true)$q$, (select id from room))) = 'A room can have up to 5 admins';
insert into res select '9 the room''s own account, a ghost and a staff account cannot be admins',
  pg_temp.err(format($q$select public.admin_set_official_room_admin(%L, 'a1000000-0000-0000-0000-000000000001', true)$q$, (select id from room))) like 'That is the room%'
  and pg_temp.err(format($q$select public.admin_set_official_room_admin(%L, 'c3000000-0000-0000-0000-000000000003', true)$q$, (select id from room))) like 'That person cannot%'
  and pg_temp.err(format($q$select public.admin_set_official_room_admin(%L, 'b4000000-0000-0000-0000-000000000004', true)$q$, (select id from room))) like 'A staff account%';
insert into res select '10 admins can only be chosen this way for an official room',
  pg_temp.err($q$select public.admin_set_official_room_admin('f4000000-0000-0000-0000-000000000004', 'd1000000-0000-0000-0000-000000000001', true)$q$) = 'This is not a running official room';

-- 11 what an admin can do, with the app's own functions: lock a seat, clear a seat; never against the room's account
insert into public.live_stream_seats (live_stream_id, seat_number, occupant_id) select id, 3, 'e1000000-0000-0000-0000-000000000001' from room;
select pg_temp.as_user('d1000000-0000-0000-0000-000000000001');
select public.set_seat_lock((select id from room), 5, true);
select public.kick_seat_occupant((select id from room), 3);
insert into res select '11 an admin locks a seat and takes someone off a seat',
  (select 5 = any (locked_seats) from public.live_streams s join room on room.id = s.id)
  and not exists (select 1 from public.live_stream_seats k join room on room.id = k.live_stream_id where k.seat_number = 3);
insert into res select '12 an admin cannot kick the room''s account',
  pg_temp.err(format($q$select public.kick_viewer(%L, 'a1000000-0000-0000-0000-000000000001')$q$, (select id from room))) like '%host%';

-- 13 taking an admin off
select pg_temp.as_user('b3000000-0000-0000-0000-000000000003');
select public.admin_set_official_room_admin((select id from room), 'd1000000-0000-0000-0000-000000000001', false);
insert into res select '13 a Super Admin takes an admin off', not public.is_room_moderator((select id from room), 'd1000000-0000-0000-0000-000000000001');

-- 14 and 15 as an app user (row level security on)
select pg_temp.as_user('e1000000-0000-0000-0000-000000000001');
set role authenticated;
insert into res select '14 an app user can see which room is official', (select count(*) from public.official_rooms) = 1;
insert into res select '15 an app user cannot make a room official or remove the mark',
  pg_temp.err($q$insert into public.official_rooms (stream_id, created_by) values ('f4000000-0000-0000-0000-000000000004', 'e1000000-0000-0000-0000-000000000001')$q$) like 'permission denied%'
  and pg_temp.err($q$delete from public.official_rooms$q$) like 'permission denied%';
reset role;
insert into res select '16 signed-out callers can run neither function',
  not has_function_privilege('anon', 'public.admin_open_official_room(uuid, text, integer)', 'execute')
  and not has_function_privilege('anon', 'public.admin_set_official_room_admin(uuid, uuid, boolean)', 'execute');

-- 17 the staff "Kill stream" still closes it, and it can be opened again with its admins (a Super Admin: a Master may end lives only with the monitor_lives grant)
select pg_temp.as_user('b3000000-0000-0000-0000-000000000003');
select public.admin_end_stream((select id from room));
insert into res select '17 Kill stream still closes an official room', (select status from public.live_streams s join room on room.id = s.id) = 'ended';
truncate room;
insert into room select public.admin_open_official_room('a1000000-0000-0000-0000-000000000001', 'Back again', 12);
insert into res select '18 opened again it keeps its admins',
  public.is_room_moderator((select id from room), 'd2000000-0000-0000-0000-000000000002') and (select seat_count from public.live_streams s join room on room.id = s.id) = 12;

-- 19 and 20 the undo
update public.live_streams set last_heartbeat_at = now() - interval '2 hours' where id in (select id from room);
\i supabase/rollbacks/20261208150000_down.sql
select public.end_stale_live_streams();
insert into res select '19 after the undo the old job ends the room', (select status from public.live_streams s join room on room.id = s.id) = 'ended';
insert into res select '20 the undo removes the table and both functions',
  to_regclass('public.official_rooms') is null and to_regprocedure('public.admin_open_official_room(uuid, text, integer)') is null
  and to_regprocedure('public.admin_set_official_room_admin(uuid, uuid, boolean)') is null;

select name, ok from res order by split_part(name, ' ', 1)::int;
select count(*) filter (where ok) as passed, count(*) filter (where ok is not true) as failed from res;
