-- Undo 20261208110000: take the repaid coins back (never below zero; each player gets the usual "reclaimed by an admin" notice). The log is KEPT and marked, so applying the
-- migration again can never pay the same claim twice. Safe to run twice.
begin;
set local lock_timeout = '5s';

with due as (
  select profile_id, sum(coin) as total from public.leader_reward_repayments where paid and undone_at is null group by profile_id
)
insert into public.wallet_ledger (profile_id, kind, currency, amount, reference_table, note)
select d.profile_id, 'grant_reversal', 'coins', -least(d.total, w.coins), 'leader_reward_repayments', 'leader reward repayment undone'
  from due d join public.wallets w on w.profile_id = d.profile_id
 where least(d.total, w.coins) > 0
 order by d.profile_id;

update public.leader_reward_repayments set undone_at = now() where paid and undone_at is null;
drop function if exists public._repay_refused_leader_rewards();

commit;
