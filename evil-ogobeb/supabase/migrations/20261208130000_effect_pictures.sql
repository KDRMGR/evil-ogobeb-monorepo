-- A still picture for every gift and entry effect (owner, 2026-12-08). The panel makes it from the animation when the file is uploaded; the app keeps it on the phone
-- and shows it while the animation loads or if it cannot play. Additive: older apps and the older panel never ask for it. Down script: supabase/rollbacks/20261208130000_down.sql.
set local lock_timeout = '5s';

alter table public.gifts add column if not exists picture_url text;
alter table public.store_items add column if not exists picture_url text;

-- A new animation file must not keep the old file's picture: a save that changes the file and brings no new picture clears it (the panel's "Make missing pictures" then
-- makes one). It is in the database so it holds for every writer, including admin_save_vip_product_v2, which changes a VIP item's file in place.
create or replace function public._clear_old_gift_picture() returns trigger language plpgsql set search_path = public as $$
begin
  if new.icon_url is distinct from old.icon_url and new.picture_url is not distinct from old.picture_url then
    new.picture_url := null;
  end if;
  return new;
end $$;

create or replace function public._clear_old_store_picture() returns trigger language plpgsql set search_path = public as $$
begin
  if new.asset_url is distinct from old.asset_url and new.picture_url is not distinct from old.picture_url then
    new.picture_url := null;
  end if;
  return new;
end $$;

drop trigger if exists gifts_clear_old_picture on public.gifts;
create trigger gifts_clear_old_picture before update of icon_url on public.gifts for each row execute function public._clear_old_gift_picture();
drop trigger if exists store_items_clear_old_picture on public.store_items;
create trigger store_items_clear_old_picture before update of asset_url on public.store_items for each row execute function public._clear_old_store_picture();
