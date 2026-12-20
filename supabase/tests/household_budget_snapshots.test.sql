begin;
create extension if not exists pgtap with schema extensions;
\ir household_helpers.sql
select plan(31);

insert into auth.users(id) values
  ('60000000-0000-0000-0000-000000000001'),
  ('60000000-0000-0000-0000-000000000002'),
  ('60000000-0000-0000-0000-000000000003'),
  ('60000000-0000-0000-0000-000000000004'),
  ('60000000-0000-0000-0000-000000000005');

create temporary table snapshot_fixtures (label text primary key, household_id uuid not null);
grant select on snapshot_fixtures to authenticated, anon, service_role;

insert into public.budgets(user_id, document, revision) values
  ('60000000-0000-0000-0000-000000000001', '{"version":3,"transactions":[{"id":"same"},{"id":"same"}]}', 7),
  ('60000000-0000-0000-0000-000000000005', '{"version":1}', 2);
insert into snapshot_fixtures
select 'candidate', private.backfill_household('budgets', user_id, revision, document, 'Europe/London')
  from public.budgets where user_id = '60000000-0000-0000-0000-000000000001'
union all
select 'other', private.backfill_household('budgets', user_id, revision, document, 'Europe/London')
  from public.budgets where user_id = '60000000-0000-0000-0000-000000000005';

insert into public.household_spaces(id, timezone) values ('61000000-0000-0000-0000-000000000001', 'Europe/London');
insert into snapshot_fixtures values ('no budget', '61000000-0000-0000-0000-000000000001');

insert into public.household_memberships(household_id, user_id, role, revoked_at)
select household_id, '60000000-0000-0000-0000-000000000002'::uuid, 'member', null
  from snapshot_fixtures where label in ('candidate', 'other', 'no budget')
union all
select household_id, '60000000-0000-0000-0000-000000000004', 'member', now()
  from snapshot_fixtures where label = 'candidate';

create temporary table fixture_memberships as
select household_id, user_id, id from public.household_memberships where revoked_at is null;
grant select on fixture_memberships to authenticated, anon, service_role;

create function pg_temp.expected_membership(target_household uuid)
returns uuid language sql as $$
  select id from fixture_memberships where household_id = target_household and user_id = auth.uid();
$$;

-- snapshot_default_closed
select has_table('private', 'household_persistence_activation', 'activation table exists');
select has_table('private', 'household_prior_budgets', 'prior budget table exists');
select has_function('public', 'read_household_budget_snapshot', array['uuid','uuid'], 'snapshot RPC exists');
select is(
  (select proconfig from pg_catalog.pg_proc where oid = to_regprocedure('public.read_household_budget_snapshot(uuid,uuid)')),
  array['search_path=pg_catalog, pg_temp'], 'snapshot RPC resolves catalog types before temporary types');
select results_eq('select count(*) from private.household_persistence_activation', 'values (0::bigint)',
  'backfill leaves activation empty');

select tests.authenticate('60000000-0000-0000-0000-000000000001');
select throws_ok($$select public.read_household_budget_snapshot(household_id, pg_temp.expected_membership(household_id))
  from snapshot_fixtures where label = 'candidate'$$,
  '42501', 'Household budget unavailable', 'backfilled owner needs activation to use the RPC');
with changed as (
  update public.budgets set revision = 8, document = '{"version":3,"changed":true}'
  where user_id = auth.uid() and revision = 7 returning revision, document
)
select is((select to_jsonb(changed) from changed), '{"revision":8,"document":{"version":3,"changed":true}}'::jsonb,
  'authenticated owner can still change the legacy budget');
reset role;
select is((select budget.revision from public.household_budgets as budget
  join snapshot_fixtures using (household_id) where label = 'candidate'), 7,
  'the legacy edit leaves the candidate untouched');

select lives_ok($$insert into private.household_persistence_activation(household_id, activated_at)
  select household_id, now() from snapshot_fixtures where label = 'candidate'$$,
  'operator can activate the synthetic candidate');

-- snapshot_role_matrix
select tests.authenticate('60000000-0000-0000-0000-000000000001');
select results_eq($$select public.read_household_budget_snapshot(household_id => household_id,
  expected_membership_id => pg_temp.expected_membership(household_id))
  from snapshot_fixtures where label = 'candidate'$$,
  $$values ('{"revision":7,"document":{"version":3,"transactions":[{"id":"same"},{"id":"same"}]},"previous":null}'::jsonb)$$,
  'active owner gets the exact stored candidate with a null previous snapshot');
select throws_ok('select * from private.household_persistence_activation', '42501', null,
  'authenticated owner cannot read the private activation table');
select throws_ok($$insert into private.household_persistence_activation(household_id, activated_at)
  select household_id, now() from snapshot_fixtures where label = 'other'$$, '42501', null,
  'authenticated owner cannot add activation markers');
select throws_ok('select * from private.household_prior_budgets', '42501', null,
  'authenticated owner cannot directly read prior budgets');

select tests.authenticate('60000000-0000-0000-0000-000000000002');
select results_eq($$select public.read_household_budget_snapshot(household_id, pg_temp.expected_membership(household_id))
  from snapshot_fixtures where label = 'candidate'$$,
  $$values ('{"revision":7,"document":{"version":3,"transactions":[{"id":"same"},{"id":"same"}]},"previous":null}'::jsonb)$$,
  'active member can read the activated candidate');
