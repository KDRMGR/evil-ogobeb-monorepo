-- Undo 20261208120000: put the payout limit back to 100,000, unless somebody has set another value since. Safe to run twice.
begin;
set local lock_timeout = '5s';
update public.game_config set max_payout_multiple = 100000, updated_at = now() where id and max_payout_multiple = 100;
commit;
