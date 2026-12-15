-- Down script for supabase/migrations/20261205110000_insanger_switch_on.sql: new lives go back to Agora and Insanger is hidden and off again. Lives already running stay where they are.
begin;
set local lock_timeout = '5s';
update public.app_config
   set feature_flags = (coalesce(feature_flags, '{}'::jsonb) || '{"rtc_livekit_new_lives": false, "insanger_for_new_lives": false}'::jsonb) - 'insanger_allowed'
 where id;
commit;
