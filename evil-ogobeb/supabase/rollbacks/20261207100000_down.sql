-- Down script for supabase/migrations/20261207100000_insanger_room_closures.sql (telling Insanger when a room is over).
-- Applied BY HAND only. Removes the triggers, the retry job, the functions and the queue table; ending a live then behaves exactly as before. Safe to run twice.
-- The queued rows are lost (they only said which rooms were over). The Edge Function insanger-room-end can stay: nothing calls it any more.
-- To only STOP SENDING, do not run this: remove app_config.feature_flags.insanger_room_closures (or set it false).
begin;
set local lock_timeout = '5s';

do $$
begin
  perform cron.unschedule('retry-room-closures');
exception when others then null;
end $$;

drop trigger if exists live_streams_room_closure on public.live_streams;
drop trigger if exists live_streams_room_closure_delete on public.live_streams;
drop trigger if exists pk_battles_room_closure on public.pk_battles;

drop function if exists public.on_live_room_over();
drop function if exists public.on_pk_room_over();
drop function if exists public.retry_room_closures(integer);
drop function if exists public.queue_room_closure(text, text);
drop function if exists public.send_room_closure(bigint);
drop function if exists public.room_closures_on();

drop table if exists public.rtc_room_closures;
commit;
