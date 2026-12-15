-- Undoes 20261214130000_user_presence: the status functions and the small game-presence table go (profiles just show no status; the app treats a missing function as "offline").
set local lock_timeout = '5s';
drop function if exists public.user_presence(uuid);
drop function if exists public.clear_game_presence();
drop function if exists public.touch_game_presence(text);
drop table if exists public.user_game_presence;
