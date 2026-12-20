begin;
create extension if not exists pgtap with schema extensions;
\ir household_helpers.sql
select plan(72);

-- Ada owns the authoritative budget, Ben joins it, Cy is unrelated, Dee has not verified an email.
insert into auth.users(id, email, email_confirmed_at) values
  ('90000000-0000-0000-0000-00000000000a', 'ada@example.test', now()),
  ('90000000-0000-0000-0000-00000000000b', 'ben@example.test', now()),
  ('90000000-0000-0000-0000-00000000000c', 'cy@example.test', now()),
  ('90000000-0000-0000-0000-00000000000d', 'dee@example.test', null);

create temporary table documents(name text primary key, document jsonb not null);
grant select on documents to authenticated, anon, service_role;
insert into documents values ('backfilled', '{"version":3,"household":{"name":"Ours","adults":[{"id":"ada","name":"Ada"},{"id":"ben","name":"Ben"}]},
  "workflow":{"setupComplete":true},"budget":{"accounts":[],"pots":[],"categories":[],"snapshots":{},"incomeSources":[],"incomePolicies":[]},
  "additive":{"preserve":true}}');
insert into documents
  select 'final', jsonb_set(document, '{household,name}', '"Ours today"') || '{"planChecks":{"2026-11":true}}'
  from documents where name = 'backfilled';
insert into documents values ('stale', '{"version":2}');
create function pg_temp.doc(wanted text) returns jsonb language sql as $$ select document from documents where name = wanted $$;

-- The second legacy table has no row for Ben in "budgets".
insert into public.budgets(user_id, document, revision) values
  ('90000000-0000-0000-0000-00000000000a', pg_temp.doc('backfilled'), 4);
insert into public.households(user_id, document, revision) values
  ('90000000-0000-0000-0000-00000000000a', pg_temp.doc('stale'), 2),
  ('90000000-0000-0000-0000-00000000000b', pg_temp.doc('stale'), 1);

create temporary table fixture(household uuid not null);
grant select on fixture to authenticated, anon, service_role;
insert into fixture select private.backfill_household('budgets', '90000000-0000-0000-0000-00000000000a', 4,
  pg_temp.doc('backfilled'), 'Europe/London');
-- A save that landed after the backfill: the cutover takes this one.
update public.budgets set document = pg_temp.doc('final'), revision = 6
  where user_id = '90000000-0000-0000-0000-00000000000a';

create function pg_temp.links(
  first_user text default 'a', first_adult text default 'ada', second_user text default 'b', second_adult text default 'ben'
) returns jsonb language sql as $$
  select jsonb_build_array(
    jsonb_build_object('user_id', '90000000-0000-0000-0000-00000000000' || first_user, 'adult_id', first_adult),
    jsonb_build_object('user_id', '90000000-0000-0000-0000-00000000000' || second_user, 'adult_id', second_adult));
$$;
create function pg_temp.aside(ada_revision integer default 2) returns jsonb language sql as $$
  select jsonb_build_array(
    jsonb_build_object('source_table', 'households', 'user_id', '90000000-0000-0000-0000-00000000000a', 'revision', ada_revision),
    jsonb_build_object('source_table', 'households', 'user_id', '90000000-0000-0000-0000-00000000000b', 'revision', 1));
$$;

-- Runs one of the two operations with the good inputs, changing only what a case names.
create function pg_temp.cutover(
  operation text, links jsonb default pg_temp.links(), aside jsonb default pg_temp.aside(),
  source_table text default 'budgets', source_user text default 'a', revision integer default 6,
  document jsonb default pg_temp.doc('final'), household uuid default null
) returns jsonb language plpgsql as $$
declare result jsonb;
begin
  execute format('select private.%I($1, $2, $3, $4, $5, $6, $7)', operation)
    into result
    using coalesce(household, (select f.household from fixture as f)), source_table,
      ('90000000-0000-0000-0000-00000000000' || source_user)::uuid, revision, document, links, aside;
  return result;
end;
$$;

