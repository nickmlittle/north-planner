begin;
create extension if not exists pgtap with schema extensions;
\ir household_helpers.sql
select plan(130);

insert into auth.users(id) values
  ('70000000-0000-0000-0000-000000000001'),
  ('70000000-0000-0000-0000-000000000002'),
  ('70000000-0000-0000-0000-000000000003'),
  ('70000000-0000-0000-0000-000000000004');

create temporary table save_fixture (household_id uuid not null, original jsonb not null, edited jsonb not null);
grant select on save_fixture to authenticated, anon, service_role;

-- The app's newBudgetDocument and cardTracker fixtures, with optional saved state.
with fixture(document) as (values ('{
  "version": 3,
  "household": {"name":"","adults":[{"id":"Ada","name":"Ada"},{"id":"ada","name":"Ada"},{"id":"Ada ","name":"Ada"},{"id":"alumni","name":"Former adult"}]},
  "workflow": {"setupComplete":false},
  "budget": {"accounts":[{"id":"joint","name":"Joint","ownerPersonIds":["Ada","Ada "]}],"pots":[],
    "categories":[],"snapshots":{},"incomeSources":[],"incomePolicies":[]},
  "ticks": {"2026-11":{"Ada:fund:joint":{"amountPence":4250,"at":"2026-11-03T10:00:00Z","by":"Ada"}}},
  "card": {"cards":[{"id":"amex","name":"Amex","closeDay":24,"dueDaysAfterClose":25,"payFromAccountId":"joint","cardholders":[]}],
    "transactions":[
      {"id":"AT0001","cardId":"amex","date":"2026-11-03","description":"GREEN GROCER LONDON","merchant":"GREEN GROCER",
       "amountPence":4250,"kind":"purchase","cardSuffix":"41001","statementKey":"amex:2026-11-24","personId":"Ada","importedAt":"2026-11-05T09:00:00Z"},
      {"id":"at0001","cardId":"amex","date":"2026-11-04","description":"BREAD","merchant":"BAKERY",
       "amountPence":425,"kind":"purchase","cardSuffix":"41001","statementKey":"amex:2026-11-24","personId":"Ada ","importedAt":"2026-11-05T09:00:00Z"},
      {"id":"AT0001 ","cardId":"amex","date":"2026-11-05","description":"APPLE","merchant":"FRUIT SHOP",
       "amountPence":123,"kind":"purchase","cardSuffix":"41001","statementKey":"amex:2026-11-24","personId":"Ada","importedAt":"2026-11-05T09:00:00Z"}],
    "rules":[],"statements":{},"months":{},"pots":{},"imports":[]},
  "bills":{"renewals":{}},
  "scenarios":[{"id":"want-gift","name":"Gift","savedAt":"2026-11-05","kind":"want",
    "goal":{"amount":300,"potId":"old","by":"2026-12","pots":[]}}],
  "additive":{"preserve":["unknown",{"nested":true}]}
}'::jsonb)), legacy as (
  insert into public.budgets(user_id, document, revision)
  select '70000000-0000-0000-0000-000000000001', fixture.document, 7 from fixture
  returning user_id, document, revision
)
insert into save_fixture
select private.backfill_household('budgets', user_id, revision, document, 'Europe/London'),
  document, jsonb_set(document #- '{household,adults,1}', '{household,name}', '"New name"')
from legacy;

update public.household_memberships as membership set adult_id = 'Ada'
  from save_fixture where membership.household_id = save_fixture.household_id;
insert into public.household_memberships(household_id, user_id, role, adult_id, revoked_at)
select household_id, '70000000-0000-0000-0000-000000000002'::uuid, 'member', 'Ada ', null from save_fixture
union all
select household_id, '70000000-0000-0000-0000-000000000004', 'member', 'alumni', now() from save_fixture;

create temporary table fixture_memberships as
select household_id, user_id, id from public.household_memberships where revoked_at is null;
grant select on fixture_memberships to authenticated, anon, service_role;

create function pg_temp.expected_membership(target_household uuid)
returns uuid language sql as $$
  select id from fixture_memberships where household_id = target_household and user_id = auth.uid();
$$;

select has_table('private', 'household_budget_save_receipts', 'successful save receipts have private storage');
select has_function('public', 'save_household_budget', array['uuid','uuid','integer','uuid','jsonb'], 'save RPC exists');
select has_function('private', 'validate_household_budget_save', array['uuid','jsonb'], 'save validation boundary exists');
select is(
  (select count(*) from pg_catalog.pg_proc
    where oid in (
      to_regprocedure('public.save_household_budget(uuid,uuid,integer,uuid,jsonb)'),
      to_regprocedure('private.validate_household_budget_save(uuid,jsonb)'),
      to_regprocedure('private.validate_household_budget_document(jsonb)')
    ) and proconfig = array['search_path=pg_catalog, pg_temp']),
  3::bigint, 'save RPC and validation functions resolve catalog types before temporary types');

create function pg_temp.save_request(base integer, key integer, replacement jsonb)
returns jsonb language sql as $$
  select public.save_household_budget(household_id => household_id,
    expected_membership_id => pg_temp.expected_membership(household_id), expected_revision => base,
    request_id => case when key is not null then ('71000000-0000-0000-0000-' || lpad(key::text, 12, '0'))::uuid end,
    document => replacement)
  from save_fixture;
$$;

create function pg_temp.save_state()
returns jsonb language sql as $$
  select jsonb_build_object(
    'current', (select to_jsonb(budget) - 'household_id' from public.household_budgets budget
      where budget.household_id = fixture.household_id),
    'prior', (select to_jsonb(prior) - 'household_id' from private.household_prior_budgets prior
      where prior.household_id = fixture.household_id),
    'receipts', (select coalesce(jsonb_agg(to_jsonb(receipt) - 'household_id' order by request_id, membership_id), '[]')
      from private.household_budget_save_receipts receipt where receipt.household_id = fixture.household_id))
  from save_fixture fixture;
$$;

create temporary table save_baseline as select pg_temp.save_state() as state;

select tests.authenticate('70000000-0000-0000-0000-000000000001');
select throws_ok($$select pg_temp.save_request(7, 1, edited) from save_fixture$$, '42501',
  'Household budget unavailable', 'backfilled owner cannot save with activation disabled');
reset role;
select is(pg_temp.save_state(), (select state from save_baseline), 'disabled save leaves all persistence rows intact');

insert into private.household_persistence_activation(household_id, activated_at)
select household_id, now() from save_fixture;

select tests.anonymous();
select throws_ok($$select pg_temp.save_request(7, 1, edited) from save_fixture$$,
  '42501', 'permission denied for function save_household_budget', 'anonymous has no save execution grant');
reset role;
select is(pg_temp.save_state(), (select state from save_baseline), 'anonymous call leaves persistence intact');
set local role service_role;
select throws_ok($$select pg_temp.save_request(7, 1, edited) from save_fixture$$,
  '42501', 'permission denied for function save_household_budget', 'service role has no save execution grant');
reset role;
select is(pg_temp.save_state(), (select state from save_baseline), 'service role call leaves persistence intact');

select tests.authenticate('70000000-0000-0000-0000-000000000003');
select throws_ok($$select pg_temp.save_request(null, null, null)$$, '42501',
  'Household budget unavailable', 'outsider gets generic denial before argument checks');
reset role;
select is(pg_temp.save_state(), (select state from save_baseline), 'outsider call leaves persistence intact');
select tests.authenticate('70000000-0000-0000-0000-000000000004');
select throws_ok($$select pg_temp.save_request(7, 1, edited) from save_fixture$$, '42501',
  'Household budget unavailable', 'removed member cannot save');
reset role;
select is(pg_temp.save_state(), (select state from save_baseline), 'removed member call leaves persistence intact');

select is((select relrowsecurity from pg_class where oid = to_regclass('private.household_budget_save_receipts')),
  true, 'save receipts have RLS enabled');
select is(
  (select count(*) from pg_class c cross join lateral aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) acl
    where c.oid = to_regclass('private.household_budget_save_receipts') and acl.grantee <> c.relowner),
  0::bigint, 'save receipts grant no direct privileges beyond the owner');
