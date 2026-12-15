-- Down script for supabase/migrations/20261206100000_insanger_choice_off.sql: new lives go to Insanger again (only sensible once its wallet is topped up and the vendor's gateway answers new users).
begin;
set local lock_timeout = '5s';
update public.app_config
   set feature_flags = coalesce(feature_flags, '{}'::jsonb) || '{"insanger_for_new_lives": true}'::jsonb
 where id;
commit;
