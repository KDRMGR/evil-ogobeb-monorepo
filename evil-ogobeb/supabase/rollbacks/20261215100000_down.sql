-- Undoes 20261215100000_host_diamonds_by_period: the two read-only functions go (an app that asks for them shows 0 and "Couldn't load").
set local lock_timeout = '5s';
drop function if exists public.host_diamond_senders(uuid, text);
drop function if exists public.host_diamond_total(uuid, text);