select tests.authenticate('70000000-0000-0000-0000-000000000001');
select throws_ok($$select public.save_household_budget('71000000-0000-0000-0000-000000000099', null, 7, null, null)$$,
  '42501', 'Household budget unavailable', 'missing household gives the same generic error');
select throws_ok($$update public.household_budgets set revision = 8$$, '42501', null,
  'owner cannot bypass writes through the budget table');
select throws_ok($$delete from private.household_persistence_activation$$, '42501', null,
  'owner cannot alter activation through the private table');
select throws_ok($$delete from private.household_prior_budgets$$, '42501', null,
  'owner cannot directly delete prior versions');
select throws_ok($$delete from private.household_budget_save_receipts$$, '42501', null,
  'owner cannot directly delete save receipts');
select throws_ok($$select private.validate_household_budget_save(household_id, edited) from save_fixture$$,
  '42501', null, 'owner cannot directly execute validation');
select throws_ok($$select pg_temp.save_request(7, null, edited) from save_fixture$$,
  '22023', null, 'null request ID is rejected');
select throws_ok($$select pg_temp.save_request(null, 1, edited) from save_fixture$$,
  '22023', null, 'null expected revision is rejected');
select throws_ok($$select pg_temp.save_request(0, 1, edited) from save_fixture$$,
  '22023', null, 'zero expected revision is rejected');
