-- SUPERSEDED by 20261206120000 (a new MS cloud live is ALWAYS on Insanger now): these checks describe the flag-driven choice and only pass against the history WITHOUT that migration:
--   REPLAY_SKIP="20261206120000" scripts/db/replay_migrations.sh scripts/db/tests/insanger_choice_on_again_test.sql
-- Run with: scripts/db/replay_migrations.sh scripts/db/tests/insanger_choice_on_again_test.sql
-- Proves (20261206110000): after the whole history (on, flip off, on again) a new MS cloud live is on insanger, the other flags are untouched, the down script sends new lives to livecore, and the up file again restores insanger.
insert into auth.users (id, email) values ('a1600000-0000-0000-0000-000000000001', 'host@x');
create temp table r (n serial, check_name text, ok boolean);
create temp table before_flags as select feature_flags - 'insanger_for_new_lives' as f from public.app_config where id;
insert into public.live_streams (id, host_id, title, rtc_provider) values ('11600000-0000-0000-0000-000000000001', 'a1600000-0000-0000-0000-000000000001', 'after up', 'livekit');
insert into r(check_name, ok) select '1 after on-again a new MS cloud live is on insanger', (select rtc_server from public.live_streams where id = '11600000-0000-0000-0000-000000000001') = 'insanger';
insert into r(check_name, ok) select '2 unlock, MS cloud and the choice are all on', (select feature_flags->'insanger_allowed' = 'true'::jsonb and feature_flags->'rtc_livekit_new_lives' = 'true'::jsonb and feature_flags->'insanger_for_new_lives' = 'true'::jsonb from public.app_config where id);
\i supabase/rollbacks/20261206110000_down.sql
insert into public.live_streams (id, host_id, title, rtc_provider) values ('11600000-0000-0000-0000-000000000002', 'a1600000-0000-0000-0000-000000000001', 'after down', 'livekit');
insert into r(check_name, ok) select '3 the down script sends a new live to livecore', (select rtc_server from public.live_streams where id = '11600000-0000-0000-0000-000000000002') = 'livecore';
insert into r(check_name, ok) select '4 the live made before the down script stays on insanger', (select rtc_server from public.live_streams where id = '11600000-0000-0000-0000-000000000001') = 'insanger';
\i supabase/migrations/20261206110000_insanger_choice_on_again.sql
\i supabase/migrations/20261206110000_insanger_choice_on_again.sql
insert into public.live_streams (id, host_id, title, rtc_provider) values ('11600000-0000-0000-0000-000000000003', 'a1600000-0000-0000-0000-000000000001', 'after up again', 'livekit');
insert into r(check_name, ok) select '5 the up file again (twice) restores insanger', (select rtc_server from public.live_streams where id = '11600000-0000-0000-0000-000000000003') = 'insanger';
insert into r(check_name, ok) select '6 no other flag was touched', (select feature_flags - 'insanger_for_new_lives' from public.app_config where id) = (select f from before_flags);
select n, check_name, case when ok then 'PASS' else 'FAIL' end as result from r order by n;
