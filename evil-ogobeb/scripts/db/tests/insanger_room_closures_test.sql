-- Run with: scripts/db/replay_migrations.sh scripts/db/tests/insanger_room_closures_test.sql
-- Proves 20261207100000 (tell Insanger when a room is over): ending an Insanger live queues exactly one row (and a heartbeat does not), an Agora live queues nothing, nothing is posted
-- while the switch is off, a post goes to insanger-room-end with the internal secret when it is on, a running live that is deleted is queued, a PK arena is queued when its battle ends
-- (not when an unanswered invite is cancelled), a broken sender never stops a live from ending, the retry job respects the tries / age / switch rules and prunes old rows, app users can
-- neither read the queue nor call the functions, and the down script removes everything. Every check prints ok = t.
set time zone 'UTC';
insert into auth.users (id, email) values
  ('a1000000-0000-0000-0000-000000000001', 'h1@x'),
  ('a2000000-0000-0000-0000-000000000002', 'h2@x'),
  ('a3000000-0000-0000-0000-000000000003', 'h3@x'),
  ('a4000000-0000-0000-0000-000000000004', 'h4@x'),
  ('a5000000-0000-0000-0000-000000000005', 'h5@x'),
  ('a6000000-0000-0000-0000-000000000006', 'h6@x'),
  ('a7000000-0000-0000-0000-000000000007', 'h7@x');

create temp table r (n serial, check_name text, ok boolean);

-- the replay's net.http_post does nothing: record what would have been posted
create table public.test_posts (n serial, url text, headers jsonb, body jsonb);
create or replace function net.http_post(url text, body jsonb default null, headers jsonb default null, params jsonb default null, timeout_milliseconds int default 1000)
returns bigint language plpgsql as $$ begin insert into public.test_posts (url, headers, body) values (url, headers, body); return 1; end $$;

-- lives: 1, 2, 4, 5, 6, 7 on MS cloud (= Insanger for a new live), 3 on Agora
insert into public.live_streams (id, host_id, title, mode, rtc_provider) values
  ('f1000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001', 'one',   'video', 'livekit'),
  ('f2000000-0000-0000-0000-000000000002', 'a2000000-0000-0000-0000-000000000002', 'two',   'audio', 'livekit'),
  ('f3000000-0000-0000-0000-000000000003', 'a3000000-0000-0000-0000-000000000003', 'three', 'video', 'agora'),
  ('f4000000-0000-0000-0000-000000000004', 'a4000000-0000-0000-0000-000000000004', 'four',  'video', 'livekit'),
  ('f5000000-0000-0000-0000-000000000005', 'a5000000-0000-0000-0000-000000000005', 'five',  'video', 'livekit'),
  ('f6000000-0000-0000-0000-000000000006', 'a6000000-0000-0000-0000-000000000006', 'six',   'video', 'livekit'),
  ('f7000000-0000-0000-0000-000000000007', 'a7000000-0000-0000-0000-000000000007', 'seven', 'video', 'livekit');

insert into r(check_name, ok) select '0 a new MS cloud live is on Insanger and an Agora live is not',
  (select count(*) from public.live_streams where rtc_server = 'insanger') = 6
  and (select rtc_server from public.live_streams where id = 'f3000000-0000-0000-0000-000000000003') is null;

-- 1 a heartbeat-like update queues nothing
update public.live_streams set title = 'one again' where id = 'f1000000-0000-0000-0000-000000000001';
update public.live_streams set status = 'live' where id = 'f1000000-0000-0000-0000-000000000001';
insert into r(check_name, ok) select '1 an update that does not end the live queues nothing', (select count(*) from public.rtc_room_closures) = 0;

-- 2 ending with the switch OFF: queued, not posted
update public.live_streams set status = 'ended', ended_at = now() where id = 'f1000000-0000-0000-0000-000000000001';
insert into r(check_name, ok) select '2 ending an Insanger live queues one row for its id',
  (select count(*) from public.rtc_room_closures where room = 'f1000000-0000-0000-0000-000000000001' and reason = 'live_ended' and attempts = 0 and sent_at is null) = 1;
insert into r(check_name, ok) select '2b with the switch off nothing is posted', (select count(*) from public.test_posts) = 0;
update public.live_streams set status = 'ended' where id = 'f1000000-0000-0000-0000-000000000001';
insert into r(check_name, ok) select '2c ending it a second time adds nothing', (select count(*) from public.rtc_room_closures) = 1;

