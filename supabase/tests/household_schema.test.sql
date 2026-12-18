begin;
create extension if not exists pgtap with schema extensions;
\ir household_helpers.sql
select plan(102);
insert into auth.users(id) values ('10000000-0000-0000-0000-000000000001'), ('10000000-0000-0000-0000-000000000002');
select tests.authenticate('10000000-0000-0000-0000-000000000001');
select is(current_user::text, 'authenticated', 'real authenticated role');
insert into public.budgets(user_id, document) values (auth.uid(), '{"synthetic":true}');
insert into public.households(user_id, document) values (auth.uid(), '{"synthetic":true}');
select is((select count(*) from public.budgets), 1::bigint, 'owner sees budget');
select tests.authenticate('10000000-0000-0000-0000-000000000002');
select is((select count(*) from public.budgets), 0::bigint, 'other user cannot read budget');
with changed as (update public.budgets set revision = 2 returning *) select is(count(*), 0::bigint, 'other user cannot update budget') from changed;
select is((select count(*) from public.households), 0::bigint, 'other user cannot read legacy household');
with changed as (update public.households set revision = 2 returning *) select is(count(*), 0::bigint, 'other user cannot update legacy household') from changed;
select tests.anonymous();
select is(current_user::text, 'anon', 'real anonymous role');
select is(auth.uid(), null::uuid, 'anonymous has no subject');
reset role;

-- Shared storage fixtures are seeded by the test operator.
insert into auth.users(id, email) values
  ('20000000-0000-0000-0000-000000000001', 'owner@example.test'),
  ('20000000-0000-0000-0000-000000000002', 'member@example.test'),
  ('20000000-0000-0000-0000-000000000003', 'other-owner@example.test'),
  ('20000000-0000-0000-0000-000000000004', 'former-member@example.test'),
  ('20000000-0000-0000-0000-000000000005', 'outsider@example.test');

insert into public.household_spaces(id, timezone) values
  ('30000000-0000-0000-0000-000000000001', 'Europe/London'),
  ('30000000-0000-0000-0000-000000000002', 'Europe/London');
insert into public.household_budgets(household_id, document, revision) values
  ('30000000-0000-0000-0000-000000000001', '{"version":1,"adults":[{"id":"linked-adult"},{"id":"unlinked-adult"}]}', 4),
  ('30000000-0000-0000-0000-000000000002', '{"version":2}', 2);
insert into public.household_memberships(id, household_id, user_id, role, adult_id, revoked_at) values
  ('40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'owner', null, null),
  ('40000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', 'member', 'linked-adult', null),
  ('40000000-0000-0000-0000-000000000003', '30000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000003', 'owner', 'linked-adult', null),
  ('40000000-0000-0000-0000-000000000004', '30000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000004', 'owner', 'linked-adult', now()),
  ('40000000-0000-0000-0000-000000000005', '30000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000004', 'member', 'linked-adult', now());

select throws_ok($$update public.household_budgets set document = '[]'$$,
  '23514', null, 'budget document must be an object');
select throws_ok($$update public.household_budgets set revision = 0$$,
  '23514', null, 'budget revision must be positive');
select throws_ok($$update public.household_memberships set role = 'admin'$$,
  '23514', null, 'membership role must be owner or member');
select throws_ok($$insert into public.household_spaces(timezone) values ('Mars/Olympus')$$,
  '23514', null, 'household creation rejects unknown timezones');
select throws_ok($$update public.household_spaces set timezone = 'Mars/Olympus'$$,
  '23514', null, 'household updates reject unknown timezones');
select throws_ok($$
  insert into public.household_memberships(household_id, user_id, role)
  values ('30000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', 'member')
$$, '23505', null, 'same user cannot have two active memberships in one household');
select throws_ok($$
  insert into public.household_memberships(household_id, user_id, role, adult_id)
  values ('30000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000005', 'member', 'linked-adult')
$$, '23505', null, 'same adult cannot have two active links in one household');
select is((select count(*) from public.household_memberships where revoked_at is not null),
  2::bigint, 'multiple revoked incarnations may share a user and adult');
select is((select adult_id from public.household_memberships where id = '40000000-0000-0000-0000-000000000001'),
  null::text, 'owner membership accepts a null adult link');
select is((select document #>> '{adults,1,id}' from public.household_budgets
  where household_id = '30000000-0000-0000-0000-000000000001'),
  'unlinked-adult', 'budget preserves unlinked adult records');
select throws_ok($$update public.household_memberships set id = gen_random_uuid()$$,
  '23514', null, 'membership incarnation ID cannot be changed');
select throws_ok($$delete from auth.users where id = '20000000-0000-0000-0000-000000000001'$$,
  '23503', null, 'auth-user deletion is restricted by an active membership');
select throws_ok($$delete from auth.users where id = '20000000-0000-0000-0000-000000000004'$$,
  '23503', null, 'auth-user deletion is restricted by membership history');
select is((select count(*) from public.household_budgets), 2::bigint,
  'restricted deletion preserves household finances');

select is(
  (select count(*) from pg_class where oid in ('public.household_spaces'::regclass,
    'public.household_budgets'::regclass, 'public.household_memberships'::regclass) and relrowsecurity),
  3::bigint, 'all shared tables enable row-level security');
select is(
  (select array_agg(format('%s %s %s', tablename, cmd, roles) order by tablename) from pg_policies
    where schemaname = 'public' and tablename in ('household_spaces', 'household_budgets', 'household_memberships')),
  array['household_budgets SELECT {authenticated}', 'household_memberships SELECT {authenticated}',
    'household_spaces SELECT {authenticated}'],
  'each shared table has only an authenticated read policy');
select is(
  (select count(*) from information_schema.columns
    where table_schema = 'public' and table_name = 'household_memberships' and column_name like '%email%'),
  0::bigint, 'membership rows do not expose email addresses');
select is(
  (select count(*) from pg_proc p cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) acl
    where p.oid in ('private.is_household_member(uuid)'::regprocedure, 'private.is_household_owner(uuid)'::regprocedure,
      'private.validate_household_timezone()'::regprocedure, 'private.prevent_membership_id_change()'::regprocedure)
      and acl.grantee = 0 and acl.privilege_type = 'EXECUTE'),
  0::bigint, 'no foundation private functions retain PostgreSQL default PUBLIC execution');