select throws_ok($$select pg_temp.save_request(-1, 1, edited) from save_fixture$$,
  '22023', null, 'negative expected revision is rejected');
select throws_ok($$select pg_temp.save_request(7, 1, null)$$,
  '22023', null, 'SQL null replacement is rejected');
reset role;
select is(pg_temp.save_state(), (select state from save_baseline), 'argument and direct-write failures leave persistence intact');

select tests.authenticate('70000000-0000-0000-0000-000000000001');
select is((select pg_temp.save_request(7, 1, edited) from save_fixture),
  '{"status":"saved","revision":8}'::jsonb, 'owner saves a v3 document and may remove an unlinked adult');
select is((select public.read_household_budget_snapshot(household_id, pg_temp.expected_membership(household_id)) from save_fixture),
  (select jsonb_build_object('document', edited, 'revision', 8, 'previous', jsonb_build_object('document', original, 'revision', 7))
    from save_fixture), 'snapshot preserves tick keys, case and whitespace in IDs, optional sections and additive fields');
reset role;
select is(
  pg_temp.save_state()->'receipts',
  (select jsonb_build_array(jsonb_build_object(
    'membership_id', membership.id,
    'request_id', '71000000-0000-0000-0000-000000000001',
    'expected_revision', 7,
    'document_hash', to_jsonb(sha256(convert_to(fixture.edited::text, 'UTF8'))),
    'committed_revision', 8))
    from save_fixture fixture join public.household_memberships membership using (household_id)
    where membership.role = 'owner'),
  'receipt records the exact scope, expected and committed revisions, and SHA-256 without holding JSON');
update save_baseline set state = pg_temp.save_state();

select tests.authenticate('70000000-0000-0000-0000-000000000001');
select is((select pg_temp.save_request(7, 1, edited) from save_fixture),
  '{"status":"saved","revision":8}'::jsonb, 'exact retry returns the original saved revision');
reset role;
select is(pg_temp.save_state(), (select state from save_baseline), 'exact retry leaves persistence intact');

select tests.authenticate('70000000-0000-0000-0000-000000000001');
select throws_ok($$select pg_temp.save_request(7, 1, original) from save_fixture$$,
  '22023', null, 'a successful key cannot be reused with changed JSON');
select throws_ok($$select pg_temp.save_request(8, 1, edited) from save_fixture$$,
  '22023', null, 'a successful key cannot be reused with a changed expected revision');
reset role;
select is(pg_temp.save_state(), (select state from save_baseline), 'changed use of a successful key leaves persistence intact');

select tests.authenticate('70000000-0000-0000-0000-000000000002');
select is((select pg_temp.save_request(7, 2, original) from save_fixture),
  '{"status":"conflict","revision":8}'::jsonb, 'member cannot restore previous JSON from a stale base');
reset role;
select is(pg_temp.save_state(), (select state from save_baseline), 'stale restore leaves persistence intact and consumes no key');

select tests.authenticate('70000000-0000-0000-0000-000000000002');
select is((select pg_temp.save_request(8, 1, original) from save_fixture),
  '{"status":"saved","revision":9}'::jsonb, 'member restores the previous version with a fresh key for this membership');
