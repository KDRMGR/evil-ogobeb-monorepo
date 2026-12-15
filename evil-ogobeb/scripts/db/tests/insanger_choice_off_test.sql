-- SUPERSEDED by 20261206120000 (a new MS cloud live is ALWAYS on Insanger now): these checks describe the flag-driven choice and only pass against the history WITHOUT that migration:
--   REPLAY_SKIP="20261206120000" scripts/db/replay_migrations.sh scripts/db/tests/insanger_choice_off_test.sql
-- Run with: scripts/db/replay_migrations.sh scripts/db/tests/insanger_choice_off_test.sql
-- Proves (20261206100000): after the whole history (switch on, then flip) the unlock and MS cloud stay on, the Insanger choice is off, a new MS cloud live is on livecore, the other flags are untouched;
-- the down script puts the choice back (a new live is on insanger) and the up file again flips it off. Running either twice changes nothing more.
insert into auth.users (id, email) values ('a1500000-0000-0000-0000-000000000001', 'host@x');
create temp table r (n serial, check_name text, ok boolean);
create temp table before_flags as select feature_flags - 'insanger_for_new_lives' as f from public.app_config where id;
insert into public.live_streams (id, host_id, title, rtc_provider) values ('11500000-0000-0000-0000-000000000001', 'a1500000-0000-0000-0000-000000000001', 'after flip', 'livekit');
insert into r(check_name, ok) select '1 after the flip a new MS cloud live is on livecore', (select rtc_server from public.live_streams where id = '11500000-0000-0000-0000-000000000001') = 'livecore';
insert into r(check_name, ok) select '2 the unlock and MS cloud for new lives are still on, the choice is off',
  (select feature_flags->'insanger_allowed' = 'true'::jsonb and feature_flags->'rtc_livekit_new_lives' = 'true'::jsonb and feature_flags->'insanger_for_new_lives' = 'false'::jsonb from public.app_config where id);
\i supabase/rollbacks/20261206100000_down.sql
insert into public.live_streams (id, host_id, title, rtc_provider) values ('11500000-0000-0000-0000-000000000002', 'a1500000-0000-0000-0000-000000000001', 'after down', 'livekit');
insert into r(check_name, ok) select '3 the down script puts the choice back: a new live is on insanger', (select rtc_server from public.live_streams where id = '11500000-0000-0000-0000-000000000002') = 'insanger';
insert into r(check_name, ok) select '4 the live made before the down script stays on livecore', (select rtc_server from public.live_streams where id = '11500000-0000-0000-0000-000000000001') = 'livecore';
\i supabase/migrations/20261206100000_insanger_choice_off.sql
\i supabase/migrations/20261206100000_insanger_choice_off.sql
insert into public.live_streams (id, host_id, title, rtc_provider) values ('11500000-0000-0000-0000-000000000003', 'a1500000-0000-0000-0000-000000000001', 'after up again', 'livekit');
insert into r(check_name, ok) select '5 the up file again (twice) flips it off: a new live is on livecore', (select rtc_server from public.live_streams where id = '11500000-0000-0000-0000-000000000003') = 'livecore';
insert into r(check_name, ok) select '6 no other flag was touched by up, down or up again', (select feature_flags - 'insanger_for_new_lives' from public.app_config where id) = (select f from before_flags);
select n, check_name, case when ok then 'PASS' else 'FAIL' end as result from r order by n;
