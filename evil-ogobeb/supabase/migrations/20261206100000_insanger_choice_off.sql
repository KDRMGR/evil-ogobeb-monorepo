-- Sends NEW lives back to LiveCore (owner, 2026-12-06: "1 flip"). Two things went wrong with new lives on Insanger (docs/INSANGER_SERVER.md):
--   - the Insanger wallet reached its credit limit (about -$50): its token gateway answers 403 "balance_limit_reached" for every NEW user, so people saw "The Insanger server did not give a token";
--   - the Live Monitor / ghost watch cannot open an Insanger live (the gateway has no hidden-viewer option, so the token function refuses it).
-- Only `insanger_for_new_lives` goes off. `insanger_allowed` (the unlock) and `rtc_livekit_new_lives` (MS cloud for new lives, the move off Agora) stay on, so the panel still shows the Insanger switch and
-- the choice can be turned back on in Release Settings (or by the down script) after the wallet is topped up. Lives already running on Insanger stay there until they end (the server is written on each live when it is made).
-- Phones read the switches when the app opens or returns to the foreground; the server is chosen by the database when a live is created, so a live started right after this is on LiveCore.
-- Down script: supabase/rollbacks/20261206100000_down.sql. The release-controls guard writes the usual 'app_release.changed' audit row.
update public.app_config
   set feature_flags = coalesce(feature_flags, '{}'::jsonb) || '{"insanger_for_new_lives": false}'::jsonb
 where id;
