-- Undo 20261208130000: take the still-picture column and its two triggers away. The picture FILES stay in storage; apps fall back to the pictures they carry.
-- Safe to run twice.
begin;
set local lock_timeout = '5s';
drop trigger if exists gifts_clear_old_picture on public.gifts;
drop trigger if exists store_items_clear_old_picture on public.store_items;
drop function if exists public._clear_old_gift_picture();
drop function if exists public._clear_old_store_picture();
alter table public.gifts drop column if exists picture_url;
alter table public.store_items drop column if exists picture_url;
commit;
