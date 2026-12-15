-- Run with: scripts/db/replay_migrations.sh scripts/db/tests/livekit_insanger_only_test.sql
-- Proves (20261206120000): a new MS cloud live is on insanger whatever the flags say (none, only the unlock, only the choice, both off, MS cloud off), an Agora live gets NULL, a value a phone writes is overwritten,
-- a live made earlier never moves, the function is still not executable by app users, and the down script brings the flag-driven choice back (livecore with the flags off) and the up file restores insanger.
insert into auth.users (id, email) values ('a1700000-0000-0000-0000-000000000001', 'host@x'), ('e1700000-0000-0000-0000-0000000000e2', 'super@x');
insert into public.staff_roles (user_id, role) values ('e1700000-0000-0000-0000-0000000000e2', 'super_admin');
create temp table r (n serial, check_name text, ok boolean);
create function public.t_flags(p jsonb) returns void language plpgsql security definer as $$
begin
  perform set_config('request.jwt.claim.sub', 'e1700000-0000-0000-0000-0000000000e2', false);
  update public.app_config set feature_flags = coalesce(feature_flags, '{}'::jsonb) - 'insanger_allowed' - 'insanger_for_new_lives' - 'rtc_livekit_new_lives' || p where id;
end $$;

select public.t_flags('{}'::jsonb);
insert into public.live_streams (id, host_id, title, rtc_provider) values ('11700000-0000-0000-0000-000000000001', 'a1700000-0000-0000-0000-000000000001', 'no flags', 'livekit');
select public.t_flags('{"insanger_allowed": true}'::jsonb);
insert into public.live_streams (id, host_id, title, rtc_provider) values ('11700000-0000-0000-0000-000000000002', 'a1700000-0000-0000-0000-000000000001', 'unlock only', 'livekit');
select public.t_flags('{"insanger_allowed": true, "insanger_for_new_lives": false}'::jsonb);
insert into public.live_streams (id, host_id, title, rtc_provider) values ('11700000-0000-0000-0000-000000000003', 'a1700000-0000-0000-0000-000000000001', 'choice off', 'livekit');
select public.t_flags('{"insanger_for_new_lives": true}'::jsonb);
insert into public.live_streams (id, host_id, title, rtc_provider, rtc_server) values ('11700000-0000-0000-0000-000000000004', 'a1700000-0000-0000-0000-000000000001', 'phone says livecore', 'livekit', 'livecore');
select public.t_flags('{"rtc_livekit_new_lives": false}'::jsonb);
insert into public.live_streams (id, host_id, title, rtc_provider) values ('11700000-0000-0000-0000-000000000005', 'a1700000-0000-0000-0000-000000000001', 'ms cloud switch off, provider livekit', 'livekit');
insert into public.live_streams (id, host_id, title, rtc_provider, rtc_server) values ('11700000-0000-0000-0000-000000000006', 'a1700000-0000-0000-0000-000000000001', 'agora', 'agora', 'insanger');
insert into r(check_name, ok) select '1 no flags at all -> insanger', rtc_server = 'insanger' from public.live_streams where id = '11700000-0000-0000-0000-000000000001';
insert into r(check_name, ok) select '2 the unlock alone -> insanger', rtc_server = 'insanger' from public.live_streams where id = '11700000-0000-0000-0000-000000000002';
insert into r(check_name, ok) select '3 the choice explicitly off -> still insanger (LiveCore can no longer be chosen)', rtc_server = 'insanger' from public.live_streams where id = '11700000-0000-0000-0000-000000000003';
insert into r(check_name, ok) select '4 a value the phone wrote (livecore) is overwritten', rtc_server = 'insanger' from public.live_streams where id = '11700000-0000-0000-0000-000000000004';
insert into r(check_name, ok) select '5 a livekit live is on insanger whatever the MS cloud switch says (the app decides the provider, the database only the server)', rtc_server = 'insanger' from public.live_streams where id = '11700000-0000-0000-0000-000000000005';
insert into r(check_name, ok) select '6 an Agora live has no server', rtc_server is null from public.live_streams where id = '11700000-0000-0000-0000-000000000006';
select public.t_flags('{"insanger_allowed": true, "insanger_for_new_lives": true}'::jsonb);
insert into r(check_name, ok) select '7 a live made earlier never moves when the flags change', (select rtc_server from public.live_streams where id = '11700000-0000-0000-0000-000000000002') = 'insanger';
insert into r(check_name, ok) select '8 app users still cannot run livekit_server_for_new()', not has_function_privilege('authenticated', 'public.livekit_server_for_new()', 'execute') and not has_function_privilege('anon', 'public.livekit_server_for_new()', 'execute');
\i supabase/rollbacks/20261206120000_down.sql
select public.t_flags('{}'::jsonb);
insert into public.live_streams (id, host_id, title, rtc_provider) values ('11700000-0000-0000-0000-000000000007', 'a1700000-0000-0000-0000-000000000001', 'after down, flags off', 'livekit');
insert into r(check_name, ok) select '9 the down script brings the flag-driven choice back: flags off -> livecore', rtc_server = 'livecore' from public.live_streams where id = '11700000-0000-0000-0000-000000000007';
\i supabase/migrations/20261206120000_livekit_insanger_only.sql
\i supabase/migrations/20261206120000_livekit_insanger_only.sql
insert into public.live_streams (id, host_id, title, rtc_provider) values ('11700000-0000-0000-0000-000000000008', 'a1700000-0000-0000-0000-000000000001', 'after up again', 'livekit');
insert into r(check_name, ok) select '10 the up file again (twice) restores insanger', rtc_server = 'insanger' from public.live_streams where id = '11700000-0000-0000-0000-000000000008';
select n, check_name, case when ok then 'PASS' else 'FAIL' end as result from r order by n;
