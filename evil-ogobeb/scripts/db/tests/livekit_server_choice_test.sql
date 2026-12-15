-- SUPERSEDED by 20261206120000 (a new MS cloud live is ALWAYS on Insanger now): these checks describe the flag-driven choice and only pass against the history WITHOUT that migration:
--   REPLAY_SKIP="20261206120000" scripts/db/replay_migrations.sh scripts/db/tests/livekit_server_choice_test.sql
-- Run with: scripts/db/replay_migrations.sh scripts/db/tests/livekit_server_choice_test.sql
-- Proves (20261205100000): a new MS cloud live gets 'livecore' by default; Insanger is chosen only when BOTH insanger_allowed and insanger_for_new_lives are true; an Agora live gets no server;
-- whatever a phone writes into rtc_server on insert is overwritten; an existing live never changes server when the switches flip; a phone cannot update the column; the check refuses other names.
insert into auth.users (id, email) values ('a1400000-0000-0000-0000-000000000001', 'host@x'), ('e1400000-0000-0000-0000-0000000000e2', 'super@x');
insert into public.staff_roles (user_id, role) values ('e1400000-0000-0000-0000-0000000000e2', 'super_admin');
create temp table r (n serial, check_name text, ok boolean);
create function public.t_who(p_sub text) returns void language sql as $$ select set_config('request.jwt.claim.sub', p_sub, false) $$;
create function public.t_flags(p jsonb) returns void language plpgsql security definer as $$
declare v_was text := current_setting('request.jwt.claim.sub', true);
begin
  perform set_config('request.jwt.claim.sub', 'e1400000-0000-0000-0000-0000000000e2', false);   -- only a Super Admin may change release controls
  update public.app_config set feature_flags = coalesce(feature_flags, '{}'::jsonb) - 'insanger_allowed' - 'insanger_for_new_lives' || p where id;
  perform set_config('request.jwt.claim.sub', coalesce(v_was, ''), false);
end $$;

-- 1. defaults: nothing set -> livecore
insert into public.live_streams (id, host_id, title, rtc_provider) values ('11400000-0000-0000-0000-000000000001', 'a1400000-0000-0000-0000-000000000001', 'default', 'livekit');
insert into r(check_name, ok) select '1 with no switch set a new MS cloud live is on livecore', (select rtc_server from public.live_streams where id = '11400000-0000-0000-0000-000000000001') = 'livecore';

-- 2. the choice alone is not enough (Insanger is still locked)
select public.t_flags('{"insanger_for_new_lives": true}'::jsonb);
insert into public.live_streams (id, host_id, title, rtc_provider) values ('11400000-0000-0000-0000-000000000002', 'a1400000-0000-0000-0000-000000000001', 'locked', 'livekit');
insert into r(check_name, ok) select '2 insanger_for_new_lives without insanger_allowed still gives livecore (hidden and off)', (select rtc_server from public.live_streams where id = '11400000-0000-0000-0000-000000000002') = 'livecore';

-- 3. the unlock alone is not enough either
select public.t_flags('{"insanger_allowed": true}'::jsonb);
insert into public.live_streams (id, host_id, title, rtc_provider) values ('11400000-0000-0000-0000-000000000003', 'a1400000-0000-0000-0000-000000000001', 'unlocked only', 'livekit');
insert into r(check_name, ok) select '3 insanger_allowed alone still gives livecore (the choice is off)', (select rtc_server from public.live_streams where id = '11400000-0000-0000-0000-000000000003') = 'livecore';

-- 4. both on -> insanger; and a phone that writes 'livecore' is overridden
select public.t_flags('{"insanger_allowed": true, "insanger_for_new_lives": true}'::jsonb);
insert into public.live_streams (id, host_id, title, rtc_provider, rtc_server) values ('11400000-0000-0000-0000-000000000004', 'a1400000-0000-0000-0000-000000000001', 'both on', 'livekit', 'livecore');
insert into r(check_name, ok) select '4 both switches on -> insanger, and a value the phone wrote is overwritten', (select rtc_server from public.live_streams where id = '11400000-0000-0000-0000-000000000004') = 'insanger';

-- 5. an Agora live gets no server, even when a phone asks for one
insert into public.live_streams (id, host_id, title, rtc_provider, rtc_server) values ('11400000-0000-0000-0000-000000000005', 'a1400000-0000-0000-0000-000000000001', 'agora', 'agora', 'insanger');
insert into r(check_name, ok) select '5 an Agora live has no server (NULL) whatever the insert said', (select rtc_server is null from public.live_streams where id = '11400000-0000-0000-0000-000000000005');

-- 6. flipping the switches never moves a live that already exists
select public.t_flags('{}'::jsonb);
insert into r(check_name, ok) select '6 existing lives keep their server when the switches go off (insanger stays insanger, livecore stays livecore)',
  (select rtc_server from public.live_streams where id = '11400000-0000-0000-0000-000000000004') = 'insanger'
  and (select rtc_server from public.live_streams where id = '11400000-0000-0000-0000-000000000001') = 'livecore';

-- 7. a live that was made before this column existed is NULL (= livecore for the functions)
insert into public.live_streams (id, host_id, title) values ('11400000-0000-0000-0000-000000000006', 'a1400000-0000-0000-0000-000000000001', 'no provider given');
insert into r(check_name, ok) select '7 a live with the default provider (agora) is NULL', (select rtc_server is null from public.live_streams where id = '11400000-0000-0000-0000-000000000006');

-- 8. the check refuses other names (as the owner of the table, bypassing the trigger)
do $$ begin
  begin update public.live_streams set rtc_server = 'somewhere' where id = '11400000-0000-0000-0000-000000000001'; insert into r(check_name, ok) values ('8 an unknown server name is refused', false);
  exception when check_violation then insert into r(check_name, ok) values ('8 an unknown server name is refused', true); end;
end $$;

-- 9. a signed-in phone cannot UPDATE the column
select public.t_who('a1400000-0000-0000-0000-000000000001');
grant all on r to authenticated; grant usage, select on sequence r_n_seq to authenticated;
set role authenticated;
do $$ begin
  begin update public.live_streams set rtc_server = 'insanger' where id = '11400000-0000-0000-0000-000000000001'; insert into r(check_name, ok) values ('9 a phone cannot change the server of its live', false);
  exception when insufficient_privilege then insert into r(check_name, ok) values ('9 a phone cannot change the server of its live', true); end;
end $$;
reset role;
insert into r(check_name, ok) select '9b ... and the live is unchanged', (select rtc_server from public.live_streams where id = '11400000-0000-0000-0000-000000000001') = 'livecore';

select n, check_name, ok from r order by n;
select case when count(*) filter (where not ok) = 0 then 'ALL PASSED (' || count(*) || ' checks)' else count(*) filter (where not ok) || ' CHECK(S) FAILED' end as result from r;