select ok(not has_schema_privilege('anon', 'private', 'USAGE'), 'anon has no private schema access');
select ok(not has_function_privilege('anon', 'private.is_household_member(uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'private.is_household_owner(uuid)', 'EXECUTE'),
  'anon has no helper execution grants');

create function tests.check_household_reads(expected_household uuid, expected_memberships bigint, label text)
returns setof text language sql as $$
  select is((select array_agg(id) from public.household_spaces),
    case when expected_household is not null then array[expected_household] end, label || ' sees expected spaces')
  union all
  select is((select array_agg(household_id) from public.household_budgets),
    case when expected_household is not null then array[expected_household] end, label || ' sees expected budgets')
  union all
  select is((select count(*) from public.household_memberships
    where household_id is not distinct from expected_household),
    expected_memberships, label || ' sees expected memberships')
  union all
  select is((select count(*) from public.household_memberships
    where household_id is distinct from expected_household), 0::bigint, label || ' sees no other memberships');
$$;

create function tests.check_household_writes_denied(label text)
returns setof text language sql as $$
  select throws_ok(statement, '42501', null, label || ' cannot ' || operation || ' ' || table_name)
  from (values ('household_spaces', 'timezone'), ('household_budgets', 'revision'), ('household_memberships', 'role'))
    as tables(table_name, column_name)
  cross join lateral (values
    ('insert into', format('insert into public.%I default values', table_name)),
    ('update', format('update public.%I set %I = %I', table_name, column_name, column_name)),
    ('delete from', format('delete from public.%I', table_name))
  ) as statements(operation, statement);
$$;

select tests.authenticate('20000000-0000-0000-0000-000000000001');
select is(current_user::text, 'authenticated', 'shared owner uses authenticated role');
select * from tests.check_household_reads('30000000-0000-0000-0000-000000000001', 4, 'owner');
select * from tests.check_household_writes_denied('owner');
select is((select document ->> 'version' from public.household_budgets), '1', 'owner reads the original document version');
select is((select revision from public.household_budgets), 4, 'owner reads the stored revision');
select ok(private.is_household_member('30000000-0000-0000-0000-000000000001'), 'owner has active membership');
select ok(private.is_household_owner('30000000-0000-0000-0000-000000000001'), 'owner helper recognises active ownership');
select is(private.is_household_member('30000000-0000-0000-0000-000000000002'), false,
  'membership helper denies another household');
select is(private.is_household_owner('30000000-0000-0000-0000-000000000002'), false,
  'ownership helper denies another household');

select tests.authenticate('20000000-0000-0000-0000-000000000002');
select * from tests.check_household_reads('30000000-0000-0000-0000-000000000001', 4, 'member');
select * from tests.check_household_writes_denied('member');
select ok(private.is_household_member('30000000-0000-0000-0000-000000000001'), 'member helper recognises active membership');
select is(private.is_household_owner('30000000-0000-0000-0000-000000000001'), false, 'member has no owner authority');

select tests.authenticate('20000000-0000-0000-0000-000000000003');
select * from tests.check_household_reads('30000000-0000-0000-0000-000000000002', 1, 'other owner');

select tests.authenticate('20000000-0000-0000-0000-000000000004');
select * from tests.check_household_reads(null, 0, 'former member');
select is(private.is_household_member('30000000-0000-0000-0000-000000000001'), false, 'revoked membership grants no access');
select is(private.is_household_owner('30000000-0000-0000-0000-000000000001'), false, 'revoked ownership grants no authority');

select tests.authenticate('20000000-0000-0000-0000-000000000005');
select * from tests.check_household_reads(null, 0, 'outsider');
select * from tests.check_household_writes_denied('outsider');

select tests.anonymous();
select is(current_user::text, 'anon', 'shared anonymous caller uses anon role');
select * from tests.check_household_reads(null, 0, 'anon');
select * from tests.check_household_writes_denied('anon');
select throws_ok($$select private.is_household_member('30000000-0000-0000-0000-000000000001')$$,
  '42501', null, 'anon cannot directly call membership helper');
select throws_ok($$select private.is_household_owner('30000000-0000-0000-0000-000000000001')$$,
  '42501', null, 'anon cannot directly call ownership helper');

reset role;
select * from finish();
rollback;
