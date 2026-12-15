-- Down script for supabase/migrations/20261205100000_livekit_server_choice.sql: every live is "LiveCore" again (the functions treat a missing column as LiveCore).
-- Cannot be undone by this script: which server each live that ran on Insanger was on (the column is dropped). Switch Insanger off first (insanger_for_new_lives = false) and let those lives end.
begin;
set local lock_timeout = '5s';
drop trigger if exists live_streams_set_rtc_server on public.live_streams;
drop function if exists public.live_streams_set_rtc_server();
drop function if exists public.livekit_server_for_new();
alter table public.live_streams drop constraint if exists live_streams_rtc_server_check;
alter table public.live_streams drop column if exists rtc_server;
commit;