select throws_ok($$select public.read_household_budget_snapshot(household_id, pg_temp.expected_membership(household_id))
  from snapshot_fixtures where label = 'other'$$,
  '42501', 'Household budget unavailable', 'one marker leaves another household closed to the same member');
select throws_ok($$select public.read_household_budget_snapshot('61000000-0000-0000-0000-000000000099', null)$$,
  '42501', 'Household budget unavailable', 'missing household gives the same error');
reset role;

select lives_ok($$insert into private.household_persistence_activation(household_id, activated_at)
  select household_id, now() from snapshot_fixtures where label = 'no budget'$$,
  'operator can activate a synthetic space without a budget');
select tests.authenticate('60000000-0000-0000-0000-000000000002');
select throws_ok($$select public.read_household_budget_snapshot(household_id, pg_temp.expected_membership(household_id))
  from snapshot_fixtures where label = 'no budget'$$,
  '42501', 'Household budget unavailable', 'activated space with active member but no budget gives the same error');

select tests.authenticate('60000000-0000-0000-0000-000000000003');
select throws_ok($$select public.read_household_budget_snapshot(household_id, pg_temp.expected_membership(household_id))
  from snapshot_fixtures where label = 'candidate'$$,
  '42501', 'Household budget unavailable', 'stranger gives the same error');

select tests.authenticate('60000000-0000-0000-0000-000000000004');
select throws_ok($$select public.read_household_budget_snapshot(household_id, pg_temp.expected_membership(household_id))
  from snapshot_fixtures where label = 'candidate'$$,
  '42501', 'Household budget unavailable', 'revoked member gives the same error');

select tests.anonymous();
select throws_ok($$select public.read_household_budget_snapshot(household_id, pg_temp.expected_membership(household_id))
  from snapshot_fixtures where label = 'candidate'$$,
  '42501', 'permission denied for function read_household_budget_snapshot', 'anonymous cannot execute the RPC');
set local role authenticated;
select throws_ok($$select public.read_household_budget_snapshot(household_id, pg_temp.expected_membership(household_id))
  from snapshot_fixtures where label = 'candidate'$$,
  '42501', 'Household budget unavailable', 'authenticated caller without a subject gives the same generic error');

set local role service_role;
select throws_ok($$select public.read_household_budget_snapshot(household_id, pg_temp.expected_membership(household_id))
  from snapshot_fixtures where label = 'candidate'$$,
  '42501', 'permission denied for function read_household_budget_snapshot', 'service role cannot execute the RPC');
reset role;

select is(
  (select array_agg(case when acl.grantee = 0 then 'PUBLIC' else pg_get_userbyid(acl.grantee)::text end)
    from pg_proc p cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) acl
    where p.oid = to_regprocedure('public.read_household_budget_snapshot(uuid,uuid)')
      and acl.grantee <> p.proowner and acl.privilege_type = 'EXECUTE'),
  array['authenticated'], 'only authenticated has an execute grant beyond the owner');
select is(
  (select count(*) from pg_class
    where oid in (to_regclass('private.household_persistence_activation'), to_regclass('private.household_prior_budgets'))
      and relrowsecurity),
  2::bigint, 'both private tables enable row-level security');
select is(
  (select count(*) from pg_class c cross join lateral aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) acl
    where c.oid in (to_regclass('private.household_persistence_activation'), to_regclass('private.household_prior_budgets'))
      and acl.grantee <> c.relowner),
  0::bigint, 'neither private table grants privileges beyond its owner');

-- snapshot_previous_pair
select throws_ok($$insert into private.household_prior_budgets(household_id, document, revision)
  select household_id, '[]', 6 from snapshot_fixtures where label = 'candidate'$$,
  '23514', null, 'prior document must be an object');
select throws_ok($$insert into private.household_prior_budgets(household_id, document, revision)
  select household_id, '{}', 0 from snapshot_fixtures where label = 'candidate'$$,
  '23514', null, 'prior revision must be positive');
select throws_ok($$insert into private.household_prior_budgets(household_id, document, revision)
  select household_id, '{}', 1 from snapshot_fixtures where label = 'no budget'$$,
  '23503', null, 'prior row requires an existing budget');
select lives_ok($$insert into private.household_prior_budgets(household_id, document, revision)
  select household_id, '{"version":2,"adults":[{"id":"original-person"}]}', 6 from snapshot_fixtures where label = 'candidate'$$,
  'operator can set a prior snapshot in the synthetic fixture');
select tests.authenticate('60000000-0000-0000-0000-000000000002');
select results_eq($$select public.read_household_budget_snapshot(household_id, pg_temp.expected_membership(household_id))
  from snapshot_fixtures where label = 'candidate'$$,
  $$values ('{"revision":7,"document":{"version":3,"transactions":[{"id":"same"},{"id":"same"}]},
    "previous":{"revision":6,"document":{"version":2,"adults":[{"id":"original-person"}]}}}'::jsonb)$$,
  'active member gets the exact current and previous documents and their revisions');

reset role;
select * from finish();
rollback;
