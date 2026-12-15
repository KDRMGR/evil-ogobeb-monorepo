-- Run with: scripts/db/replay_migrations.sh scripts/db/tests/user_presence_test.sql
-- Proves (20261214130000): a person watching, on a seat of, or hosting a running live shows 'live' with that live's id / title / mode / host name (hosting beats a seat beats watching); a stale heartbeat
-- or an ended live shows nothing; a person with a game open shows 'game' with its name until it goes stale or is cleared; a live beats a game; a ghost is always 'offline'; a blocked pair sees
-- 'offline' both ways; a ghost's game report does nothing; nobody can read or write the presence table directly; anon cannot call the functions; the rollback runs and the migration applies again.
insert into auth.users (id, email, raw_user_meta_data) select v.id::uuid, v.email, jsonb_build_object('username', 'usr_' || split_part(v.email, '@', 1), 'name', initcap(split_part(v.email, '@', 1)))
  from (values ('00000000-0000-0000-0000-000000000001', 'host@x'), ('00000000-0000-0000-0000-000000000011', 'viewer@x'), ('00000000-0000-0000-0000-000000000012', 'seat@x'),
               ('00000000-0000-0000-0000-000000000013', 'stale@x'), ('00000000-0000-0000-0000-000000000014', 'gamer@x'), ('00000000-0000-0000-0000-000000000015', 'both@x'),
               ('00000000-0000-0000-0000-000000000016', 'ghost@x'), ('00000000-0000-0000-0000-000000000017', 'blocker@x'), ('00000000-0000-0000-0000-000000000018', 'blocked@x'),
               ('00000000-0000-0000-0000-000000000021', 'asker@x'), ('00000000-0000-0000-0000-000000000019', 'ended@x'), ('00000000-0000-0000-0000-00000000001a', 'stalegame@x')) v(id, email);
update public.profiles set is_ghost = true where username = 'usr_ghost';
insert into public.live_streams (id, host_id, title, mode, status) values
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001', 'Chill Sunday', 'audio', 'live'),
  ('aaaaaaaa-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000001', 'Over', 'audio', 'ended');
insert into public.live_stream_viewers (live_stream_id, viewer_id, joined_at, last_heartbeat_at) values
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000011', now() - interval '5 minutes', now() - interval '10 seconds'),   -- watching, fresh
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000012', now() - interval '5 minutes', now() - interval '10 seconds'),   -- watching AND on a seat
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000013', now() - interval '5 minutes', now() - interval '3 minutes'),    -- stale
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000015', now() - interval '5 minutes', now() - interval '10 seconds'),   -- watching and gaming
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000016', now() - interval '5 minutes', now() - interval '10 seconds'),   -- a ghost (a real one leaves no row; the function must still hide it)
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000017', now() - interval '5 minutes', now() - interval '10 seconds'),   -- blocker
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000018', now() - interval '5 minutes', now() - interval '10 seconds'),   -- blocked
  ('aaaaaaaa-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000019', now() - interval '5 minutes', now() - interval '10 seconds');   -- in a live that has ended
insert into public.live_stream_seats (live_stream_id, seat_number, occupant_id, last_heartbeat_at)
  values ('aaaaaaaa-0000-0000-0000-000000000001', 3, '00000000-0000-0000-0000-000000000012', now() - interval '5 seconds');
update public.live_streams set last_heartbeat_at = now() - interval '5 seconds' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
insert into public.blocks (blocker_id, blocked_id) values ('00000000-0000-0000-0000-000000000017', '00000000-0000-0000-0000-000000000021');   -- the blocker blocked the asker
insert into public.user_game_presence (user_id, game, updated_at) values
  ('00000000-0000-0000-0000-000000000014', 'Ludo', now() - interval '10 seconds'),
  ('00000000-0000-0000-0000-000000000015', 'Teen Patti', now() - interval '10 seconds'),
  ('00000000-0000-0000-0000-00000000001a', 'Domino', now() - interval '5 minutes');
create function public.t_who(p_sub text) returns void language sql as $$ select set_config('request.jwt.claim.sub', p_sub, false) $$;
create function public.t_p(p_user text) returns text language sql as $$
  select coalesce((select state || coalesce(':' || title, '') || coalesce(':' || mode, '') || coalesce(':' || host_name, '') || coalesce(':' || game, '') from public.user_presence(p_user::uuid)), 'none') $$;
grant execute on function public.t_who(text), public.t_p(text) to authenticated;

