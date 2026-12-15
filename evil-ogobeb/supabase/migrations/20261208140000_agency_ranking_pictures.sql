-- The Agency leaderboard shows the picture set for the agency in the panel (owner, 2026-12-08: "if DP is put from the panel in agency ranking, then that DP should be equal to that").
-- Apps cannot read the agencies table (staff and the agency's own manager only), and the four rankings_agencies_* functions keep their columns (old app builds call them), so this is
-- ONE new function that answers only the picture address of the agencies asked for. Needs 20261124100000 (agencies.avatar_url).
-- Additive: nothing existing changes. Rollback: supabase/rollbacks/20261208140000_down.sql.
set local lock_timeout = '5s';

create or replace function public.agency_ranking_pictures(p_ids uuid[])
returns table (agency_id uuid, avatar_url text)
language sql stable security definer set search_path = public
as $$
  select a.id, a.avatar_url
    from public.agencies a
   where a.id = any (p_ids[1:200])
     and a.avatar_url is not null and btrim(a.avatar_url) <> '';
$$;
revoke execute on function public.agency_ranking_pictures(uuid[]) from public, anon;
grant execute on function public.agency_ranking_pictures(uuid[]) to authenticated;
