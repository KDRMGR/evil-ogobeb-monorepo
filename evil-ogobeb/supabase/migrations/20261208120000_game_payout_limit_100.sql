-- The largest payout a game may make, as a multiple of the player's recent bets on it, goes from 100,000 (the panel's maximum, effectively no limit) to 100, the original default
-- (owner, 2026-12-08: "if we can lower it please do so"). One setting for all three game companies. Across about 78,000 real wins (13 Oct to 7 Dec) the biggest was 50 times,
-- so none of them would have been refused. It can still be changed on the panel's Games page. Down script: supabase/rollbacks/20261208120000_down.sql.
set local lock_timeout = '5s';
update public.game_config set max_payout_multiple = 100, updated_at = now() where id and max_payout_multiple > 100;
