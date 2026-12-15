-- Exercises host_diamond_total / host_diamond_senders (20261215100000) on STAGING with the real grants, then rolls back. Run through scripts/staging/verify_host_diamonds.sh.
-- Builds its own host, senders and gifts inside the transaction (relative to the real day / week / month starts); an ordinary signed-in account reads. Safe: ends in ROLLBACK.
begin;
create temp table res (n serial, step text, ok boolean, info text);
grant all on res to public;
grant all on res_n_seq to public;
create temp table ids (k text primary key, val text);
grant all on ids to public;
do $$
declare
  h uuid := gen_random_uuid(); o uuid := gen_random_uuid(); a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); gh uuid := gen_random_uuid(); v uuid := gen_random_uuid();
  gift uuid := (select id from public.gifts order by price_coins limit 1);
begin
  if gift is null then insert into res(step, ok, info) values ('setup: staging has a gift', false, 'run bootstrap'); return; end if;
  insert into auth.users (id, aud, role, email, raw_user_meta_data) values
    (h,  'authenticated', 'authenticated', 'zz-smoke-hdh@staging.sabalive.test', '{"name":"ZZ HD Host","username":"zz_hd_h"}'),
    (o,  'authenticated', 'authenticated', 'zz-smoke-hdo@staging.sabalive.test', '{"name":"ZZ HD Other","username":"zz_hd_o"}'),
    (a,  'authenticated', 'authenticated', 'zz-smoke-hda@staging.sabalive.test', '{"name":"ZZ HD Asha","username":"zz_hd_a"}'),
    (b,  'authenticated', 'authenticated', 'zz-smoke-hdb@staging.sabalive.test', '{"name":"ZZ HD Bela","username":"zz_hd_b"}'),
    (gh, 'authenticated', 'authenticated', 'zz-smoke-hdg@staging.sabalive.test', '{"name":"ZZ HD Ghost","username":"zz_hd_g"}'),
    (v,  'authenticated', 'authenticated', 'zz-smoke-hdv@staging.sabalive.test', '{"name":"ZZ HD Viewer","username":"zz_hd_v"}');
  update public.profiles set is_ghost = true where id = gh;
  insert into public.gift_transactions (sender_id, receiver_id, gift_id, coins, created_at) values
    (a, h, gift, 100, public.ist_period_start('month') + interval '1 minute'),
    (a, h, gift, 50,  public.ist_period_start('month') + interval '2 minutes'),
    (b, h, gift, 300, public.ist_period_start('month') + interval '3 minutes'),
    (b, h, gift, 777, public.ist_period_start('month') - interval '1 minute'),    -- last month: not counted
    (gh, h, gift, 999, public.ist_period_start('month') + interval '4 minutes'),  -- a ghost: left out of the list
    (a, o, gift, 5000, public.ist_period_start('month') + interval '5 minutes');  -- another host
  insert into ids values ('h', h::text), ('o', o::text), ('v', v::text);
end
$$;
set local role authenticated;
do $$
declare
  h uuid := (select val::uuid from ids where k = 'h'); o uuid := (select val::uuid from ids where k = 'o'); v uuid := (select val::uuid from ids where k = 'v'); r text; n bigint;
begin
  if h is null then return; end if;
  perform set_config('request.jwt.claim.sub', v::text, true);
  perform set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', v), true);
  select string_agg(name || ':' || diamonds || '/' || gifts, ',' order by diamonds desc) into r from public.host_diamond_senders(h, 'month');
  insert into res(step, ok, info) values ('1 the month list, biggest first with gift counts (the ghost, last month and the other host are out)', r = 'ZZ HD Bela:300/1,ZZ HD Asha:150/2', r);
  select public.host_diamond_total(h, 'month') into n;
  insert into res(step, ok, info) values ('2 the month total counts the ghost''s gift too (it is what the host received): 450 + 999', n = 1449, n::text);
  select public.host_diamond_total(h, 'year') into n;
  insert into res(step, ok, info) values ('3 an unknown period means month', n = 1449, n::text);
  insert into res(step, ok, info) values ('4 day <= week <= month', public.host_diamond_total(h, 'day') <= public.host_diamond_total(h, 'week') and public.host_diamond_total(h, 'week') <= public.host_diamond_total(h, 'month'), '');
  select public.host_diamond_total(o, 'month') into n;
  insert into res(step, ok, info) values ('5 another host has their own total', n = 5000, n::text);
  select count(*) into n from public.host_diamond_senders(v, 'month');
  insert into res(step, ok, info) values ('6 somebody nobody sent to has an empty list', n = 0, n::text);
end
$$;
reset role;
set local role anon;
do $$
begin
  begin
    perform public.host_diamond_total(gen_random_uuid());
    insert into res(step, ok, info) values ('7 the public (anon) cannot call it', false, 'it was allowed');
  exception when insufficient_privilege then insert into res(step, ok, info) values ('7 the public (anon) cannot call it', true, 'permission denied');
  when others then insert into res(step, ok, info) values ('7 the public (anon) cannot call it', sqlerrm like 'permission denied%', sqlerrm); end;
end
$$;
reset role;
select n, step, ok, info from res order by n;
rollback;
