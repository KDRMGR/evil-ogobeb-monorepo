-- Run with: scripts/db/replay_migrations.sh scripts/db/tests/effect_pictures_test.sql
-- Proves 20261208130000 (a still picture for gifts and entry effects) and its undo. The last line must read failed = 0.
create temp table res (name text, ok boolean);
insert into public.gifts (id, name, emoji, price_coins, icon_url, picture_url) values ('a1000000-0000-0000-0000-0000000000a1', 'T', 'x', 5, 'https://x/a.svga', 'https://x/a.webp');
insert into public.store_items (id, category, name, emoji, price_coins, duration_days, asset_url, picture_url)
  values ('a2000000-0000-0000-0000-0000000000a2', 'entry_effect', 'T', 'x', 5, 7, 'https://x/a.svga', 'https://x/a.webp');
create or replace function pg_temp.gp() returns text language sql as $$ select picture_url from public.gifts where id = 'a1000000-0000-0000-0000-0000000000a1' $$;
create or replace function pg_temp.sp() returns text language sql as $$ select picture_url from public.store_items where id = 'a2000000-0000-0000-0000-0000000000a2' $$;

update public.gifts set name = 'T2', icon_url = 'https://x/a.svga' where id = 'a1000000-0000-0000-0000-0000000000a1';
insert into res select '1 saving the same file keeps the gift picture', pg_temp.gp() = 'https://x/a.webp';
update public.gifts set icon_url = 'https://x/b.svga', picture_url = 'https://x/b.webp' where id = 'a1000000-0000-0000-0000-0000000000a1';
insert into res select '2 a new file with its picture keeps the new picture', pg_temp.gp() = 'https://x/b.webp';
update public.gifts set icon_url = 'https://x/c.svga' where id = 'a1000000-0000-0000-0000-0000000000a1';
insert into res select '3 a new file without a picture drops the old one', pg_temp.gp() is null;
update public.gifts set picture_url = 'https://x/c.webp' where id = 'a1000000-0000-0000-0000-0000000000a1';
insert into res select '4 a picture can be added on its own', pg_temp.gp() = 'https://x/c.webp';
update public.gifts set icon_url = 'https://x/d.svga', picture_url = 'https://x/c.webp' where id = 'a1000000-0000-0000-0000-0000000000a1';
insert into res select '5 a form that sends the old picture with a new file does not keep it', pg_temp.gp() is null;

update public.store_items set price_coins = 6 where id = 'a2000000-0000-0000-0000-0000000000a2';
insert into res select '6 an entry effect keeps its picture when the file is not touched', pg_temp.sp() = 'https://x/a.webp';
update public.store_items set asset_url = 'https://x/b.svga' where id = 'a2000000-0000-0000-0000-0000000000a2';
insert into res select '7 and drops it when the file changes (the VIP save does this in place)', pg_temp.sp() is null;

\i supabase/rollbacks/20261208130000_down.sql
insert into res select '8 the undo removes both columns', not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name in ('gifts', 'store_items') and column_name = 'picture_url');
update public.gifts set icon_url = 'https://x/e.svga' where id = 'a1000000-0000-0000-0000-0000000000a1';
insert into res select '9 and files can still be changed afterwards', (select icon_url = 'https://x/e.svga' from public.gifts where id = 'a1000000-0000-0000-0000-0000000000a1');
\i supabase/rollbacks/20261208130000_down.sql
insert into res select '10 running the undo twice is harmless', true;

select name, ok from res order by split_part(name, ' ', 1)::int;
select count(*) filter (where ok) as passed, count(*) filter (where ok is not true) as failed from res;
