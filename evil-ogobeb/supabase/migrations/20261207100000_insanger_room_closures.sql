-- Tell Insanger when a room is over (owner, 2026-12-07: "lets take care of this", after the vendor's note: "Until you send a signal that the live stream has ended, the token will remain
-- valid ... integrate a mechanism that notifies our backend as soon as the live session terminates").
--
-- This is OUR side of it. The vendor's own call is NOT known yet (their public docs and dashboard describe only the token call), so nothing is sent anywhere until BOTH are done:
-- the call is written in supabase/functions/insanger-room-end/vendor.ts, and app_config.feature_flags.insanger_room_closures is true (missing = off). Until then rows only wait here.
--
--   rtc_room_closures            one row per room that is over (a live's id, or "pk-<battle id>"). Written only by the triggers; read and updated only by the Edge Function.
--   triggers on live_streams     status becomes 'ended' (End button, the stale-live job, a staff kill, a ban, a panel live closing), or a running live's row is deleted. Insanger lives only.
--   trigger on pk_battles        a battle that had an arena ('accepted' / 'countdown' / 'live') becomes 'finished' / 'cancelled', and its arena is on Insanger (the battle's FIRST live).
--   send_room_closure(id)        counts the attempt and posts {id} to the Edge Function insanger-room-end (pg_net: sent after commit, never waited for).
--   retry_room_closures()        pg_cron every 5 minutes: sends what is still unsent (8 tries at most, only within 24 hours: that is how long the vendor's tokens last anyway)
--                                and deletes rows older than 3 days.
--
-- ENDING A LIVE MUST NEVER FAIL BECAUSE OF THIS: both trigger functions swallow every error (a warning in the log), and a send that fails keeps the row for the retry job.
-- Cost: the WHEN clauses keep the triggers silent for every heartbeat, join, like and gift; they fire once, when a room ends.
-- Additive only: one new table, new functions, new triggers, one cron job. Nothing the Play app or the panel reads changes.
-- Rollback: supabase/rollbacks/20261207100000_down.sql
set local lock_timeout = '5s';

create table public.rtc_room_closures (
  id              bigint generated always as identity primary key,
  room            text not null,
  server          text not null default 'insanger',
  reason          text not null check (reason in ('live_ended', 'live_deleted', 'pk_over')),
  created_at      timestamptz not null default now(),
  attempts        integer not null default 0,
  last_attempt_at timestamptz,
  sent_at         timestamptz,
  last_error      text,
  unique (server, room)
);
create index rtc_room_closures_pending_idx on public.rtc_room_closures (created_at) where sent_at is null;
alter table public.rtc_room_closures enable row level security;
revoke all on table public.rtc_room_closures from public, anon, authenticated;
grant select, update on table public.rtc_room_closures to service_role;

create function public.room_closures_on()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select (c.feature_flags -> 'insanger_room_closures') = 'true'::jsonb from public.app_config c where c.id), false)
$$;

create function public.send_room_closure(p_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_secret text;
  v_base text;
begin
  update public.rtc_room_closures set attempts = attempts + 1, last_attempt_at = now() where id = p_id and sent_at is null;
  if not found then return; end if;
  -- the same internal secret and base address as the push bridge (20261009090000): this database talking to its own functions
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'push_internal_secret';
  select decrypted_secret into v_base from vault.decrypted_secrets where name = 'functions_base_url';
  perform net.http_post(
    url := coalesce(nullif(rtrim(trim(v_base), '/'), ''), 'https://sfehzhtqtpuobnrvzvzp.supabase.co') || '/functions/v1/insanger-room-end',
    headers := jsonb_build_object('Content-Type', 'application/json', 'X-Internal-Secret', v_secret),
    body := jsonb_build_object('id', p_id),
    timeout_milliseconds := 10000
  );
end;
$$;

create function public.queue_room_closure(p_room text, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_id bigint;
begin
  insert into public.rtc_room_closures (room, reason) values (p_room, p_reason)
  on conflict (server, room) do nothing
  returning id into v_id;
  if v_id is not null and public.room_closures_on() then
    -- its own block: a send that fails must not take the queued row with it
    begin
      perform public.send_room_closure(v_id);
    exception when others then
      raise warning 'room closure % not sent yet: %', v_id, sqlerrm;
    end;
  end if;
end;
$$;

create function public.on_live_room_over()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  begin
    if tg_op = 'DELETE' then
      perform public.queue_room_closure(old.id::text, 'live_deleted');
    else
      perform public.queue_room_closure(new.id::text, 'live_ended');
    end if;
  exception when others then
    raise warning 'room closure not queued: %', sqlerrm;
  end;
  return null;
end;
$$;

create trigger live_streams_room_closure
  after update of status on public.live_streams
  for each row
  when (new.status = 'ended' and old.status is distinct from new.status and new.rtc_server = 'insanger')
  execute function public.on_live_room_over();

create trigger live_streams_room_closure_delete
  after delete on public.live_streams
  for each row
  when (old.rtc_server = 'insanger' and old.status is distinct from 'ended')
  execute function public.on_live_room_over();

create function public.on_pk_room_over()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  begin
    if exists (select 1 from public.live_streams s where s.id = new.stream_a_id and s.rtc_server = 'insanger') then
      perform public.queue_room_closure('pk-' || new.id::text, 'pk_over');
    end if;
  exception when others then
    raise warning 'pk room closure not queued: %', sqlerrm;
  end;
  return null;
end;
$$;

create trigger pk_battles_room_closure
  after update of status on public.pk_battles
  for each row
  when (new.status in ('finished', 'cancelled') and old.status in ('accepted', 'countdown', 'live'))
  execute function public.on_pk_room_over();

create function public.retry_room_closures(p_limit integer default 50)
returns integer language plpgsql security definer set search_path = public as $$
declare
  r record;
  v_n integer := 0;
begin
  delete from public.rtc_room_closures where created_at < now() - interval '3 days';
  if not public.room_closures_on() then return 0; end if;
  for r in
    select id from public.rtc_room_closures
     where sent_at is null
       and attempts < 8
       and created_at > now() - interval '24 hours'
       and (last_attempt_at is null or last_attempt_at < now() - interval '4 minutes')
     order by created_at
     limit greatest(coalesce(p_limit, 50), 1)
  loop
    perform public.send_room_closure(r.id);
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

-- nobody but the database itself calls any of these
revoke all on function public.room_closures_on() from public, anon, authenticated;
revoke all on function public.send_room_closure(bigint) from public, anon, authenticated;
revoke all on function public.queue_room_closure(text, text) from public, anon, authenticated;
revoke all on function public.on_live_room_over() from public, anon, authenticated;
revoke all on function public.on_pk_room_over() from public, anon, authenticated;
revoke all on function public.retry_room_closures(integer) from public, anon, authenticated;

do $$
begin
  perform cron.unschedule('retry-room-closures');
exception when others then null;
end $$;
select cron.schedule('retry-room-closures', '*/5 * * * *', $cron$ select public.retry_room_closures() $cron$);