create function pg_temp.state() returns jsonb language sql as $$
  select jsonb_build_object(
    'candidate', (select jsonb_agg(to_jsonb(b)) from public.household_budgets as b),
    'memberships', (select jsonb_agg(to_jsonb(m) order by m.id) from public.household_memberships as m),
    'assignments', (select jsonb_agg(to_jsonb(a) order by a.user_id) from private.household_budget_assignments as a),
    'activation', (select count(*) from private.household_persistence_activation),
    'cutovers', (select count(*) from private.household_cutovers),
    'copies', (select count(*) from private.household_cutover_sources),
    'budgets', (select jsonb_agg(to_jsonb(b) order by b.user_id) from public.budgets as b),
    'households', (select jsonb_agg(to_jsonb(h) order by h.user_id) from public.households as h));
$$;
create temporary table before_cutover(state jsonb);
insert into before_cutover select pg_temp.state();

-- Only administrators can reach either operation or what it records.
select has_function('private', 'preflight_household_cutover', 'preflight exists');
select has_function('private', 'activate_household_budget', 'activation exists');
select is((select count(*) from pg_catalog.pg_proc as p
  where p.pronamespace = 'private'::regnamespace
    and p.proname in ('preflight_household_cutover', 'activate_household_budget', 'reopen_legacy_budget')
    and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))),
  0::bigint, 'browser roles can run no cutover operation');
select ok(has_function_privilege('service_role', 'private.activate_household_budget(uuid,text,uuid,integer,jsonb,jsonb,jsonb)', 'execute'),
  'the service role can activate');
select ok(not has_function_privilege('service_role', 'private.reopen_legacy_budget(uuid,integer)', 'execute'),
  'reopening is left to the database owner');
select tests.authenticate('90000000-0000-0000-0000-00000000000a');
select throws_ok($$select private.activate_household_budget(null, null, null, null, null, null, null)$$,
  '42501', null, 'a signed-in account cannot activate');
select throws_ok('select * from private.household_cutover_sources', '42501', null, 'the recoverable copies are private');
reset role;

-- Preflight reports what will move, and writes nothing.
select is(pg_temp.cutover('preflight_household_cutover') -> 'source_revision', '6'::jsonb, 'preflight accepts the final source');
select is((select jsonb_agg(link ->> 'email' order by link ->> 'email')
  from jsonb_array_elements(pg_temp.cutover('preflight_household_cutover') -> 'links') as link),
  '["ada@example.test","ben@example.test"]'::jsonb, 'preflight names the verified emails for checking');

-- Ambiguous inventory.
select throws_ok($$select pg_temp.cutover('preflight_household_cutover', aside => '[]')$$, '22023',
  'Household cutover has other legacy copies to review', 'other copies must be set aside explicitly');
select throws_ok($$select pg_temp.cutover('activate_household_budget', aside => pg_temp.aside(1))$$, '22023',
  'Household cutover has other legacy copies to review', 'a set-aside copy that changed is reviewed again');
select throws_ok($$select pg_temp.cutover('activate_household_budget', aside => pg_temp.aside() || pg_temp.aside())$$, '22023',
  'Household cutover has other legacy copies to review', 'a copy cannot be listed twice');
select throws_ok($$select pg_temp.cutover('activate_household_budget', aside => null)$$, '22023',
  'Household cutover has other legacy copies to review', 'a missing review list is not an empty one');

-- Mapping, source and candidate.
select throws_ok($$select pg_temp.cutover('activate_household_budget', source_table => 'households', revision => 2,
  document => pg_temp.doc('stale'))$$, '22023', 'Household cutover source was not backfilled into this household',
  'the source mapping is the backfilled one');
select throws_ok($$select pg_temp.cutover('activate_household_budget', household => gen_random_uuid())$$, '22023',
  'Household cutover source was not backfilled into this household', 'the candidate household must match');
select throws_ok($$select pg_temp.cutover('activate_household_budget', revision => 5)$$, '22023',
  'Household cutover source changed', 'the final revision must match');
