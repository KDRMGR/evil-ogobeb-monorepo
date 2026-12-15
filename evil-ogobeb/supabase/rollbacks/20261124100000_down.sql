-- !! DO NOT RUN ON PRODUCTION: the column was already there before this migration was recorded (2026-12-09, found in backup 20261208T213342Z), with two
-- !! agency photos in it. Dropping it would delete them. To undo the ranking pictures use 20261208140000_down.sql instead.
-- Undoes 20261124100000_agency_photo: the agencies' own photos are dropped (the panel keeps working, it just shows the initials again).
set local lock_timeout = '5s';
alter table public.agencies drop column if exists avatar_url;
