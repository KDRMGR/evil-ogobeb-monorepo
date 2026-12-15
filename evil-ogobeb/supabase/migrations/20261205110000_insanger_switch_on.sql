-- Starts the Insanger server for real lives (owner, 2026-12-05: "Go production"; Agora's time is running out; the owner, the client and the vendor were told about the token-gateway weakness and
-- agreed to go on with it for now, docs/INSANGER_SERVER.md). Three switches in app_config.feature_flags, all booleans:
--   insanger_allowed        the unlock (20261205100000): Insanger can be chosen and the panel shows its switch;
--   insanger_for_new_lives  the lives people START from now on run on Insanger (the server is written on each live when it is made);
--   rtc_livekit_new_lives   MS cloud (LiveKit) for new lives instead of Agora: this is the move OFF Agora.
-- Lives that are already running stay on the server they started on. Phones read the switches when the app opens or returns to the foreground.
-- Instant fallback (no release): turn insanger_for_new_lives off in Release Settings (new lives start on LiveCore) or rtc_livekit_new_lives off (new lives start on Agora). Down script: supabase/rollbacks/20261205110000_down.sql.
-- The release-controls guard writes the usual 'app_release.changed' audit row.
update public.app_config
   set feature_flags = coalesce(feature_flags, '{}'::jsonb) || '{"insanger_allowed": true, "insanger_for_new_lives": true, "rtc_livekit_new_lives": true}'::jsonb
 where id;
