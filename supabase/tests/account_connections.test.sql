begin;
create extension if not exists pgtap with schema extensions;
\ir household_helpers.sql
select plan(209);

create function tests.fixture(id integer) returns uuid language sql immutable as $$
  select ('76000000-0000-0000-0000-' || lpad(id::text, 12, '0'))::uuid
$$;
create function tests.ago(days numeric) returns timestamptz language sql stable as $$
  select now() - days * interval '1 day'
$$;
-- Any role in a test may note an ID that a later step needs.
create table tests.noted (name text primary key, value text);
grant select, insert, update on tests.noted to authenticated, service_role;
grant usage on schema tests to service_role;
create function tests.note(name text, value text) returns void language sql as $$
  insert into tests.noted values ($1, $2) on conflict on constraint noted_pkey do update set value = excluded.value
$$;
create function tests.noted(name text) returns text language sql stable as $$
  select noted.value from tests.noted where noted.name = $1
$$;
-- Read past row level security, to check what was really stored.
create function tests.rows(query text) returns bigint language plpgsql security definer as $$
declare counted bigint;
begin execute 'select count(*) from (' || query || ') as asked' into counted; return counted; end;
$$;

create function tests.link(kind text, source text, north text) returns jsonb language sql stable as $$
  select jsonb_build_object('source_kind', kind, 'source_id', tests.noted(source), 'north_id', north)
$$;
create function tests.finish(links jsonb, accepted jsonb default '[]', membership integer default 21, looked_back timestamptz default tests.ago(0.5)) returns void language sql as $$
  select public.finish_setup(tests.noted('setup')::uuid, tests.fixture(membership), looked_back, links, accepted,
    jsonb_build_array(jsonb_build_object('source_kind', 'pot', 'source_id', tests.noted('p-bills'), 'pence', 1500)),
    jsonb_build_array(jsonb_build_object('source_id', tests.noted('p-bills'), 'pence', 250)))
$$;
create function tests.five_links() returns jsonb language sql stable as $$
  select jsonb_build_array(tests.link('account', 'p-ada', 'ada-current'), tests.link('pot', 'p-holiday', 'holiday'),
    tests.link('account', 'p-joint', 'joint'), tests.link('pot', 'p-bills', 'bills'), tests.link('pot', 'p-food', 'food'))
$$;
-- 1 Ada, 2 Ben, 3 an outsider, 4 a revoked member.
insert into auth.users (id) select tests.fixture(i) from generate_series(1, 4) i;
insert into public.household_spaces (id, timezone) values (tests.fixture(11), 'Europe/London'), (tests.fixture(12), 'UTC');
insert into public.household_budgets (household_id, document, revision) values
  (tests.fixture(11), '{"version":4,"budget":{
    "accounts":[{"id":"ada-current"},{"id":"joint"},{"id":"no-main"}],
    "pots":[{"id":"ada-main","accountId":"ada-current","main":true},{"id":"joint-main","accountId":"joint","main":true},
      {"id":"holiday","accountId":"ada-current"},{"id":"lunches","accountId":"ada-current"},{"id":"bills","accountId":"joint"},{"id":"food","accountId":"joint"}]}}', 7),
  (tests.fixture(12), '{"version":4}', 8);
insert into private.household_persistence_activation (household_id, activated_at) values (tests.fixture(11), now());
insert into public.household_memberships (id, household_id, user_id, role, adult_id, revoked_at) values
  (tests.fixture(21), tests.fixture(11), tests.fixture(1), 'owner', 'ada', null),
  (tests.fixture(22), tests.fixture(11), tests.fixture(2), 'member', 'ben', null),
  (tests.fixture(23), tests.fixture(12), tests.fixture(3), 'owner', 'cal', null),
  (tests.fixture(24), tests.fixture(11), tests.fixture(4), 'member', 'dee', now());

-- The tables.
select is((select count(*) from pg_class where relrowsecurity and oid in (
    'public.account_connections'::regclass, 'public.account_updates'::regclass, 'private.account_connection_secrets'::regclass,
    'private.source_accounts'::regclass, 'private.source_account_connections'::regclass, 'private.source_pots'::regclass,
    'private.source_pot_connections'::regclass, 'private.balance_readings'::regclass, 'private.bank_moves'::regclass,
    'private.bank_transactions'::regclass, 'private.account_setups'::regclass, 'private.accepted_moves'::regclass,
    'private.connection_refresh_locks'::regclass, 'private.household_sync_stops'::regclass)), 14::bigint,
  'every table has row level security enabled');
select is((select count(*) from information_schema.columns where table_schema = 'private' and table_name = 'bank_transactions'
    and column_name not in ('source_account_id', 'provider_id', 'list_provider_id', 'at', 'pence', 'currency', 'settled_at', 'declined',
      'description', 'merchant_name', 'provider_kind', 'by_provider_user_id', 'source_pot_id')), 0::bigint,
  'a transaction keeps only the fields North uses');

create temporary table private_tables (name text);
insert into private_tables values ('account_connection_secrets'), ('source_accounts'), ('source_account_connections'), ('source_pots'),
  ('source_pot_connections'), ('balance_readings'), ('bank_moves'), ('bank_transactions'), ('account_setups'), ('accepted_moves'),
  ('connection_refresh_locks'), ('household_sync_stops');
grant select on private_tables to anon, authenticated, service_role;
select tests.anonymous();
select throws_ok(format('select * from private.%I', name), '42501', null, 'anonymous callers cannot read ' || name) from private_tables;
select throws_ok('select * from public.account_connections', '42501', null, 'anonymous callers cannot read connections');
select throws_ok('select * from public.account_updates', '42501', null, 'anonymous callers cannot read updates');
reset role;
select tests.authenticate(tests.fixture(1));
select throws_ok(format('select * from private.%I', name), '42501', null, 'Ada cannot read ' || name) from private_tables;
reset role;
set local role service_role;
select throws_ok(format('select * from private.%I', name), '42501', null, 'the functions cannot read the table ' || name) from private_tables;
reset role;

