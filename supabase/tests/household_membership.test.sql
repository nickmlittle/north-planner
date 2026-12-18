begin;
create extension if not exists pgtap with schema extensions;
\ir household_helpers.sql
select plan(47);

select ok((select relrowsecurity from pg_class where oid = 'private.household_membership_audit'::regclass),
  'audit table has row level security enabled');

create function tests.fixture(id integer) returns uuid language sql immutable as $$
  select ('74000000-0000-0000-0000-' || lpad(id::text, 12, '0'))::uuid
$$;

insert into auth.users (id) select tests.fixture(i) from generate_series(1, 4) i;
insert into public.household_spaces (id, timezone)
  select tests.fixture(i), 'UTC' from generate_series(11, 13) i;
create temporary table original_budget as
  select '{"version":3,"household":{"name":"Fixture","adults":[{"id":"adult-a","name":"A"},{"id":"adult-b","name":"B"},{"id":"adult-c","name":"C"}]},"workflow":{"setupComplete":false},"budget":{}}'::jsonb as document;
insert into public.household_budgets (household_id, document, revision) values
  (tests.fixture(11), (select document from original_budget), 31),
  (tests.fixture(12), '{"version":3,"household":{"adults":[{"id":"adult-d","name":"D"}]}}', 32),
  (tests.fixture(13), '{}', 33);
insert into public.household_memberships (id, household_id, user_id, role, adult_id) values
  (tests.fixture(21), tests.fixture(11), tests.fixture(1), 'owner', 'adult-a'),
  (tests.fixture(22), tests.fixture(11), tests.fixture(2), 'member', null),
  (tests.fixture(23), tests.fixture(11), tests.fixture(3), 'member', null),
  (tests.fixture(24), tests.fixture(12), tests.fixture(4), 'owner', null),
  (tests.fixture(25), tests.fixture(13), tests.fixture(3), 'owner', null);

select tests.anonymous();
select throws_ok($$select public.set_household_member_role(tests.fixture(22), 'member', 'owner')$$,
  '42501', null, 'anonymous callers cannot change roles');
select throws_ok($$select public.revoke_household_membership(tests.fixture(22))$$,
  '42501', null, 'anonymous callers cannot revoke');
select throws_ok($$select public.confirm_household_adult_link(tests.fixture(11), 'adult-b')$$,
  '42501', null, 'anonymous callers cannot confirm links');
reset role;
set local role service_role;
select throws_ok($$select public.revoke_household_membership('74000000-0000-0000-0000-000000000022')$$,
  '42501', null, 'the client RPC is unavailable to service_role');
reset role;

select tests.authenticate(tests.fixture(2));
select throws_ok($$select public.set_household_member_role(tests.fixture(22), 'member', 'owner')$$,
  '42501', 'Household membership unavailable', 'a member cannot promote themselves');
select throws_ok($$select public.set_household_member_role(tests.fixture(23), 'member', 'owner')$$,
  '42501', 'Household membership unavailable', 'a member cannot promote someone else');
select throws_ok($$select public.set_household_member_role(tests.fixture(21), 'owner', 'member')$$,
  '42501', 'Household membership unavailable', 'a member cannot demote the owner');
select throws_ok($$select public.revoke_household_membership(tests.fixture(23))$$,
  '42501', 'Household membership unavailable', 'a member cannot revoke someone else');
select throws_ok($$select public.confirm_household_adult_link(tests.fixture(12), 'adult-d')$$,
  '42501', 'Household membership unavailable', 'a member cannot link in another household');
select throws_ok($$select public.confirm_household_adult_link(tests.fixture(11), 'missing-adult')$$,
  '22023', 'Household adult link unavailable', 'unknown adult rejected');
select throws_ok($$select public.confirm_household_adult_link(tests.fixture(11), 'adult-a')$$,
  '22023', 'Household adult link unavailable', 'occupied adult rejected');
select lives_ok($$select public.confirm_household_adult_link(tests.fixture(11), 'adult-b')$$,
  'a member can confirm their own link');
select is((select adult_id from public.household_memberships where id = tests.fixture(22)), 'adult-b',
  'the authenticated member receives the link');
select throws_ok($$select public.confirm_household_adult_link(tests.fixture(11), 'adult-c')$$,
  '22023', 'Household adult link unavailable', 'an active link cannot be reassigned');
select throws_ok($$select public.confirm_household_adult_link(tests.fixture(11), 'adult-b', tests.fixture(1))$$,
  '42883', null, 'link confirmation has no caller override');
select throws_ok('select * from private.household_membership_audit',
  '42501', null, 'members cannot inspect private audit records');
reset role;

select tests.authenticate(tests.fixture(3));
select throws_ok($$select public.confirm_household_adult_link(tests.fixture(13), 'adult-x')$$,
  '22023', 'Household adult data requires migration or recovery', 'empty legacy document requires recovery');
reset role;