select throws_ok($$select pg_temp.cutover('activate_household_budget', document => pg_temp.doc('backfilled'))$$, '22023',
  'Household cutover source changed', 'the final document must match');
update public.household_budgets set revision = 5;
select throws_ok($$select pg_temp.cutover('activate_household_budget')$$, '22023',
  'Household cutover candidate has drifted', 'a candidate changed since backfill is refused');
update public.household_budgets set revision = 4, document = pg_temp.doc('final');
select throws_ok($$select pg_temp.cutover('activate_household_budget')$$, '22023',
  'Household cutover candidate has drifted', 'a candidate document changed since backfill is refused');
update public.household_budgets set document = pg_temp.doc('backfilled');

-- Both verified links.
select throws_ok($$select pg_temp.cutover('activate_household_budget', links => pg_temp.links() - 1)$$, '22023',
  'Household cutover needs two distinct account and adult links', 'one link is not enough');
select throws_ok($$select pg_temp.cutover('activate_household_budget', links => pg_temp.links(second_user => 'a'))$$, '22023',
  'Household cutover needs two distinct account and adult links', 'the accounts must differ');
select throws_ok($$select pg_temp.cutover('activate_household_budget', links => pg_temp.links(second_adult => 'ada'))$$, '22023',
  'Household cutover needs two distinct account and adult links', 'the adults must differ');
select throws_ok($$select pg_temp.cutover('activate_household_budget', links => '[{},{}]')$$, '22023',
  'Household cutover needs two distinct account and adult links', 'empty links are refused');
select throws_ok($$select pg_temp.cutover('activate_household_budget', links => pg_temp.links(first_user => 'c'))$$, '22023',
  'Household cutover needs two distinct account and adult links', 'the source account must be linked');
select throws_ok($$select pg_temp.cutover('activate_household_budget', links => pg_temp.links(second_user => 'd'))$$, '22023',
  'Household cutover accounts must have verified emails', 'an unverified account is refused');
select throws_ok($$select pg_temp.cutover('activate_household_budget', links => pg_temp.links(second_adult => 'gone'))$$, '22023',
  'Household cutover adult is not in the budget', 'each adult must be in the final document');
insert into public.household_memberships(household_id, user_id, role)
  select household, '90000000-0000-0000-0000-00000000000c', 'member' from fixture;
select throws_ok($$select pg_temp.cutover('activate_household_budget')$$, '22023',
  'Household cutover memberships do not match the links', 'an unexpected member stops the switch');
delete from public.household_memberships where user_id = '90000000-0000-0000-0000-00000000000c';
update public.household_memberships set adult_id = 'ben' where user_id = '90000000-0000-0000-0000-00000000000a';
select throws_ok($$select pg_temp.cutover('activate_household_budget')$$, '22023',
  'Household cutover memberships do not match the links', 'an existing adult link is not rewritten');
update public.household_memberships set adult_id = null;

-- An unsupported stored document stays where it is for administrative recovery.
update public.budgets set document = pg_temp.doc('stale') where user_id = '90000000-0000-0000-0000-00000000000a';
select throws_ok($$select pg_temp.cutover('activate_household_budget', document => pg_temp.doc('stale'))$$, '22023',
  'Invalid household budget document', 'a v2 source fails validation');
update public.budgets set document = pg_temp.doc('final') where user_id = '90000000-0000-0000-0000-00000000000a';

-- A failure after the switch has started writing rolls all of it back.
create function pg_temp.fail_activation() returns trigger language plpgsql as $$
begin raise exception 'induced failure'; end $$;
create trigger induced_failure before insert on private.household_persistence_activation
  for each row execute function pg_temp.fail_activation();
select throws_ok($$select pg_temp.cutover('activate_household_budget')$$, 'P0001', 'induced failure', 'a late failure surfaces');
drop trigger induced_failure on private.household_persistence_activation;

select is(pg_temp.state(), (select state from before_cutover), 'refused and failed switches change nothing');
select tests.authenticate('90000000-0000-0000-0000-00000000000a');
select lives_ok($$update public.budgets set revision = 6 where user_id = auth.uid()$$, 'legacy writes work before the switch');
select is(public.get_household_budget_route(), '{"kind":"personal"}'::jsonb, 'and routing is still personal');
reset role;