-- 3 an Agora live queues nothing
update public.live_streams set status = 'ended' where id = 'f3000000-0000-0000-0000-000000000003';
insert into r(check_name, ok) select '3 ending an Agora live queues nothing', (select count(*) from public.rtc_room_closures) = 1;

-- 4 switch ON: posted at once, to the function, with the internal secret
update public.app_config set feature_flags = coalesce(feature_flags, '{}'::jsonb) || '{"insanger_room_closures": true}'::jsonb where id;
update public.live_streams set status = 'ended' where id = 'f2000000-0000-0000-0000-000000000002';
insert into r(check_name, ok) select '4 with the switch on the end is posted at once to insanger-room-end',
  (select count(*) from public.test_posts p join public.rtc_room_closures c on (p.body ->> 'id')::bigint = c.id
    where c.room = 'f2000000-0000-0000-0000-000000000002' and p.url like '%/functions/v1/insanger-room-end' and c.attempts = 1) = 1;
insert into r(check_name, ok) select '4b the post carries the internal secret and nothing but the row id',
  (select headers ->> 'X-Internal-Secret' = (select decrypted_secret from vault.decrypted_secrets where name = 'push_internal_secret')
          and length(headers ->> 'X-Internal-Secret') > 20 and body = jsonb_build_object('id', (body ->> 'id')::bigint)
     from public.test_posts order by n desc limit 1);

-- 5 deleting a RUNNING Insanger live queues it; deleting an ended one adds nothing
delete from public.live_streams where id = 'f4000000-0000-0000-0000-000000000004';
insert into r(check_name, ok) select '5 deleting a running live queues it',
  (select count(*) from public.rtc_room_closures where room = 'f4000000-0000-0000-0000-000000000004' and reason = 'live_deleted') = 1;
delete from public.live_streams where id = 'f2000000-0000-0000-0000-000000000002';
insert into r(check_name, ok) select '5b deleting an ended live adds nothing', (select count(*) from public.rtc_room_closures) = 3;

-- 6 PK arenas
insert into public.pk_battles (id, stream_a_id, stream_b_id, host_a_id, host_b_id, status) values
  ('b6000000-0000-0000-0000-000000000006', 'f5000000-0000-0000-0000-000000000005', 'f6000000-0000-0000-0000-000000000006', 'a5000000-0000-0000-0000-000000000005', 'a6000000-0000-0000-0000-000000000006', 'live'),
  ('b7000000-0000-0000-0000-000000000007', 'f6000000-0000-0000-0000-000000000006', 'f5000000-0000-0000-0000-000000000005', 'a6000000-0000-0000-0000-000000000006', 'a5000000-0000-0000-0000-000000000005', 'invited');
update public.pk_battles set status = 'finished' where id = 'b6000000-0000-0000-0000-000000000006';
update public.pk_battles set status = 'cancelled' where id = 'b7000000-0000-0000-0000-000000000007';
insert into r(check_name, ok) select '6 a finished battle queues its arena',
  (select count(*) from public.rtc_room_closures where room = 'pk-b6000000-0000-0000-0000-000000000006' and reason = 'pk_over') = 1;
insert into r(check_name, ok) select '6b an invite that was never accepted queues nothing (it never had an arena)',
  (select count(*) from public.rtc_room_closures where room = 'pk-b7000000-0000-0000-0000-000000000007') = 0;

-- 7 a broken sender never stops a live from ending, and the row is kept for the retry
create or replace function net.http_post(url text, body jsonb default null, headers jsonb default null, params jsonb default null, timeout_milliseconds int default 1000)
returns bigint language plpgsql as $$ begin raise exception 'pg_net is down'; end $$;
update public.live_streams set status = 'ended' where id = 'f5000000-0000-0000-0000-000000000005';
insert into r(check_name, ok) select '7 the live still ends when posting fails',
  (select status from public.live_streams where id = 'f5000000-0000-0000-0000-000000000005') = 'ended';
insert into r(check_name, ok) select '7b and its row waits for the retry job',
  (select count(*) from public.rtc_room_closures where room = 'f5000000-0000-0000-0000-000000000005' and sent_at is null) = 1;

-- 7c even a broken queue never stops a live from ending
alter table public.rtc_room_closures rename to rtc_room_closures_away;
update public.live_streams set status = 'ended' where id = 'f6000000-0000-0000-0000-000000000006';
alter table public.rtc_room_closures_away rename to rtc_room_closures;
insert into r(check_name, ok) select '7c the live still ends when the queue itself is broken',
  (select status from public.live_streams where id = 'f6000000-0000-0000-0000-000000000006') = 'ended';