-- Every public function, and every one only the server may call.
create temporary table browser_functions (call text);
insert into browser_functions values
  ('select public.read_account_rows(tests.fixture(11), tests.fixture(21))'),
  ('select public.read_setup(tests.fixture(31), tests.fixture(21), now())'),
  ('select public.save_setup_draft(tests.fixture(32), tests.fixture(21), ''{}'')'),
  ('select public.finish_setup(tests.fixture(32), tests.fixture(21), now(), ''[]'', ''[]'', ''[]'', ''[]'')'),
  ('select public.undo_setup(tests.fixture(32), tests.fixture(21))'),
  ('select public.end_links(tests.fixture(11), tests.fixture(21), ''[]'')');
grant select on browser_functions to anon, authenticated, service_role;
select tests.anonymous();
select throws_ok(call, '42501', null, 'anonymous: ' || call) from browser_functions;
reset role;
select tests.authenticate(tests.fixture(3));
select throws_ok(call, '42501', 'Account connection unavailable', 'an outsider: ' || call) from browser_functions;
reset role;
select tests.authenticate(tests.fixture(4));
select throws_ok(replace(call, '(21)', '(24)'), '42501', 'Account connection unavailable', 'a revoked member: ' || call) from browser_functions;
reset role;
select is((select string_agg(proname::text, ' ' order by proname) from pg_proc where pronamespace = 'private'::regnamespace
      and (has_function_privilege('authenticated', oid, 'execute') or has_function_privilege('anon', oid, 'execute'))),
  'is_household_member is_household_owner legacy_budget_open', 'no browser role can call a function meant for the server');

-- Connecting.
set local role service_role;
select is(private.begin_connection(tests.fixture(3), tests.fixture(11), tests.fixture(21), 'made-up', 'hash-x', now() + interval '15 minutes'),
  '{"refused":"unavailable"}'::jsonb, 'an outsider cannot connect through Ada''s membership');
select is(private.begin_connection(tests.fixture(4), tests.fixture(11), tests.fixture(24), 'made-up', 'hash-x', now() + interval '15 minutes'),
  '{"refused":"unavailable"}'::jsonb, 'a revoked member cannot connect');
select is(private.begin_connection(tests.fixture(3), tests.fixture(12), tests.fixture(23), 'made-up', 'hash-x', now() + interval '15 minutes'),
  '{"refused":"unavailable"}'::jsonb, 'a household whose shared budget is not live cannot connect');
select is(tests.rows('select 1 from public.account_connections'), 0::bigint, 'a refused connect creates nothing');
select tests.note('ada', private.begin_connection(tests.fixture(1), tests.fixture(11), tests.fixture(21), 'made-up', 'hash-0', now() + interval '15 minutes') ->> 'connection_id');
select is(private.begin_connection(tests.fixture(1), tests.fixture(11), tests.fixture(21), 'made-up', 'hash-1', now() + interval '15 minutes') ->> 'connection_id',
  tests.noted('ada'), 'starting again before signing in uses the same connection');