create temporary table malformed (description text, document jsonb);
insert into malformed values
  ('v2 document', '{"version":2,"household":{"name":"Fixture","adults":[{"id":"adult-x","name":"X"}]}}'),
  ('top-level array', '{"version":3,"adults":[{"id":"adult-x","name":"X"}]}'),
  ('non-array adults', '{"version":3,"household":{"name":"Fixture","adults":false}}'),
  ('duplicate IDs', '{"version":3,"household":{"name":"Fixture","adults":[{"id":"adult-x","name":"X"},{"id":"adult-x","name":"X"}]}}'),
  ('non-string ID', '{"version":3,"household":{"name":"Fixture","adults":[{"id":"adult-x","name":"X"},{"id":3,"name":"Y"}]}}'),
  ('missing name', '{"version":3,"household":{"name":"Fixture","adults":[{"id":"adult-x"}]}}'),
  ('null entry', '{"version":3,"household":{"name":"Fixture","adults":[{"id":"adult-x","name":"X"},null]}}');
create function tests.check_unreliable_adults(description text, document jsonb)
returns text language plpgsql as $$
declare
  result text;
begin
  update public.household_budgets as b set document = $2 where b.household_id = tests.fixture(13);
  perform tests.authenticate(tests.fixture(3));
  select throws_ok($query$select public.confirm_household_adult_link(tests.fixture(13), 'adult-x')$query$,
    '22023', 'Household adult data requires migration or recovery', $1 || ' requires recovery') into result;
  reset role;
  return result;
end;
$$;
select tests.check_unreliable_adults(description, document) from malformed;

select tests.authenticate(tests.fixture(1));
select throws_ok($$select public.set_household_member_role(tests.fixture(21), 'owner', 'member')$$,
  '23514', 'Household requires an active owner', 'final owner cannot demote themselves');
select throws_ok($$select public.revoke_household_membership(tests.fixture(21))$$,
  '23514', 'Household requires an active owner', 'final owner cannot leave');
select throws_ok($$select public.set_household_member_role(tests.fixture(22), 'owner', 'member')$$,
  '22023', 'Household membership role changed', 'stale expected role rejected');
select throws_ok($$select public.set_household_member_role(tests.fixture(22), 'member', null)$$,
  '22023', 'Invalid household membership role', 'null role rejected');
select lives_ok($$select public.set_household_member_role(tests.fixture(22), 'member', 'owner')$$,
  'owner can promote an active member');
select lives_ok($$select public.set_household_member_role(tests.fixture(22), 'owner', 'member')$$,
  'owner can demote another owner');
select lives_ok($$select public.revoke_household_membership(tests.fixture(22))$$,
  'owner can revoke an active membership');
select lives_ok($$select public.revoke_household_membership(tests.fixture(22))$$,
  'owner can retry an already completed revocation');
select throws_ok($$select public.revoke_household_membership(tests.fixture(24))$$,
  '42501', 'Household membership unavailable', 'another household membership has the generic error');
select throws_ok($$select public.revoke_household_membership(tests.fixture(99))$$,
  '42501', 'Household membership unavailable', 'an unknown membership has the same error');
reset role;

select tests.authenticate(tests.fixture(2));
select is((select count(*) from public.household_budgets where household_id = tests.fixture(11)), 0::bigint,
  'revoked member loses budget access');
select is((select count(*) from public.household_memberships where household_id = tests.fixture(11)), 0::bigint,
  'revoked member loses membership access');
select throws_ok($$select public.set_household_member_role(tests.fixture(23), 'member', 'owner')$$,
  '42501', 'Household membership unavailable', 'revoked member cannot change roles');
select throws_ok($$select public.revoke_household_membership(tests.fixture(23))$$,
  '42501', 'Household membership unavailable', 'revoked member cannot revoke others');
select throws_ok($$select public.confirm_household_adult_link(tests.fixture(11), 'adult-c')$$,
  '42501', 'Household membership unavailable', 'revoked member cannot pick another link');
reset role;

select tests.authenticate(tests.fixture(3));
select lives_ok($$select public.revoke_household_membership(tests.fixture(23))$$,
  'a member can leave');
select throws_ok($$select public.revoke_household_membership(tests.fixture(23))$$,
  '42501', 'Household membership unavailable', 'former member retry has the generic error');
reset role;

select throws_ok($$delete from auth.users where id = tests.fixture(1)$$, '23503', null,
  'privileged deletion is blocked while the account has membership history');
select results_eq($$select document, revision from public.household_budgets where household_id = tests.fixture(11)$$,
  $$select document, 31 from original_budget$$, 'role, link, revoke and account-delete attempts preserve budget JSON and revision');
select is((select adult_id from public.household_memberships where id = tests.fixture(22)), 'adult-b',
  'revocation preserves the historical adult link');
select results_eq(
  $$select action, actor_user_id, membership_id, household_id from private.household_membership_audit order by id$$,
  $$values
    ('adult_link_confirmed', tests.fixture(2), tests.fixture(22), tests.fixture(11)),
    ('role_changed', tests.fixture(1), tests.fixture(22), tests.fixture(11)),
    ('role_changed', tests.fixture(1), tests.fixture(22), tests.fixture(11)),
    ('revoked', tests.fixture(1), tests.fixture(22), tests.fixture(11)),
    ('revoked', tests.fixture(3), tests.fixture(23), tests.fixture(11))$$,
  'only successful changes are audited with actor and target');
select ok((select bool_and(occurred_at is not null) from private.household_membership_audit),
  'audit records include server time');

select * from finish();
rollback;