-- The switch.
select is(pg_temp.cutover('activate_household_budget'),
  (select jsonb_build_object('household_id', household, 'source_revision', 6) from fixture),
  'activation returns the household and source revision');
select is((select jsonb_build_object('revision', revision, 'document', document) from public.household_budgets),
  jsonb_build_object('revision', 6, 'document', pg_temp.doc('final')),
  'the candidate is the final source, stored without rewriting');
select results_eq($$select user_id, adult_id, role from public.household_memberships where revoked_at is null order by user_id$$,
  $$values ('90000000-0000-0000-0000-00000000000a'::uuid, 'ada', 'owner'),
    ('90000000-0000-0000-0000-00000000000b'::uuid, 'ben', 'member')$$, 'both accounts are linked');
select results_eq($$select source_table, user_id, revision, authoritative from private.household_cutover_sources
  order by source_table, user_id$$,
  $$values ('budgets', '90000000-0000-0000-0000-00000000000a'::uuid, 6, true),
    ('households', '90000000-0000-0000-0000-00000000000a'::uuid, 2, false),
    ('households', '90000000-0000-0000-0000-00000000000b'::uuid, 1, false)$$, 'every affected legacy row has a copy');
select is(pg_temp.state() -> 'households', (select state -> 'households' from before_cutover),
  'legacy households rows are left as they were');
select results_eq($$select user_id, revision, document = private.moved_budget_marker() from public.budgets order by user_id$$,
  $$values ('90000000-0000-0000-0000-00000000000a'::uuid, 6, false),
    ('90000000-0000-0000-0000-00000000000b'::uuid, 1, true)$$,
  'the source row is left as it was, and Ben gets a marker so a read of his has a row to refuse');
select throws_ok($$select pg_temp.cutover('activate_household_budget')$$, '22023',
  'Household cutover already completed', 'the switch happens once');

select tests.authenticate('90000000-0000-0000-0000-00000000000b');
select is(public.get_household_budget_route() ->> 'adult_id', 'ben', 'the joining account is routed to the household');
select is(public.read_household_budget_snapshot((select household from fixture),
  (public.get_household_budget_route() ->> 'membership_id')::uuid) -> 'document', pg_temp.doc('final'),
  'and reads the switched budget');

-- Old clients get an explicit error, never an empty result, even with no row.
select throws_ok($$select document, revision from public.budgets where user_id = auth.uid()$$, 'PT426',
  'This budget has moved to a shared household. Update North to continue.', 'Ben has no budgets row, and still gets the upgrade error');
select throws_ok('select * from public.households', 'PT426', null, 'the older table refuses reads');
set local enable_indexscan = off;
set local enable_bitmapscan = off;
select throws_ok($$select document from public.budgets where user_id = auth.uid()$$, 'PT426', null,
  'the refusal does not depend on the query plan');
reset enable_indexscan;
reset enable_bitmapscan;
select throws_ok($$insert into public.budgets(user_id, document) values (auth.uid(), '{}') returning revision$$, 'PT426', null,
  'Ben cannot start a new legacy budget');
select throws_ok($$update public.budgets set revision = 2 where user_id = auth.uid()$$, 'PT426', null,
  'an update that matches no row is refused too');
select throws_ok($$delete from public.households where user_id = auth.uid()$$, 'PT426', null, 'deletes are refused');
select tests.authenticate('90000000-0000-0000-0000-00000000000a');
select throws_ok('select * from public.budgets', 'PT426', null, 'Ada cannot reopen the frozen budget');
select throws_ok($$update public.budgets set document = '{}', revision = 7 where user_id = auth.uid() and revision = 6$$, 'PT426',
  null, 'a late legacy draft is refused');
select throws_ok($$insert into public.budgets(user_id, document) values (auth.uid(), '{}')
  on conflict (user_id) do update set revision = 9$$, 'PT426', null, 'an upsert is refused');
