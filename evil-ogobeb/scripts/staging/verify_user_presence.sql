-- Exercises user_presence / touch_game_presence / clear_game_presence (20261214130000) on STAGING with the real grants, then rolls back. Run through scripts/staging/verify_user_presence.sh.
-- Builds its own live, viewer, gamer, ghost and blocked pair inside the transaction. Safe: ends in ROLLBACK.
begin;
create temp table res (n serial, step text, ok boolean, info text);
grant all on res to public;
grant all on res_n_seq to public;
create temp table ids (k text primary key, val text);
grant all on ids to public;
do $$
declare
  h uuid := gen_random_uuid(); w uuid := gen_random_uuid(); g uuid := gen_random_uuid(); gh uuid := gen_random_uuid(); bl uuid := gen_random_uuid(); me uuid := gen_random_uuid();
  s uuid := gen_random_uuid();
begin
  insert into auth.users (id, aud, role, email, raw_user_meta_data) values
    (h,  'authenticated', 'authenticated', 'zz-smoke-pph@staging.sabalive.test',  '{"name":"ZZ PP Host","username":"zz_pp_h"}'),
    (w,  'authenticated', 'authenticated', 'zz-smoke-ppw@staging.sabalive.test',  '{"name":"ZZ PP Watcher","username":"zz_pp_w"}'),
    (g,  'authenticated', 'authenticated', 'zz-smoke-ppg@staging.sabalive.test',  '{"name":"ZZ PP Gamer","username":"zz_pp_g"}'),
    (gh, 'authenticated', 'authenticated', 'zz-smoke-ppx@staging.sabalive.test',  '{"name":"ZZ PP Ghost","username":"zz_pp_x"}'),
    (bl, 'authenticated', 'authenticated', 'zz-smoke-ppb@staging.sabalive.test',  '{"name":"ZZ PP Blocker","username":"zz_pp_b"}'),
    (me, 'authenticated', 'authenticated', 'zz-smoke-ppm@staging.sabalive.test',  '{"name":"ZZ PP Me","username":"zz_pp_m"}');
  update public.profiles set is_ghost = true where id = gh;
  insert into public.live_streams (id, host_id, title, mode, status, last_heartbeat_at) values (s, h, 'ZZ PP live', 'audio', 'live', now());
  insert into public.live_stream_viewers (live_stream_id, viewer_id, last_heartbeat_at) values (s, w, now()), (s, gh, now()), (s, bl, now());
  insert into public.blocks (blocker_id, blocked_id) values (bl, me);
  insert into ids values ('s', s::text), ('h', h::text), ('w', w::text), ('g', g::text), ('gh', gh::text), ('bl', bl::text), ('me', me::text);
end
$$;
set local role authenticated;
do $$
declare
  me uuid := (select val::uuid from ids where k = 'me'); w uuid := (select val::uuid from ids where k = 'w'); g uuid := (select val::uuid from ids where k = 'g');
  h uuid := (select val::uuid from ids where k = 'h'); gh uuid := (select val::uuid from ids where k = 'gh'); bl uuid := (select val::uuid from ids where k = 'bl');
  s uuid := (select val::uuid from ids where k = 's'); r record; n bigint;
begin
  perform set_config('request.jwt.claim.sub', me::text, true);
  perform set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', me), true);
  select * into r from public.user_presence(w);
  insert into res(step, ok, info) values ('1 a person watching a live shows as live with its id, title, mode and host', r.state = 'live' and r.stream_id = s and r.title = 'ZZ PP live' and r.mode = 'audio' and r.host_name = 'ZZ PP Host', r.state || ' / ' || coalesce(r.title, '-'));
  select * into r from public.user_presence(h);
  insert into res(step, ok, info) values ('2 the host of a running live shows as live', r.state = 'live' and r.stream_id = s, r.state);
  select * into r from public.user_presence(gh);
  insert into res(step, ok, info) values ('3 a ghost is always offline, even with a viewer row', r.state = 'offline', r.state);
  select * into r from public.user_presence(bl);
  insert into res(step, ok, info) values ('4 someone who blocked me shows nothing', r.state = 'offline', r.state);
  select * into r from public.user_presence(g);
  insert into res(step, ok, info) values ('5 someone doing nothing is offline', r.state = 'offline', r.state);
  -- the gamer reports a game
  perform set_config('request.jwt.claim.sub', g::text, true);
  perform set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', g), true);
  perform public.touch_game_presence('Ludo');
  perform set_config('request.jwt.claim.sub', me::text, true);
  perform set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', me), true);
  select * into r from public.user_presence(g);
  insert into res(step, ok, info) values ('6 a game report shows as game with its name', r.state = 'game' and r.game = 'Ludo', r.state || ' / ' || coalesce(r.game, '-'));
  perform set_config('request.jwt.claim.sub', g::text, true);
  perform set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', g), true);
  perform public.clear_game_presence();
  perform set_config('request.jwt.claim.sub', me::text, true);
  perform set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', me), true);
  select * into r from public.user_presence(g);
  insert into res(step, ok, info) values ('7 after the game closes it is offline again', r.state = 'offline', r.state);
  select count(*) into n from public.user_game_presence;
  insert into res(step, ok, info) values ('8 an app account cannot read the presence table directly', n = 0, n::text);
end
$$;
reset role;
set local role anon;
do $$
begin
  begin
    perform * from public.user_presence(gen_random_uuid());
    insert into res(step, ok, info) values ('9 the public (anon) cannot call user_presence', false, 'it was allowed');
  exception when insufficient_privilege then insert into res(step, ok, info) values ('9 the public (anon) cannot call user_presence', true, 'permission denied');
  when others then insert into res(step, ok, info) values ('9 the public (anon) cannot call user_presence', sqlerrm like 'permission denied%', sqlerrm); end;
end
$$;
reset role;
select n, step, ok, info from res order by n;
rollback;
