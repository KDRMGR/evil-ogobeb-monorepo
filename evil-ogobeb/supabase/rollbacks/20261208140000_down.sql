-- Undoes 20261208140000_agency_ranking_pictures: the app's Agency leaderboard shows initials again (it treats a missing function as "no pictures").
set local lock_timeout = '5s';
drop function if exists public.agency_ranking_pictures(uuid[]);
