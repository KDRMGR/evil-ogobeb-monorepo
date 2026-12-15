-- Run with: scripts/db/replay_migrations.sh scripts/db/tests/agency_ranking_pictures_test.sql
-- Proves 20261208140000 (the agency picture on the Agency leaderboard) and its undo. The last line must read failed = 0.
create temp table res (name text, ok boolean);
insert into auth.users (id, email) values ('a1000000-0000-0000-0000-000000000001', 'someone@x');
insert into public.agencies (id, name, avatar_url) values
  ('c1000000-0000-0000-0000-000000000001', 'With picture', 'https://x/one.webp'),
  ('c2000000-0000-0000-0000-000000000002', 'No picture', null),
  ('c3000000-0000-0000-0000-000000000003', 'Blank', '   '),
  ('c4000000-0000-0000-0000-000000000004', 'Not asked for', 'https://x/four.webp');

-- as an ordinary signed-in app user (who cannot read the agencies table itself)
select set_config('request.jwt.claim.sub', 'a1000000-0000-0000-0000-000000000001', false),
       set_config('request.jwt.claims', '{"sub":"a1000000-0000-0000-0000-000000000001","role":"authenticated"}', false);
set role authenticated;
create temp table got as
  select * from public.agency_ranking_pictures(array['c1000000-0000-0000-0000-000000000001', 'c2000000-0000-0000-0000-000000000002', 'c3000000-0000-0000-0000-000000000003']::uuid[]);
create temp table direct as select count(*) as n from public.agencies;
reset role;

insert into res select '1 the picture of an agency that has one', (select count(*) from got where agency_id = 'c1000000-0000-0000-0000-000000000001' and avatar_url = 'https://x/one.webp') = 1;
insert into res select '2 agencies without a picture (or a blank one) are left out', (select count(*) from got) = 1;
insert into res select '3 only the agencies asked for', not exists (select 1 from got where agency_id = 'c4000000-0000-0000-0000-000000000004');
insert into res select '4 the same user still cannot read the agencies table', (select n from direct) = 0;
insert into res select '5 signed-out callers may not run it', not has_function_privilege('anon', 'public.agency_ranking_pictures(uuid[])', 'execute');
insert into res select '6 an empty list answers nothing', (select count(*) from public.agency_ranking_pictures('{}'::uuid[])) = 0;

\i supabase/rollbacks/20261208140000_down.sql
insert into res select '7 the undo removes the function', to_regprocedure('public.agency_ranking_pictures(uuid[])') is null;
\i supabase/rollbacks/20261208140000_down.sql
insert into res select '8 running the undo twice is harmless', true;

select name, ok from res order by split_part(name, ' ', 1)::int;
select count(*) filter (where ok) as passed, count(*) filter (where ok is not true) as failed from res;
