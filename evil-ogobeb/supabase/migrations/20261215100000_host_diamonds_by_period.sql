-- A host's diamonds and who sent them, for today / this week / this month: what the diamond pill in a live shows (the month) and the leaderboard that opens when it is tapped.
--
-- Everybody in a live sees the host's diamonds for the whole MONTH (not just this live), and tapping it lists who sent them, biggest first, with Daily / Weekly / Monthly tabs. Gift records
-- (gift_transactions) can only be read by their sender, receiver and staff, so viewers need functions that answer exactly this question.
--   host_diamond_total(host, period)    the diamonds the host received in gifts in the period (a gift's coins are credited 1:1 as diamonds)
--   host_diamond_senders(host, period)  who sent them: name, username, picture, diamonds, number of gifts, time of the last one; biggest first, up to 200 people
-- period is 'day', 'week' or 'month' (anything else means month) and starts exactly where the app's Rankings boards start (ist_period_start: India time, the month on the 1st at 00:10),
-- so the pill and the Hosts ranking agree. Ghost accounts are left out of the list (they never send a gift). Nothing here is new to the room: who sent a gift is written in the live's chat.
-- NEW names (nothing the app uses is changed); they read gift_transactions through its receiver index (the busiest host has about 170 gifts a month: a few milliseconds).
-- Rollback: supabase/rollbacks/20261215100000_down.sql.
set local lock_timeout = '5s';

create or replace function public.host_diamond_total(p_host uuid, p_period text default 'month')
returns bigint
language sql stable security definer set search_path = public
as $$
  select coalesce(sum(t.coins), 0)::bigint
    from public.gift_transactions t
   where t.receiver_id = p_host
     and t.created_at >= public.ist_period_start(case when p_period in ('day', 'week', 'month') then p_period else 'month' end);
$$;
revoke execute on function public.host_diamond_total(uuid, text) from public, anon;
grant execute on function public.host_diamond_total(uuid, text) to authenticated;

create or replace function public.host_diamond_senders(p_host uuid, p_period text default 'month')
returns table (
  sender_id uuid,
  name text,
  username text,
  avatar_url text,
  diamonds bigint,
  gifts integer,
  last_at timestamptz
)
language sql stable security definer set search_path = public
as $$
  select s.id, s.name, s.username, s.avatar_url,
         sum(t.coins)::bigint,
         count(*)::integer,
         max(t.created_at)
    from public.gift_transactions t
    join public.profiles s on s.id = t.sender_id
   where t.receiver_id = p_host
     and t.created_at >= public.ist_period_start(case when p_period in ('day', 'week', 'month') then p_period else 'month' end)
     and not coalesce(s.is_ghost, false)
   group by s.id, s.name, s.username, s.avatar_url
   order by sum(t.coins) desc, max(t.created_at) desc
   limit 200;
$$;
revoke execute on function public.host_diamond_senders(uuid, text) from public, anon;
grant execute on function public.host_diamond_senders(uuid, text) to authenticated;