select is(private.hold_connection_code('hash-0', 'code', 'ticket-0', now() + interval '1 minute'), false, 'the first sign-in no longer works');
select is(private.hold_connection_code('hash-unknown', 'code', 'ticket-0', now() + interval '1 minute'), false, 'an unknown sign-in is refused');
select private.hold_connection_code('hash-1', 'code', 'ticket-1', now() + interval '1 minute');
select is(private.claim_connection_code(tests.fixture(1), tests.fixture(21), 'ticket-1') ->> 'connection_id', tests.noted('ada'), 'the current sign-in finds its connection');
select is(private.hold_connection_code('hash-1', 'code', 'ticket-1', now() + interval '1 minute'), false, 'a sign-in works once');
select private.begin_connection(tests.fixture(1), tests.fixture(11), tests.fixture(21), 'made-up', 'hash-late', now() - interval '1 second');
select is(private.hold_connection_code('hash-late', 'code', 'ticket-1', now() + interval '1 minute'), false, 'an expired sign-in is refused');
select is(private.save_connection_tokens(tests.noted('ada')::uuid, 'person-ada', 'token-a1', 'token-r1', now() + interval '30 hours'), true, 'the tokens are stored');
select is(private.read_connection(tests.noted('ada')::uuid) #>> '{tokens,access}', 'token-a1', 'the server can read the access back');
select is(private.read_connection(tests.noted('ada')::uuid) ->> 'state', 'awaiting-approval', 'the connection waits for approval');
select is(private.save_connection_tokens(tests.noted('ada')::uuid, 'person-ben', 'token-b', 'token-b', now()), false, 'another person''s sign-in is refused');
select private.set_connection_state(tests.noted('ada')::uuid, 'needs-approval', null, 'active');
select is(private.read_connection(tests.noted('ada')::uuid) ->> 'state', 'awaiting-approval', 'a refresh that began before a new sign-in cannot undo it');
select tests.note('ben-early', private.begin_connection(tests.fixture(2), tests.fixture(11), tests.fixture(22), 'made-up', 'hash-early', now() + interval '15 minutes') ->> 'connection_id');
select is(private.save_connection_tokens(tests.noted('ben-early')::uuid, 'person-ada', 'token-x', 'token-x', now()), false, 'a person whose bank is connected cannot be attached to the other adult');
select is(private.read_connection(tests.noted('ben-early')::uuid) -> 'tokens', 'null'::jsonb, 'and nothing of theirs is kept');
reset role;
delete from private.account_connection_secrets where connection_id = tests.noted('ben-early')::uuid;
delete from public.account_connections where id = tests.noted('ben-early')::uuid;
set local role service_role;
select is(private.renew_connection_tokens(tests.noted('ada')::uuid, 1, 'token-a2', 'token-r2', now() + interval '30 hours'), true, 'a renewal replaces the pair');
select is(private.renew_connection_tokens(tests.noted('ada')::uuid, 1, 'token-a3', 'token-r3', now() + interval '30 hours'), false, 'a renewal of a pair already replaced is not stored');
select is(private.read_connection(tests.noted('ada')::uuid) #>> '{tokens,refresh}', 'token-r2', 'the newer pair stands');
reset role;
select is((select count(*) from vault.secrets where secret like '%token-%'), 0::bigint, 'the tokens are encrypted at rest');
select is(tests.rows($$select 1 from private.account_connection_secrets as held where held::text like '%token-%'$$), 0::bigint, 'the secrets table holds no token');

-- The lock.
set local role service_role;
select is(private.take_refresh_lock(tests.noted('ada')::uuid, tests.fixture(51), 120), true, 'a free lock is taken');
select is(private.take_refresh_lock(tests.noted('ada')::uuid, tests.fixture(52), 120), false, 'a held lock is not');
select is(private.renew_refresh_lock(tests.noted('ada')::uuid, tests.fixture(52), 120), false, 'the wrong holder cannot renew');
select is(private.release_refresh_lock(tests.noted('ada')::uuid, tests.fixture(52)), false, 'the wrong holder cannot release');
select is(private.take_refresh_lock(tests.noted('ada')::uuid, tests.fixture(52), 120), false, 'the lock is still held after that');
select is(private.renew_refresh_lock(tests.noted('ada')::uuid, tests.fixture(51), 120), true, 'the holder can renew');
select is(private.release_refresh_lock(tests.noted('ada')::uuid, tests.fixture(51)), true, 'releasing says another refresh was wanted');
select is(private.take_refresh_lock(tests.noted('ada')::uuid, tests.fixture(51), 120), true, 'a released lock can be taken');
select is(private.release_refresh_lock(tests.noted('ada')::uuid, tests.fixture(51)), false, 'taking the lock answers the earlier wish');
select private.take_refresh_lock(tests.noted('ada')::uuid, tests.fixture(51), 120);
reset role;
update private.connection_refresh_locks set locked_until = now() - interval '1 second';
set local role service_role;
select is(private.renew_refresh_lock(tests.noted('ada')::uuid, tests.fixture(51), 120), false, 'a holder whose time ran out cannot renew');
select is(private.take_refresh_lock(tests.noted('ada')::uuid, tests.fixture(53), 120), true, 'a lock is free again once its time has passed');

-- Accounts and pots. Holder 53 has the lock.
create temporary table found (accounts jsonb);
grant select on found to service_role;
reset role;
insert into found values ('[
  {"provider_id":"p-ada","kind":"current","currency":"GBP","joint":false,"closed":false,"owner_ids":["person-ada"],"pots":[
    {"provider_id":"p-holiday","name":"Holiday secret","closed":false,"spent_from_directly":false},
    {"provider_id":"p-lunch","name":"Lunch secret","closed":false,"spent_from_directly":true}]},
  {"provider_id":"p-joint","kind":"current","currency":"GBP","joint":true,"closed":false,"owner_ids":["person-ada","person-ben"],"pots":[
    {"provider_id":"p-bills","name":"Bills","closed":false,"spent_from_directly":false},
    {"provider_id":"p-food","name":"Food","closed":false,"spent_from_directly":false}]}]');
set local role service_role;
select throws_ok($$select private.save_source_accounts(tests.noted('ada')::uuid, tests.fixture(51), (select accounts from found))$$,
  '55000', null, 'accounts are not saved without the lock');
select is(jsonb_array_length(private.save_source_accounts(tests.noted('ada')::uuid, tests.fixture(53), (select accounts from found)) -> 'accounts'), 2, 'both accounts are saved');
select private.save_source_accounts(tests.noted('ada')::uuid, tests.fixture(53), (select accounts from found));
reset role;
select is(tests.rows('select 1 from private.source_accounts') || ' ' || tests.rows('select 1 from private.source_pots'), '2 4', 'saving them again adds nothing');
select tests.note(provider_account_id, source_account_id::text) from private.source_account_connections;
select tests.note(provider_pot_id, source_pot_id::text) from private.source_pot_connections;
select is((select owner_membership_id from private.source_accounts where not joint), tests.fixture(21), 'the personal account is Ada''s');
select is((select owner_membership_id from private.source_accounts where joint), null, 'the joint account is nobody''s alone');

-- Rows for one account.
create function tests.joint_rows(balance integer, confirmed timestamptz, food integer) returns jsonb language sql stable as $$
  select jsonb_build_object(
    'transactions', jsonb_build_array(
      jsonb_build_object('provider_id', 't1', 'list_provider_id', 'p-joint', 'at', tests.ago(10), 'pence', -food, 'currency', 'GBP', 'declined', false, 'description', 'Food', 'provider_kind', 'pot', 'pot_provider_id', 'p-food', 'by_provider_user_id', 'person-ada'),
      jsonb_build_object('provider_id', 't2', 'list_provider_id', 'p-joint', 'at', tests.ago(9), 'pence', 6000, 'currency', 'GBP', 'declined', false, 'description', 'From Ben', 'provider_kind', 'payment', 'by_provider_user_id', 'person-ben'),
      jsonb_build_object('provider_id', 't3', 'list_provider_id', 'p-joint', 'at', tests.ago(9) + interval '4 minutes', 'pence', -6000, 'currency', 'GBP', 'declined', false, 'description', 'Bills', 'provider_kind', 'pot', 'pot_provider_id', 'p-bills')),
    'moves', jsonb_build_array(
      jsonb_build_object('provider_id', 't1', 'pot_provider_id', 'p-food', 'pence', food, 'at', tests.ago(10), 'label', 'person', 'from_other_account', false, 'by_provider_user_id', 'person-ada'),
      jsonb_build_object('provider_id', 't3', 'pot_provider_id', 'p-bills', 'pence', 6000, 'at', tests.ago(9) + interval '4 minutes', 'label', 'person', 'from_other_account', false)),
    'readings', jsonb_build_array(
      jsonb_build_object('kind', 'account', 'provider_id', 'p-joint', 'pence', balance, 'currency', 'GBP', 'true_at', confirmed),
      jsonb_build_object('kind', 'pot', 'provider_id', 'p-bills', 'pence', 6000, 'currency', 'GBP', 'true_at', confirmed),
      jsonb_build_object('kind', 'pot', 'provider_id', 'p-food', 'pence', 4500, 'currency', 'GBP', 'true_at', confirmed)),
    'pot_lists', '[]'::jsonb)
$$;
grant execute on all functions in schema tests to service_role, authenticated;
set local role service_role;
select throws_ok($$select private.save_account_rows(tests.noted('ada')::uuid, tests.fixture(51), tests.noted('p-joint')::uuid, tests.joint_rows(100, tests.ago(3), 4000))$$,
  '55000', null, 'rows are not saved without the lock');
select lives_ok($$select private.save_account_rows(tests.noted('ada')::uuid, tests.fixture(53), tests.noted('p-joint')::uuid, tests.joint_rows(100, tests.ago(3), 4000))$$, 'rows are saved by the holder');
select private.save_account_rows(tests.noted('ada')::uuid, tests.fixture(53), tests.noted('p-joint')::uuid, tests.joint_rows(100, tests.ago(2), 4000));
reset role;
select results_eq($$select true_at, confirmed_at from private.balance_readings where source_kind = 'account'$$,
  $$values (tests.ago(3), tests.ago(2))$$, 'the same balance again leaves one reading, confirmed later');
select is(tests.rows('select 1 from private.bank_moves') || ' ' || tests.rows('select 1 from private.bank_transactions'), '2 3', 'the same moves again add nothing');
set local role service_role;
select private.save_account_rows(tests.noted('ada')::uuid, tests.fixture(53), tests.noted('p-joint')::uuid, tests.joint_rows(250, tests.ago(1), 4100));
reset role;
select is((select pence from private.bank_moves where provider_id = 't1'), 4100::bigint, 'a move written again keeps the later values');
select is((select count(*) from private.balance_readings where source_kind = 'account'), 2::bigint, 'a new balance is a new reading');
select is((select after_payment_in from private.bank_moves where provider_id = 't3'), 't2', 'a deposit just after a payment of the same amount names that payment');
select is((select after_payment_in from private.bank_moves where provider_id = 't1'), null, 'another deposit names none');

-- Completeness.
set local role service_role;
select is((select jsonb_agg(pot -> 'difference_pence') from jsonb_array_elements(private.pot_differences(tests.noted('ada')::uuid, tests.noted('p-joint')::uuid)) as pot),
  '[0, 0]'::jsonb, 'the first check sets where each pot started');
select private.save_account_rows(tests.noted('ada')::uuid, tests.fixture(53), tests.noted('p-joint')::uuid,
  jsonb_set(tests.joint_rows(250, now(), 4100), '{readings,1,pence}', '6200'));
select is((select sum((pot ->> 'difference_pence')::int) from jsonb_array_elements(private.pot_differences(tests.noted('ada')::uuid, tests.noted('p-joint')::uuid)) as pot),
  200::bigint, 'later the reading must equal the start and every move');
select private.record_unexplained(tests.noted('ada')::uuid, tests.fixture(53), tests.noted('p-bills')::uuid, 200);
select is((select sum((pot ->> 'recorded_pence')::int) from jsonb_array_elements(private.pot_differences(tests.noted('ada')::uuid, tests.noted('p-joint')::uuid)) as pot),
  200::bigint, 'what can''t be explained is recorded');
select private.save_account_rows(tests.noted('ada')::uuid, tests.fixture(53), tests.noted('p-ada')::uuid, jsonb_build_object(
  'transactions', jsonb_build_array(jsonb_build_object('provider_id', 't9', 'list_provider_id', 'p-ada', 'at', tests.ago(5), 'pence', -7000, 'currency', 'GBP', 'declined', false, 'description', 'Private shop', 'provider_kind', 'pot', 'pot_provider_id', 'p-holiday')),
  'moves', jsonb_build_array(jsonb_build_object('provider_id', 't9', 'pot_provider_id', 'p-holiday', 'pence', 7000, 'at', tests.ago(5), 'label', 'person', 'from_other_account', false),
    jsonb_build_object('provider_id', 't8', 'pot_provider_id', 'p-gone', 'pence', -50, 'at', tests.ago(6), 'label', 'person', 'from_other_account', false)),
  'readings', jsonb_build_array(
    jsonb_build_object('kind', 'account', 'provider_id', 'p-ada', 'pence', 31415, 'currency', 'GBP', 'true_at', now()),
    jsonb_build_object('kind', 'pot', 'provider_id', 'p-holiday', 'pence', 27182, 'currency', 'GBP', 'true_at', now()),
    jsonb_build_object('kind', 'pot', 'provider_id', 'p-lunch', 'pence', 16180, 'currency', 'GBP', 'true_at', now())),
  'pot_lists', '[{"pot_provider_id":"p-lunch","list_id":"p-lunch-list"}]'::jsonb));
select is(jsonb_array_length(private.pot_differences(tests.noted('ada')::uuid, tests.noted('p-ada')::uuid)), 1, 'a pot spent from directly isn''t checked');
reset role;
select is((select closed from private.source_pots join private.source_pot_connections on source_pot_id = id where provider_pot_id = 'p-gone'), true,
  'a move on a pot the bank no longer lists is kept, on a closed pot');

-- What each adult reads.
select tests.authenticate(tests.fixture(2));
select throws_ok($$select public.read_account_rows(tests.fixture(11), tests.fixture(21))$$, '42501', 'Account connection unavailable', 'Ben cannot read through Ada''s membership');
select is(jsonb_array_length(public.read_account_rows(tests.fixture(11), tests.fixture(22)) -> 'accounts'), 1, 'Ben gets the joint account');
select is(jsonb_array_length(public.read_account_rows(tests.fixture(11), tests.fixture(22)) -> 'pots'), 2, 'and its two pots');
select unalike(public.read_account_rows(tests.fixture(11), tests.fixture(22))::text, '%secret%', 'Ben sees no name of Ada''s pots');
select ok(public.read_account_rows(tests.fixture(11), tests.fixture(22))::text !~ '31415|27182|16180|t9', 'nor a balance or a move of hers');
select ok(public.read_account_rows(tests.fixture(11), tests.fixture(22))::text !~ 'person-|token|p-joint|p-bills', 'and no ID of a person, account or pot at the bank');
select throws_ok(format('select public.read_setup(%L, tests.fixture(22), now())', tests.noted('ada')), '42501', 'Account connection unavailable', 'Ben cannot read Ada''s setup');
select is((select count(*) from public.account_connections), 1::bigint, 'Ben sees that there is a connection');
select throws_ok('update public.account_connections set state = ''ended''', '42501', null, 'but cannot change one');
select throws_ok('insert into public.account_updates (connection_id) values (tests.fixture(99))', '42501', null, 'nor write an update');
reset role;
select tests.authenticate(tests.fixture(1));
select is(jsonb_array_length(public.read_account_rows(tests.fixture(11), tests.fixture(21)) -> 'accounts'), 2, 'Ada gets both accounts');
select ok(public.read_account_rows(tests.fixture(11), tests.fixture(21))::text ~ 'Holiday secret', 'and her pots by name');
select is(public.read_account_rows(tests.fixture(11), tests.fixture(21)) -> 'moves', '[]'::jsonb, 'nothing counts before it is linked');
select throws_ok(format('select public.read_setup(%L, tests.fixture(21), now())', tests.noted('ada')), '22023', null, 'setup waits until the connection is active');
reset role;
select tests.authenticate(tests.fixture(3));
select is((select count(*) from public.account_connections), 0::bigint, 'an outsider sees no connection');
select is((select count(*) from public.account_updates), 0::bigint, 'nor an update');
reset role;

-- A good update makes it active.
set local role service_role;
select private.set_connection_state(tests.noted('ada')::uuid, 'catching-up');
select tests.note('update', private.start_account_update(tests.noted('ada')::uuid, tests.fixture(53))::text);
select private.finish_account_update(tests.noted('update')::uuid, 'good', tests.ago(89), false);
reset role;
select is((select state from public.account_connections), 'active', 'the first good update makes the connection active');
update public.account_updates set started_at = tests.ago(0.5);
update public.account_connections set last_good_update_at = tests.ago(0.5);

-- Setup.
select tests.authenticate(tests.fixture(1));
select tests.note('read', public.read_setup(tests.noted('ada')::uuid, tests.fixture(21), tests.ago(400))::text);
select is(jsonb_array_length(tests.noted('read')::jsonb -> 'moves'), 4, 'setup reads every source''s moves');
select is((tests.noted('read')::jsonb #>> '{setup,looked_back_at}')::timestamptz, tests.ago(0.5), 'and says which update they came from');
select tests.note('setup', tests.noted('read')::jsonb #>> '{setup,id}');
select is(public.read_setup(tests.noted('ada')::uuid, tests.fixture(21), now()) #>> '{setup,id}', tests.noted('setup'), 'reading again carries on with the same setup');
select lives_ok(format('select public.save_setup_draft(%L, tests.fixture(21), ''{"step":2}'')', tests.noted('setup')), 'the draft is saved');
select is(public.read_setup(tests.noted('ada')::uuid, tests.fixture(21), now()) #> '{setup,draft}', '{"step":2}'::jsonb, 'and read back');

select throws_ok($$select tests.finish(jsonb_set(tests.five_links(), '{4,north_id}', '"no-such-pot"'))$$, '22023', null, 'a pot the budget doesn''t hold is refused');
select is(tests.rows('select 1 from private.source_pots where north_pot_id is not null'), 0::bigint, 'one bad link among five makes none of them');
select throws_ok($$select tests.finish(jsonb_set(tests.five_links(), '{4,north_id}', '"bills"'))$$, '22023', null, 'two sources for one pot are refused');
select throws_ok($$select tests.finish(jsonb_set(tests.five_links(), '{4,north_id}', '"joint-main"'))$$, '22023', null, 'a pot can''t stand for a main balance');
select throws_ok($$select tests.finish(jsonb_build_array(tests.link('account', 'p-joint', 'no-main')))$$, '22023', null, 'an account with no main balance in North can''t be linked');
select throws_ok($$select tests.finish(tests.five_links(), membership => 24)$$, '42501', null, 'a stale membership is refused');
select throws_ok($$select tests.finish(tests.five_links(), looked_back => tests.ago(1))$$, '22023', null, 'a look-back that has moved on is refused, so no move falls between');
select throws_ok($$select tests.finish(tests.five_links(), '[{"source_account_id":"76000000-0000-0000-0000-000000000099","provider_id":"t1"}]')$$, '22023', null, 'a move that isn''t in the setup can''t be accepted');
select throws_ok($$select tests.finish('{}')$$, '22023', null, 'links that aren''t a list are refused');
reset role;
select tests.authenticate(tests.fixture(2));
select throws_ok($$select tests.finish(tests.five_links(), membership => 22)$$, '42501', null, 'Ben cannot finish Ada''s setup');
reset role;
select tests.authenticate(tests.fixture(1));
select lives_ok($$select tests.finish(tests.five_links(), jsonb_build_array(jsonb_build_object('source_account_id', tests.noted('p-joint'), 'provider_id', 't1', 'answer', jsonb_build_object('kind', 'planned'))))$$, 'five good links are made');
select tests.note('after', public.read_account_rows(tests.fixture(11), tests.fixture(21))::text);
select lives_ok($$select tests.finish(tests.five_links())$$, 'finishing twice is quiet');
select is(public.read_account_rows(tests.fixture(11), tests.fixture(21))::text, tests.noted('after'), 'and changes nothing');
select is((select count(*) from jsonb_array_elements(tests.noted('after')::jsonb -> 'pots') as pot where pot ->> 'north_pot_id' is not null and (pot ->> 'counts_from')::timestamptz = tests.ago(0.5)), 3::bigint,
  'each link counts from the start of the update setup read');
select is(tests.noted('after')::jsonb #>> '{moves,0,provider_id}', 't1', 'an earlier move counts once it was accepted');
select is(jsonb_array_length(tests.noted('after')::jsonb -> 'moves'), 1, 'and no other earlier move does');
select is(tests.noted('after')::jsonb #>> '{moves,0,sent_by}', 'ada', 'the person who moved it is named by their ID in the budget');
select is((select pot ->> 'moved_before_pence' || ' ' || (pot ->> 'held_at_start_pence') || ' ' || (pot ->> 'unexplained_pence') from jsonb_array_elements(tests.noted('after')::jsonb -> 'pots') as pot where pot ->> 'north_pot_id' = 'bills'),
  '1500 250 200', 'a pot carries what setup agreed and what isn''t explained');
reset role;

-- New moves count by themselves. Ben sees a linked pot's balance and moves, never its name.
set local role service_role;
select private.save_account_rows(tests.noted('ada')::uuid, tests.fixture(53), tests.noted('p-ada')::uuid, jsonb_build_object('transactions', '[]'::jsonb, 'readings', '[]'::jsonb, 'pot_lists', '[]'::jsonb,
  'moves', jsonb_build_array(jsonb_build_object('provider_id', 't10', 'pot_provider_id', 'p-holiday', 'pence', 10, 'at', tests.ago(0.25), 'label', 'person', 'from_other_account', false),
    jsonb_build_object('provider_id', 't11', 'pot_provider_id', 'p-lunch', 'pence', 11, 'at', tests.ago(0.25), 'label', 'person', 'from_other_account', false))));
select private.save_account_rows(tests.noted('ada')::uuid, tests.fixture(53), tests.noted('p-joint')::uuid, jsonb_build_object('transactions', '[]'::jsonb, 'readings', '[]'::jsonb, 'pot_lists', '[]'::jsonb,
  'moves', jsonb_build_array(jsonb_build_object('provider_id', 't12', 'pot_provider_id', 'p-food', 'pence', 12, 'at', tests.ago(0.25), 'label', 'person', 'from_other_account', true, 'by_provider_user_id', 'person-ben'))));
reset role;
select tests.authenticate(tests.fixture(2));
select tests.note('ben', public.read_account_rows(tests.fixture(11), tests.fixture(22))::text);
select ok(tests.noted('ben') ~ '27182' and tests.noted('ben') ~ '"t10"', 'once linked, Ben gets the balance and moves of Ada''s pot');
select ok(tests.noted('ben') !~ 'secret|16180|t11', 'but no name, and nothing of the one she left out');
select is((select move ->> 'sent_by' from jsonb_array_elements(tests.noted('ben')::jsonb -> 'moves') as move where move ->> 'provider_id' = 't12'), 'ben',
  'a joint holder who never connected is recognised');
select throws_ok(format('select public.end_links(tests.fixture(11), tests.fixture(22), %L)', jsonb_build_array(tests.link('pot', 'p-holiday', null))), '42501', null, 'Ben cannot end the link on Ada''s pot');
select throws_ok(format('select public.undo_setup(%L, tests.fixture(22))', tests.noted('setup')), '42501', null, 'nor undo her setup');
select lives_ok(format('select public.end_links(tests.fixture(11), tests.fixture(22), %L)', jsonb_build_array(tests.link('pot', 'p-food', null))), 'he can end the link on a joint one');
reset role;
select is((select north_pot_id from private.source_pots where id = tests.noted('p-food')::uuid), null, 'which is then unlinked');
select is(tests.rows('select 1 from private.accepted_moves'), 0::bigint, 'and its accepted moves go with it');

-- Ada is removed, leaving her own pot linked.
savepoint removed;
create function pg_temp.end_adas(membership integer) returns text language sql as $$
  select format('select public.end_links(tests.fixture(11), tests.fixture(%s), %L)', membership, jsonb_build_array(tests.link('pot', 'p-holiday', null))) $$;
create temporary table asks as select pg_temp.end_adas(22) as by_ben;
grant select on asks to authenticated;
update public.household_memberships set role = 'owner' where id = tests.fixture(22);
select tests.authenticate(tests.fixture(2));
select throws_ok((select by_ben from asks), '42501', null, 'an admin cannot end the link on the pot of someone still here');
reset role;
update public.household_memberships set role = 'member' where id = tests.fixture(22);
update public.household_memberships set revoked_at = now() where id = tests.fixture(21);
select tests.authenticate(tests.fixture(2));
select throws_ok((select by_ben from asks), '42501', null, 'nor can a member who is not an admin, once she is removed');
reset role;
update public.household_memberships set role = 'owner' where id = tests.fixture(22);
select tests.authenticate(tests.fixture(2));
select lives_ok((select by_ben from asks), 'an admin can, once she is removed');
reset role;
select is((select north_pot_id from private.source_pots where id = tests.noted('p-holiday')::uuid), null, 'which frees the North pot');
rollback to savepoint removed;

-- Undo.
select tests.authenticate(tests.fixture(1));
select lives_ok(format('select public.undo_setup(%L, tests.fixture(21))', tests.noted('setup')), 'Ada can undo while the bank has shown nothing since');
reset role;
select is(tests.rows('select 1 from private.source_pots where north_pot_id is not null') + tests.rows('select 1 from private.source_accounts where north_account_id is not null'), 0::bigint, 'undo removes that setup''s links');
select tests.authenticate(tests.fixture(1));
select tests.note('setup', public.read_setup(tests.noted('ada')::uuid, tests.fixture(21), now()) #>> '{setup,id}');
select tests.finish(jsonb_build_array(tests.link('pot', 'p-bills', 'bills')));
select tests.note('first', tests.noted('setup'));
select tests.note('setup', public.read_setup(tests.noted('ada')::uuid, tests.fixture(21), now()) #>> '{setup,id}');
select isnt(tests.noted('setup'), tests.noted('first'), 'setting up again later is a new run');
select public.finish_setup(tests.noted('setup')::uuid, tests.fixture(21), tests.ago(0.5), jsonb_build_array(tests.link('pot', 'p-food', 'food')), '[]', '[]', '[]');
select public.undo_setup(tests.noted('setup')::uuid, tests.fixture(21));
reset role;
select is((select string_agg(north_pot_id, ',') from private.source_pots), 'bills', 'undoing the later run leaves the earlier one alone');
update private.bank_moves set at = now() + interval '1 minute' where provider_id = 't3';
select tests.authenticate(tests.fixture(1));
select throws_ok(format('select public.undo_setup(%L, tests.fixture(21))', tests.noted('first')), '22023', null, 'undo is refused once a linked source has moved since');
reset role;

-- One joint account through two connections.
set local role service_role;
select tests.note('ben', private.begin_connection(tests.fixture(2), tests.fixture(11), tests.fixture(22), 'made-up', 'hash-ben', now() + interval '15 minutes') ->> 'connection_id');
select private.save_connection_tokens(tests.noted('ben')::uuid, 'person-ben', 'token-b1', 'token-b2', now() + interval '30 hours');
select private.take_refresh_lock(tests.noted('ben')::uuid, tests.fixture(54), 120);
select is(private.save_source_accounts(tests.noted('ben')::uuid, tests.fixture(54), '[
  {"provider_id":"p-ben","kind":"current","currency":"GBP","joint":false,"closed":false,"owner_ids":["person-ben"],"pots":[]},
  {"provider_id":"p-joint-seen-by-ben","kind":"current","currency":"GBP","joint":true,"closed":false,"owner_ids":["person-ada","person-ben"],"pots":[{"provider_id":"p-bills-2","name":"Bills","closed":false,"spent_from_directly":false}]}]') #>> '{accounts,0,provider_id}',
  'p-ben', 'Ben''s own account is read');
reset role;
select is((select count(*) from private.source_accounts where joint), 1::bigint, 'the joint account is still one account');
select is((select count(*) from private.source_account_connections where provider_account_id like 'p-joint%'), 2::bigint, 'reached by two connections');
select is((select fed_by_connection_id::text from private.source_accounts where joint), tests.noted('ada'), 'and fed by the first');
set local role service_role;
select throws_ok($$select private.save_account_rows(tests.noted('ben')::uuid, tests.fixture(54), tests.noted('p-joint')::uuid, tests.joint_rows(999, now(), 1))$$, '55000', null, 'the other connection can''t write its rows');

-- Closing is scoped to what a connection feeds.
select private.save_source_accounts(tests.noted('ada')::uuid, tests.fixture(53), jsonb_set((select accounts from found), '{1,pots}', '[{"provider_id":"p-bills","name":"Bills now","closed":false,"spent_from_directly":false}]'));
reset role;
select is((select string_agg(name, ',' order by name) from private.source_pots where closed), ',Food', 'a pot the bank no longer lists is flagged closed');
select is((select name || north_pot_id from private.source_pots where id = tests.noted('p-bills')::uuid), 'Bills nowbills', 'a rename breaks no link');
select is((select count(*) from private.source_accounts where closed), 0::bigint, 'another connection''s account is left alone');
set local role service_role;
select is(private.save_source_accounts(tests.noted('ada')::uuid, tests.fixture(53), '[{"provider_id":"p-stranger","kind":"current","currency":"GBP","joint":false,"closed":false,"owner_ids":["person-ada"],"pots":[]}]'),
  '{"refused":"other-accounts"}'::jsonb, 'accounts that aren''t the ones this connection has are refused');
reset role;
select is(tests.rows($$select 1 from private.source_account_connections where provider_account_id = 'p-stranger'$$), 0::bigint, 'and nothing of them is kept');

-- Who may ask, stopping, and leaving.
set local role service_role;
select is(jsonb_array_length(private.connections_to_refresh(tests.fixture(2), tests.fixture(11), tests.fixture(22))), 2, 'Ben may ask for his own and the one that feeds the joint account');
select is(jsonb_array_length(private.connections_to_refresh(tests.fixture(1), tests.fixture(11), tests.fixture(21))), 1, 'Ada may not ask for Ben''s');
select is(private.connections_to_refresh(tests.fixture(3), tests.fixture(11), tests.fixture(21)), null, 'an outsider may ask for none');
select is(private.owns_connection(tests.fixture(2), tests.fixture(22), tests.noted('ada')::uuid), false, 'Ben does not own Ada''s connection');
select is(private.owns_connection(tests.fixture(1), tests.fixture(21), tests.noted('ada')::uuid), true, 'Ada does');
select is(private.connection_may_run(tests.noted('ada')::uuid), true, 'an active member''s connection may run');
select is(private.stop_household_sync(tests.fixture(3), tests.fixture(11), tests.fixture(22)), false, 'an outsider cannot stop syncing');
select is(private.stop_household_sync(tests.fixture(2), tests.fixture(11), tests.fixture(22)), true, 'either adult can stop everything');
select is(private.connection_may_run(tests.noted('ada')::uuid), false, 'then no connection may run');
select is(private.read_connection(tests.noted('ada')::uuid) -> 'tokens', 'null'::jsonb, 'nor are its tokens given out');
select is(private.begin_connection(tests.fixture(1), tests.fixture(11), tests.fixture(21), 'other', 'hash-s', now() + interval '1 minute'), '{"refused":"stopped"}'::jsonb, 'nor can one be made');
select throws_ok($$select private.save_account_rows(tests.noted('ada')::uuid, tests.fixture(53), tests.noted('p-joint')::uuid, tests.joint_rows(999, now(), 1))$$, '55000', null, 'a refresh already under way can write no more');
select is(private.resume_household_sync(tests.fixture(1), tests.fixture(11), tests.fixture(21)), true, 'either adult can start it again');
select is(private.connection_may_run(tests.noted('ada')::uuid), true, 'and it may run');
reset role;
-- Undone today, a month after connecting.
savepoint idle;
update public.account_connections set created_at = now() - interval '60 days' where id = tests.noted('ada')::uuid;
update private.source_accounts set north_account_id = null, counts_from = null, moved_before_pence = null, linked_by_setup_id = null where fed_by_connection_id = tests.noted('ada')::uuid;
update private.source_pots as pot set north_pot_id = null, counts_from = null, moved_before_pence = null, held_at_start_pence = null, linked_by_setup_id = null
  from private.source_accounts as account where account.id = pot.source_account_id and account.fed_by_connection_id = tests.noted('ada')::uuid;
update private.account_setups set state = 'undone', finished_at = now() where connection_id = tests.noted('ada')::uuid and finished_at is not null;
set local role service_role;
select is(private.end_idle_connections(), 0, 'a setup undone today has a month to be done again');
reset role;
update private.account_setups as made set finished_at = now() - interval '31 days' where made.finished_at is not null;
set local role service_role;
select is(private.end_idle_connections(), 1, 'and then the daily job ends the connection');
reset role;
rollback to savepoint idle;
update public.account_connections set created_at = now() where id = tests.noted('ada')::uuid;
update public.household_memberships set revoked_at = now() where id = tests.fixture(22);
set local role service_role;
select is(private.connection_may_run(tests.noted('ben')::uuid), false, 'a removed adult''s connection may not run');
select is(private.connections_due()::text, format('["%s"]', tests.noted('ada')), 'nor does the daily job see it');
select is(private.end_idle_connections(), 0, 'and there is nothing left for the daily job to end');
select is(private.connection_for_webhook('no-such-key'), null, 'an unknown webhook key finds nothing');
reset role;
select is((select state from public.account_connections where id = tests.noted('ben')::uuid), 'ended', 'so it is ended');
select is((select access_secret_id is null and refresh_secret_id is null from private.account_connection_secrets where connection_id = tests.noted('ben')::uuid), true, 'its tokens are deleted the moment they are removed');
select tests.note('key', webhook_key) from private.account_connection_secrets where connection_id = tests.noted('ada')::uuid;
set local role service_role;
select is(private.connection_for_webhook(tests.noted('key'))::text, tests.noted('ada'), 'a known one finds its connection');
select is(private.end_connection(tests.fixture(2), tests.fixture(22), tests.noted('ada')::uuid), null, 'the other adult cannot disconnect Ada''s');
reset role;
savepoint stopped;
insert into private.household_sync_stops (household_id, by_membership_id) values (tests.fixture(11), tests.fixture(21));
set local role service_role;
select is(private.end_connection(tests.fixture(1), tests.fixture(21), tests.noted('ada')::uuid) ->> 'access', 'token-a2', 'Ada can while everything is stopped, and the provider is still told');
reset role;
rollback to savepoint stopped;
set local role service_role;
select is(private.end_connection(tests.fixture(1), tests.fixture(21), tests.noted('ada')::uuid) ->> 'access', 'token-a2', 'Ada can, and the server gets the access to end it at the provider');
select is(private.renew_connection_tokens(tests.noted('ada')::uuid, 2, 'token-late', 'token-late', now()), false, 'a renewal that lands after that is not stored');
reset role;
select is((select count(*) from vault.secrets), 0::bigint, 'no token is left');
select is(tests.rows('select 1 from private.bank_moves') > 0, true, 'the fetched data stays unless its owner asks');
set local role service_role;
select is(private.delete_connection_data(tests.fixture(1), tests.fixture(21), tests.noted('ada')::uuid), true, 'and goes when she does');
reset role;
select is(tests.rows('select 1 from private.bank_moves') + tests.rows('select 1 from private.bank_transactions') + tests.rows('select 1 from private.balance_readings')
  + tests.rows($$select 1 from private.source_accounts where joint$$) + tests.rows('select 1 from private.account_setups'), 0::bigint, 'nothing fetched is left');
select results_eq('select revision from public.household_budgets where household_id = tests.fixture(11)', 'values (7)', 'the budget was never written');

select * from finish();
rollback;
