-- "What is this person doing right now": a status on another user's profile (in a live room, playing a game, or nothing), so you can tell where they are and join them.
--
-- user_presence(user) answers it for ONE person, for any signed-in account:
--   'live'  = the person is hosting a running live, sits on a seat of one, or is watching one (their last heartbeat is under 90 seconds old, the same rule the live
--             clean-up uses), with the live's id, title, mode (video / audio) and host's name, so the app can open it ("Join");
--   'game'  = the person has a game open (they report it while the game screen is up, see touch_game_presence; under 90 seconds old), with the game's name;
--   'offline' = neither. A live wins over a game. Hosting wins over a seat, a seat over watching.
-- Nothing is shown about a GHOST account (it always says 'offline'), and nothing between two people when either has blocked the other.
--
-- touch_game_presence(name) / clear_game_presence(): the app calls the first about every 45 seconds while a game screen is open and the second when it closes; a ghost's
-- call does nothing. The table user_game_presence has row security on and NO policy, so nobody reads or writes it directly: only these functions do.
-- All NEW names, additive (one small table, one row per person at most). Rollback: supabase/rollbacks/20261214130000_down.sql.
set local lock_timeout = '5s';

create table if not exists public.user_game_presence (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  game text not null,
  updated_at timestamptz not null default now()
);
alter table public.user_game_presence enable row level security;

create or replace function public.touch_game_presence(p_game text)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null or coalesce(public.is_ghost(auth.uid()), false) then return; end if;
  if nullif(trim(coalesce(p_game, '')), '') is null then return; end if;
  insert into public.user_game_presence (user_id, game, updated_at)
  values (auth.uid(), left(trim(p_game), 60), now())
  on conflict (user_id) do update set game = excluded.game, updated_at = now();
end;
$$;
revoke execute on function public.touch_game_presence(text) from public, anon;
grant execute on function public.touch_game_presence(text) to authenticated;

create or replace function public.clear_game_presence()
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then return; end if;
  delete from public.user_game_presence where user_id = auth.uid();
end;
$$;
revoke execute on function public.clear_game_presence() from public, anon;
grant execute on function public.clear_game_presence() to authenticated;

create or replace function public.user_presence(p_user uuid)
returns table (state text, stream_id uuid, title text, mode text, host_id uuid, host_name text, game text)
language plpgsql stable security definer set search_path = public
as $$
declare
  v_me uuid := auth.uid();
begin
  if v_me is null or p_user is null then return; end if;

  -- a ghost is never seen, and a blocked pair sees nothing of each other
  if coalesce(public.is_ghost(p_user), false)
     or exists (select 1 from public.blocks b
                 where (b.blocker_id = p_user and b.blocked_id = v_me) or (b.blocker_id = v_me and b.blocked_id = p_user)) then
    return query select 'offline'::text, null::uuid, null::text, null::text, null::uuid, null::text, null::text;
    return;
  end if;

  -- in a live right now: hosting, on a seat, or watching (the most telling first)
  return query
  select 'live'::text, ls.id, ls.title::text, ls.mode::text, ls.host_id, hp.name::text, null::text
    from (
      select s.id as sid, 1 as rank, s.started_at as at
        from public.live_streams s
       where s.host_id = p_user and s.status = 'live' and s.last_heartbeat_at > now() - interval '90 seconds'
      union all
      select st.live_stream_id, 2, st.claimed_at
        from public.live_stream_seats st
       where st.occupant_id = p_user and st.last_heartbeat_at > now() - interval '90 seconds'
      union all
      select v.live_stream_id, 3, v.joined_at
        from public.live_stream_viewers v
       where v.viewer_id = p_user and v.left_at is null and v.last_heartbeat_at > now() - interval '90 seconds'
    ) x
    join public.live_streams ls on ls.id = x.sid and ls.status = 'live'
    join public.profiles hp on hp.id = ls.host_id
   order by x.rank, x.at desc
   limit 1;
  if found then return; end if;

  -- playing a game
  return query
  select 'game'::text, null::uuid, null::text, null::text, null::uuid, null::text, g.game::text
    from public.user_game_presence g
   where g.user_id = p_user and g.updated_at > now() - interval '90 seconds';
  if found then return; end if;

  return query select 'offline'::text, null::uuid, null::text, null::text, null::uuid, null::text, null::text;
end;
$$;
revoke execute on function public.user_presence(uuid) from public, anon;
grant execute on function public.user_presence(uuid) to authenticated;