select throws_ok($$insert into public.households(user_id, document) values (auth.uid(), '{}')$$, 'PT426', null,
  'the older table refuses inserts');
reset role;
select throws_ok($$update public.budgets set revision = 9 where user_id = '90000000-0000-0000-0000-00000000000a'$$, 'PT426',
  null, 'no role rewrites a frozen row by accident');
select throws_ok($$delete from public.households where user_id = '90000000-0000-0000-0000-00000000000b'$$, 'PT426',
  null, 'or deletes one');
set local role service_role;
select is((select count(*) from public.budgets where user_id = '90000000-0000-0000-0000-00000000000a'), 1::bigint,
  'operators can still read the source');
reset role;

-- Unrelated accounts keep the whole legacy path.
select tests.authenticate('90000000-0000-0000-0000-00000000000c');
select is_empty('select * from public.budgets', 'an unrelated account sees only its own rows');
select lives_ok($$insert into public.budgets(user_id, document) values (auth.uid(), '{}') returning revision$$,
  'and can create a budget');
select lives_ok($$update public.budgets set revision = 2 where user_id = auth.uid() and revision = 1 returning revision$$,
  'and update it');
select lives_ok($$insert into public.households(user_id, document) values (auth.uid(), '{}')$$, 'and use the older table');
select is((select count(*) from public.budgets), 1::bigint, 'and read it back');

-- Revocation keeps the frozen copy frozen.
select tests.authenticate('90000000-0000-0000-0000-00000000000a');
select lives_ok($$select public.revoke_household_membership((select id from public.household_memberships
  where user_id = '90000000-0000-0000-0000-00000000000b'))$$, 'Ben is revoked');
select tests.authenticate('90000000-0000-0000-0000-00000000000b');
select throws_ok('select * from public.budgets', 'PT426', null, 'a revoked account cannot fall back to the legacy path');
select is(public.get_household_budget_route(), '{"kind":"unavailable"}'::jsonb, 'and is not routed to a personal budget');

-- Recovery after activation keeps what was saved in the shared budget.
select tests.authenticate('90000000-0000-0000-0000-00000000000a');
select is(public.save_household_budget((select household from fixture),
  (public.get_household_budget_route() ->> 'membership_id')::uuid, 6, gen_random_uuid(),
  jsonb_set(pg_temp.doc('final'), '{household,name}', '"Shared edit"')),
  '{"status":"saved","revision":7}'::jsonb, 'a shared edit lands after the switch');
reset role;
select throws_ok($$select private.reopen_legacy_budget((select household from fixture), 6)$$, '22023',
  'Shared budget changed since it was checked', 'recovery refuses to drop a newer shared edit');
select is(private.reopen_legacy_budget((select household from fixture), 7),
  '{"source_user_id":"90000000-0000-0000-0000-00000000000a","revision":8}'::jsonb, 'recovery reopens the legacy path');
select is((select jsonb_build_object('revision', revision, 'name', document #>> '{household,name}') from public.budgets
  where user_id = '90000000-0000-0000-0000-00000000000a'), '{"revision":8,"name":"Shared edit"}'::jsonb,
  'the newest shared document is the legacy budget, at a newer revision than any old client holds');
select is((select count(*) from private.household_cutover_sources), 3::bigint, 'the copies from the switch are kept');
select is((select count(*) from public.budgets where document = private.moved_budget_marker())
  + (select count(*) from public.households where document = private.moved_budget_marker()), 0::bigint,
  'the markers are removed, so Ben is not handed one as a budget');
select tests.authenticate('90000000-0000-0000-0000-00000000000a');
select is(public.get_household_budget_route(), '{"kind":"personal"}'::jsonb, 'routing is personal again');
select lives_ok($$update public.budgets set revision = 9 where user_id = auth.uid() and revision = 8 returning revision$$,
  'the legacy path saves again');
select throws_ok($$select public.read_household_budget_snapshot((select household from fixture), null)$$, '42501',
  'Household budget unavailable', 'the shared budget is closed');

reset role;
select * from finish();
rollback;
