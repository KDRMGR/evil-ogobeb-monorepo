-- Down script for supabase/migrations/20261206120000_livekit_insanger_only.sql: the server of a new MS cloud live follows the two flags again
-- (Insanger only when insanger_allowed AND insanger_for_new_lives are true, otherwise LiveCore), exactly as 20261205100000 made it.
begin;
set local lock_timeout = '5s';
create or replace function public.livekit_server_for_new()
returns text
language sql stable security definer set search_path = public
as $$
  select case when coalesce(
           (select (c.feature_flags -> 'insanger_allowed') = 'true'::jsonb and (c.feature_flags -> 'insanger_for_new_lives') = 'true'::jsonb
              from public.app_config c where c.id),
           false)
         then 'insanger' else 'livecore' end;
$$;
commit;