select is((select public.read_household_budget_snapshot(household_id, pg_temp.expected_membership(household_id)) from save_fixture),
  (select jsonb_build_object('document', original, 'revision', 9, 'previous', jsonb_build_object('document', edited, 'revision', 8))
    from save_fixture), 'restore retains the exact displaced document and increments the current revision');
reset role;
select is(jsonb_array_length(pg_temp.save_state()->'receipts'), 2, 'each membership has its own successful receipt');
update save_baseline set state = pg_temp.save_state();

select tests.authenticate('70000000-0000-0000-0000-000000000001');
select is((select pg_temp.save_request(7, 1, edited) from save_fixture),
  '{"status":"saved","revision":8}'::jsonb, 'exact replay after a later save still returns its old committed revision');
reset role;
select is(pg_temp.save_state(), (select state from save_baseline), 'late replay leaves the newer current, prior and receipts intact');

create temporary table invalid_replacements as
select invalid.* from save_fixture cross join lateral (values
  ('non-object document', '[]'::jsonb),
  ('JSON null document', 'null'::jsonb),
  ('missing version', original - 'version'),
  ('unsupported version', jsonb_set(original, '{version}', '2')),
  ('string version', jsonb_set(original, '{version}', '"3"')),
  ('missing household', original - 'household'),
  ('non-object household', jsonb_set(original, '{household}', '[]')),
  ('missing household name', original #- '{household,name}'),
  ('null household name', jsonb_set(original, '{household,name}', 'null')),
  ('missing setup flag', original #- '{workflow,setupComplete}'),
  ('non-boolean setup flag', jsonb_set(original, '{workflow,setupComplete}', '"false"')),
  ('missing budget', original - 'budget'),
  ('non-object budget', jsonb_set(original, '{budget}', '[]')),
  ('missing adults', original #- '{household,adults}'),
  ('non-array adults', jsonb_set(original, '{household,adults}', '{}')),
  ('non-object adult', jsonb_set(original, '{household,adults,0}', 'null')),
  ('missing adult ID', original #- '{household,adults,0,id}'),
  ('empty adult ID', jsonb_set(original, '{household,adults,0,id}', '""')),
  ('non-string adult ID', jsonb_set(original, '{household,adults,0,id}', '1')),
  ('missing adult name', original #- '{household,adults,0,name}'),
  ('non-string adult name', jsonb_set(original, '{household,adults,0,name}', 'false')),
  ('duplicate adult ID', jsonb_set(original, '{household,adults,1,id}', '"Ada"')),
  ('non-object card', jsonb_set(original, '{card}', 'null')),
  ('missing transactions', original #- '{card,transactions}'),
  ('non-array transactions', jsonb_set(original, '{card,transactions}', '{}')),
  ('non-object transaction', jsonb_set(original, '{card,transactions,0}', '"item"')),
  ('missing transaction ID', original #- '{card,transactions,0,id}'),
  ('empty transaction ID', jsonb_set(original, '{card,transactions,0,id}', '""')),
  ('non-string transaction ID', jsonb_set(original, '{card,transactions,0,id}', '1')),
  ('duplicate transaction ID across cards', jsonb_set(jsonb_set(original, '{card,transactions,1,id}', '"AT0001"'),
    '{card,transactions,1,cardId}', '"other"')),
  ('missing linked adult with same name and case variant', original #- '{household,adults,0}'),
  ('missing linked adult with whitespace variant', original #- '{household,adults,2}'),
  ('missing revoked linked adult', original #- '{household,adults,3}')
) as invalid(label, document);
grant select on invalid_replacements to authenticated;

create function pg_temp.check_invalid_replacement(replacement jsonb, label text)
returns setof text language plpgsql as $$
begin
  perform tests.authenticate('70000000-0000-0000-0000-000000000002');
  return next throws_ok(format('select pg_temp.save_request(9, 3, %L)', replacement),
    '22023', null, 'rejects ' || label);
  reset role;
  return next is(pg_temp.save_state(), (select state from save_baseline), label || ' rejection leaves persistence intact');
end;
$$;
select pg_temp.check_invalid_replacement(document, label) from invalid_replacements order by label;

update private.household_prior_budgets set document = fixture.original #- '{household,adults,2}' from save_fixture fixture;
update save_baseline set state = pg_temp.save_state();
select tests.authenticate('70000000-0000-0000-0000-000000000002');
select throws_ok($$select pg_temp.save_request(9, 3, public.read_household_budget_snapshot(household_id, pg_temp.expected_membership(household_id))#>'{previous,document}')
  from save_fixture$$, '22023', null, 'cannot restore a previous document that drops a linked adult');
reset role;
select is(pg_temp.save_state(), (select state from save_baseline), 'invalid restore leaves current, prior and all receipts intact');

update private.household_prior_budgets set document = fixture.edited from save_fixture fixture;
-- Keep every invalid base readable together with the retained valid prior.
create function pg_temp.check_invalid_base(base jsonb, label text)
returns setof text language plpgsql as $$
declare
  before_save jsonb;
begin
  update public.household_budgets set document = base;
  before_save := pg_temp.save_state();
  perform tests.authenticate('70000000-0000-0000-0000-000000000002');
  return next is((select public.read_household_budget_snapshot(household_id, pg_temp.expected_membership(household_id)) from save_fixture),
    jsonb_build_object('document', base, 'revision', 9, 'previous', before_save->'prior'),
    label || ' base and valid prior remain readable');
  return next throws_ok($query$
    select pg_temp.save_request(9, 3, public.read_household_budget_snapshot(household_id, pg_temp.expected_membership(household_id))#>'{previous,document}')
    from save_fixture
  $query$, '22023', null, 'rejects ordinary restoration over a ' || label || ' base');
  reset role;
  return next is(pg_temp.save_state(), before_save, label || ' base rejection leaves all persistence rows intact');
end;
$$;
select pg_temp.check_invalid_base(document, label) from invalid_replacements
  where label in ('missing budget', 'unsupported version', 'duplicate adult ID', 'duplicate transaction ID across cards')
  order by label;

update public.household_budgets set document = original, revision = 2147483646 from save_fixture;
select tests.authenticate('70000000-0000-0000-0000-000000000001');
select is((select pg_temp.save_request(2147483646, 3, edited - 'card') from save_fixture),
  '{"status":"saved","revision":2147483647}'::jsonb, 'last in-range revision saves successfully with no optional card section');
select is((select public.read_household_budget_snapshot(household_id, pg_temp.expected_membership(household_id)) from save_fixture),
  (select jsonb_build_object('document', edited - 'card', 'revision', 2147483647,
    'previous', jsonb_build_object('document', original, 'revision', 2147483646)) from save_fixture),
  'last in-range write updates both snapshots exactly');
reset role;
select is(jsonb_array_length(pg_temp.save_state()->'receipts'), 3, 'last in-range write adds one receipt');
update save_baseline set state = pg_temp.save_state();
select tests.authenticate('70000000-0000-0000-0000-000000000001');
select throws_ok($$select pg_temp.save_request(2147483647, 4, original) from save_fixture$$,
  '22023', null, 'overflow is rejected before a save');
reset role;
select is(pg_temp.save_state(), (select state from save_baseline), 'overflow leaves all persistence rows intact');

-- Force receipt insertion to fail after the writer has updated both snapshots.
update public.household_budgets set revision = 30;
update save_baseline set state = pg_temp.save_state();
create function pg_temp.fail_save_receipt() returns trigger language plpgsql as $$
begin
  if exists (
    select from public.household_budgets as budget join private.household_prior_budgets as prior using (household_id)
    join save_fixture as fixture using (household_id)
    where budget.household_id = new.household_id and budget.revision = 31 and budget.document = fixture.original
      and prior.revision = 30 and prior.document = fixture.edited - 'card'
  ) then
    raise exception 'Synthetic receipt insertion failure';
  end if;
  raise exception 'Fixture did not reach receipt insertion after both writes';
end;
$$;
create trigger fail_save_receipt before insert on private.household_budget_save_receipts
  for each row execute function pg_temp.fail_save_receipt();
select tests.authenticate('70000000-0000-0000-0000-000000000001');
select throws_ok($$select pg_temp.save_request(30, 4, original) from save_fixture$$,
  'P0001', 'Synthetic receipt insertion failure', 'failure after both data writes aborts the save');
reset role;
select is(pg_temp.save_state(), (select state from save_baseline), 'failed receipt insertion rolls back both snapshots and adds no receipt');

select * from finish();
rollback;
