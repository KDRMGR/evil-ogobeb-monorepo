-- Puts NEW lives back on Insanger (owner's word needed; written 2026-12-06 after the flip to LiveCore of 20261206100000 made things worse).
-- Production data after that flip (07:22-08:35 UTC): 149 lives started on LiveCore by 53 hosts, 135 of them ended within 3 minutes (median 24 s; 108 closed by the host's own app after a median 17 s, the rest swept by the stale-presence job),
-- and 67.5% of viewers left within 10 s. The same hours on Insanger: median life 39 min, 28% quick exits. The token function answered 200 throughout (about 1.3 s): the failure is the phone's connection to the LiveCore media server.
-- The reason for the flip (the Insanger wallet credit limit) had already been lifted on 2026-12-05 (the last "did not give a token" answer in the logs is 15:50 UTC that day).
-- Only `insanger_for_new_lives` changes. Live Monitor cannot open Insanger lives (no hidden viewer there): that stays true. Down script: supabase/rollbacks/20261206110000_down.sql.
update public.app_config
   set feature_flags = coalesce(feature_flags, '{}'::jsonb) || '{"insanger_for_new_lives": true}'::jsonb
 where id;
