begin;
create extension if not exists pgtap with schema extensions;
\ir household_helpers.sql
select plan(24);

insert into auth.users(id) values
  ('80000000-0000-0000-0000-000000000001'),
  ('80000000-0000-0000-0000-000000000002'),
  ('80000000-0000-0000-0000-000000000003'),
  ('80000000-0000-0000-0000-000000000004');

insert into public.household_spaces(id, timezone)
values ('81000000-0000-0000-0000-000000000001', 'UTC');
insert into public.household_budgets(household_id, document, revision)
values ('81000000-0000-0000-0000-000000000001', '{"version":3}', 7);

insert into public.household_memberships(id, household_id, user_id, role, adult_id, revoked_at) values
  ('82000000-0000-0000-0000-000000000001', '81000000-0000-0000-0000-000000000001',
    '80000000-0000-0000-0000-000000000001', 'owner', 'zoe', null),
  ('82000000-0000-0000-0000-000000000002', '81000000-0000-0000-0000-000000000001',
    '80000000-0000-0000-0000-000000000002', 'member', 'ada', null),
  ('82000000-0000-0000-0000-000000000003', '81000000-0000-0000-0000-000000000001',
    '80000000-0000-0000-0000-000000000002', 'member', 'ada', now()),
  ('82000000-0000-0000-0000-000000000004', '81000000-0000-0000-0000-000000000001',
    '80000000-0000-0000-0000-000000000004', 'member', null, null);

select has_table('private', 'household_budget_assignments', 'routing assignments use private storage');
select has_function('public', 'get_household_budget_route', array[]::text[], 'route RPC exists');
select hasnt_function('public', 'read_household_budget_snapshot', array['uuid'], 'unbound read signature is gone');
select hasnt_function('public', 'save_household_budget', array['uuid','integer','uuid','jsonb'], 'unbound save signature is gone');

select tests.authenticate('80000000-0000-0000-0000-000000000001');
select is(public.get_household_budget_route(), '{"kind":"personal"}'::jsonb, 'unassigned owner uses personal routing');
select throws_ok('select * from public.household_budgets', '42501', null, 'candidate is private before activation');
reset role;

insert into private.household_budget_assignments(user_id, household_id) values
  ('80000000-0000-0000-0000-000000000001', '81000000-0000-0000-0000-000000000001'),
  ('80000000-0000-0000-0000-000000000002', '81000000-0000-0000-0000-000000000001'),
  ('80000000-0000-0000-0000-000000000004', '81000000-0000-0000-0000-000000000001');

select tests.authenticate('80000000-0000-0000-0000-000000000001');
select is(public.get_household_budget_route(), '{"kind":"personal"}'::jsonb, 'provisioning leaves routing inactive');
select throws_ok('select * from private.household_budget_assignments', '42501', null, 'caller cannot read assignments');
select throws_ok('update private.household_budget_assignments set active = true', '42501', null,
  'caller cannot activate an assignment');
reset role;

update private.household_budget_assignments set active = true;
select tests.authenticate('80000000-0000-0000-0000-000000000001');
select is(public.get_household_budget_route(), '{"kind":"unavailable"}'::jsonb, 'active assignment needs household activation');
reset role;

insert into private.household_persistence_activation(household_id, activated_at)
values ('81000000-0000-0000-0000-000000000001', now());

select tests.authenticate('80000000-0000-0000-0000-000000000001');
select is(public.get_household_budget_route(), '{
  "kind":"shared","household_id":"81000000-0000-0000-0000-000000000001",
  "membership_id":"82000000-0000-0000-0000-000000000001","adult_id":"zoe",
  "active_adult_ids":["ada","zoe"],"protected_adult_ids":["ada","zoe"]
}'::jsonb, 'owner route contains only caller identity and sorted distinct adult IDs');
select throws_ok('select * from public.household_budgets', '42501', null, 'candidate stays private after activation');

select tests.authenticate('80000000-0000-0000-0000-000000000002');
select is(public.get_household_budget_route(), '{
  "kind":"shared","household_id":"81000000-0000-0000-0000-000000000001",
  "membership_id":"82000000-0000-0000-0000-000000000002","adult_id":"ada",
  "active_adult_ids":["ada","zoe"],"protected_adult_ids":["ada","zoe"]
}'::jsonb, 'second member receives the current incarnation and their own adult ID');
select throws_ok($$select public.read_household_budget_snapshot('81000000-0000-0000-0000-000000000001',
  '82000000-0000-0000-0000-000000000003')$$, '42501', 'Household budget unavailable', 'stale incarnation cannot read');
select throws_ok($$select public.read_household_budget_snapshot('81000000-0000-0000-0000-000000000001', null)$$,
  '42501', 'Household budget unavailable', 'null incarnation cannot read');
select throws_ok($$select public.save_household_budget('81000000-0000-0000-0000-000000000001',
  '82000000-0000-0000-0000-000000000003', 7, null, null)$$, '42501', 'Household budget unavailable',
  'stale incarnation cannot save');
select throws_ok($$select public.save_household_budget('81000000-0000-0000-0000-000000000001', null, 7, null, null)$$,
  '42501', 'Household budget unavailable', 'null incarnation cannot save');

select tests.authenticate('80000000-0000-0000-0000-000000000004');
select is(public.get_household_budget_route(), '{"kind":"unavailable"}'::jsonb, 'active assignment needs a linked member');

select tests.authenticate('80000000-0000-0000-0000-000000000003');
select is(public.get_household_budget_route(), '{"kind":"personal"}'::jsonb, 'outsider gets no routing data');
select throws_ok($$select public.read_household_budget_snapshot('81000000-0000-0000-0000-000000000001',
  '82000000-0000-0000-0000-000000000001')$$, '42501', 'Household budget unavailable',
  'outsider cannot borrow a live membership ID');

select tests.authenticate('80000000-0000-0000-0000-000000000001');
select public.revoke_household_membership('82000000-0000-0000-0000-000000000002');
select is(public.get_household_budget_route(), '{
  "kind":"shared","household_id":"81000000-0000-0000-0000-000000000001",
  "membership_id":"82000000-0000-0000-0000-000000000001","adult_id":"zoe",
  "active_adult_ids":["zoe"],"protected_adult_ids":["ada","zoe"]
}'::jsonb, 'revocation removes the adult from the roster and keeps the link protected');

select tests.authenticate('80000000-0000-0000-0000-000000000002');
select is(public.get_household_budget_route(), '{"kind":"unavailable"}'::jsonb, 'revocation keeps shared routing assigned');
select tests.anonymous();
select throws_ok('select public.get_household_budget_route()', '42501', null, 'anonymous cannot execute the route RPC');
set local role authenticated;
select is(public.get_household_budget_route(), '{"kind":"unavailable"}'::jsonb, 'a missing subject does not resolve to personal');

reset role;
select * from finish();
rollback;
