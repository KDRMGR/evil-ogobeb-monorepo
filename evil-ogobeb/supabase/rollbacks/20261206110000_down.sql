-- Down script for supabase/migrations/20261206110000_insanger_choice_on_again.sql: new lives go to LiveCore again.
begin;
set local lock_timeout = '5s';
update public.app_config
   set feature_flags = coalesce(feature_flags, '{}'::jsonb) || '{"insanger_for_new_lives": false}'::jsonb
 where id;
commit;