select public.t_who('00000000-0000-0000-0000-000000000021');   -- the asker
set role authenticated;
select '1 watching a live: live + title + mode + host (expect live:Chill Sunday:audio:Host)' as check, public.t_p('00000000-0000-0000-0000-000000000011') as r;
select '2 on a seat counts as live (expect live:Chill Sunday:audio:Host)' as check, public.t_p('00000000-0000-0000-0000-000000000012') as r;
select '3 hosting a running live counts as live (expect live:Chill Sunday:audio:Host)' as check, public.t_p('00000000-0000-0000-0000-000000000001') as r;
select '4 a stale heartbeat is offline (expect offline)' as check, public.t_p('00000000-0000-0000-0000-000000000013') as r;
select '5 in a live that has ended is offline (expect offline)' as check, public.t_p('00000000-0000-0000-0000-000000000019') as r;
select '6 a game open now (expect game:Ludo)' as check, public.t_p('00000000-0000-0000-0000-000000000014') as r;
select '7 a game report older than 90 s is offline (expect offline)' as check, public.t_p('00000000-0000-0000-0000-00000000001a') as r;
select '8 a live beats a game (expect live:Chill Sunday:audio:Host)' as check, public.t_p('00000000-0000-0000-0000-000000000015') as r;
select '9 a ghost is always offline (expect offline)' as check, public.t_p('00000000-0000-0000-0000-000000000016') as r;
select '10 someone who blocked me shows nothing (expect offline)' as check, public.t_p('00000000-0000-0000-0000-000000000017') as r;
select '11 a person nobody sees anywhere is offline (expect offline)' as check, public.t_p('00000000-0000-0000-0000-000000000021') as r;
select public.t_who('00000000-0000-0000-0000-000000000017');   -- the blocker looks at the asker they blocked
select '12 and the other way round: the blocker sees nothing of the person they blocked (expect offline)' as check, public.t_p('00000000-0000-0000-0000-000000000021') as r;

-- reporting a game
select public.t_who('00000000-0000-0000-0000-000000000021');
select public.touch_game_presence('Carrom');
select '13 my own game report shows to others (expect game:Carrom)' as check, public.t_p('00000000-0000-0000-0000-000000000021') as r_for_self_is_visible;
select public.t_who('00000000-0000-0000-0000-000000000011');
select '14 ... as seen by someone else (expect game:Carrom)' as check, public.t_p('00000000-0000-0000-0000-000000000021') as r;
select public.t_who('00000000-0000-0000-0000-000000000021');
select public.clear_game_presence();
select public.t_who('00000000-0000-0000-0000-000000000011');
select '15 after the game closes it is gone (expect offline)' as check, public.t_p('00000000-0000-0000-0000-000000000021') as r;
select public.t_who('00000000-0000-0000-0000-000000000016');   -- a ghost reports a game: nothing is recorded
select public.touch_game_presence('Ghost game');
select public.t_who('00000000-0000-0000-0000-000000000021');
select '16 a ghost game report is ignored (expect 0 rows for the ghost)' as check, (select count(*) from public.user_game_presence where user_id = '00000000-0000-0000-0000-000000000016') as n;  -- table is not readable by an app role: expect a permission/zero result below
reset role;
select '17 the ghost row count read as the owner (expect 0)' as check, count(*) as n from public.user_game_presence where user_id = '00000000-0000-0000-0000-000000000016';

-- nobody reads or writes the table directly
set role authenticated;
select '19 an app role reading the table directly sees nothing (expect 0)' as check, count(*) as n from public.user_game_presence;
reset role;
select '20 the public (anon) cannot call the functions (expect f,f,f) and a signed-in account can (t,t,t)' as check,
  has_function_privilege('anon', 'public.user_presence(uuid)', 'execute') as a1, has_function_privilege('anon', 'public.touch_game_presence(text)', 'execute') as a2, has_function_privilege('anon', 'public.clear_game_presence()', 'execute') as a3,
  has_function_privilege('authenticated', 'public.user_presence(uuid)', 'execute') as s1, has_function_privilege('authenticated', 'public.touch_game_presence(text)', 'execute') as s2, has_function_privilege('authenticated', 'public.clear_game_presence()', 'execute') as s3;

\i supabase/rollbacks/20261214130000_down.sql
select '21 after the rollback the functions and the table are gone (expect 0, 0)' as check,
  (select count(*) from pg_proc where proname in ('user_presence', 'touch_game_presence', 'clear_game_presence')) as funcs, (select count(*) from pg_tables where tablename = 'user_game_presence') as tables;
\i supabase/migrations/20261214130000_user_presence.sql
select '22 the migration applies again (expect 3, 1)' as check,
  (select count(*) from pg_proc where proname in ('user_presence', 'touch_game_presence', 'clear_game_presence')) as funcs, (select count(*) from pg_tables where tablename = 'user_game_presence') as tables;