-- 8 the retry job
create or replace function net.http_post(url text, body jsonb default null, headers jsonb default null, params jsonb default null, timeout_milliseconds int default 1000)
returns bigint language plpgsql as $$ begin insert into public.test_posts (url, headers, body) values (url, headers, body); return 1; end $$;
delete from public.test_posts;
delete from public.rtc_room_closures;
insert into public.rtc_room_closures (room, reason, created_at, attempts, last_attempt_at, sent_at) values
  ('due-never-tried',  'live_ended', now() - interval '10 minutes', 0, null, null),
  ('due-tried-before', 'live_ended', now() - interval '20 minutes', 3, now() - interval '6 minutes', null),
  ('just-tried',       'live_ended', now() - interval '20 minutes', 1, now() - interval '1 minute', null),
  ('out-of-tries',     'live_ended', now() - interval '2 hours',    8, now() - interval '1 hour', null),
  ('too-old',          'live_ended', now() - interval '25 hours',   0, null, null),
  ('already-sent',     'live_ended', now() - interval '1 hour',     1, now() - interval '1 hour', now()),
  ('ancient',          'live_ended', now() - interval '4 days',     0, null, null);
create temp table t8 as select public.retry_room_closures() as n;
insert into r(check_name, ok) select '8 the retry job sends the two that are due and no others',
  (select n from t8) = 2 and (select count(*) from public.test_posts) = 2
  and (select count(*) from public.rtc_room_closures where room in ('due-never-tried', 'due-tried-before') and last_attempt_at > now() - interval '1 minute') = 2;
insert into r(check_name, ok) select '8b rows older than 3 days are removed, the rest stay',
  (select count(*) from public.rtc_room_closures where room = 'ancient') = 0 and (select count(*) from public.rtc_room_closures) = 6;
create temp table t8c as select public.retry_room_closures() as n;
insert into r(check_name, ok) select '8c running it again at once sends nothing', (select n from t8c) = 0;
update public.rtc_room_closures set last_attempt_at = null;
update public.app_config set feature_flags = feature_flags - 'insanger_room_closures' where id;
create temp table t8d as select public.retry_room_closures() as n;
insert into r(check_name, ok) select '8d with the switch off the retry job sends nothing', (select n from t8d) = 0;

-- 9 app users can do none of it
create function pg_temp.refused_as(p_role text, p_sql text) returns boolean language plpgsql as $$
begin
  execute format('set local role %I', p_role);
  begin
    execute p_sql;
    reset role;
    return false;
  exception when insufficient_privilege then
    reset role;
    return true;
  end;
end $$;
insert into r(check_name, ok) select '9 anon and a signed-in user cannot read or write the queue',
  pg_temp.refused_as('anon', 'select * from public.rtc_room_closures') and pg_temp.refused_as('authenticated', 'select * from public.rtc_room_closures')
  and pg_temp.refused_as('authenticated', 'insert into public.rtc_room_closures (room, reason) values (''x'', ''live_ended'')');
insert into r(check_name, ok) select '9b and cannot call the functions',
  pg_temp.refused_as('authenticated', 'select public.queue_room_closure(''x'', ''live_ended'')') and pg_temp.refused_as('authenticated', 'select public.send_room_closure(1)')
  and pg_temp.refused_as('anon', 'select public.retry_room_closures()') and pg_temp.refused_as('authenticated', 'select public.room_closures_on()');

-- 10 the down script
\i supabase/rollbacks/20261207100000_down.sql
insert into r(check_name, ok) select '10 the down script removes the table, the functions and the triggers',
  to_regclass('public.rtc_room_closures') is null
  and (select count(*) from pg_proc where proname in ('room_closures_on', 'send_room_closure', 'queue_room_closure', 'on_live_room_over', 'on_pk_room_over', 'retry_room_closures')) = 0
  and (select count(*) from pg_trigger where tgname in ('live_streams_room_closure', 'live_streams_room_closure_delete', 'pk_battles_room_closure')) = 0;
\i supabase/rollbacks/20261207100000_down.sql
update public.live_streams set status = 'ended' where id = 'f7000000-0000-0000-0000-000000000007';
insert into r(check_name, ok) select '10b a second rollback is harmless and lives still end', (select status from public.live_streams where id = 'f7000000-0000-0000-0000-000000000007') = 'ended';

select n, check_name, ok from r order by n;
select count(*) filter (where ok) as passed, count(*) filter (where ok is not true) as failed from r;
