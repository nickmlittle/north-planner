begin;
create extension if not exists pgtap with schema extensions;
\ir household_helpers.sql
select plan(56);

create temporary table backfill_fixtures (
  user_id uuid primary key,
  source_table text not null,
  revision integer not null,
  document jsonb not null
);
insert into backfill_fixtures values
  ('50000000-0000-0000-0000-000000000001', 'budgets', 2, '{"version":1,"adults":[{"id":"original-person"}]}'),
  ('50000000-0000-0000-0000-000000000002', 'households', 3, '{"version":2,"adults":[]}'),
  ('50000000-0000-0000-0000-000000000003', 'budgets', 4, '{"version":3,"transactions":[{"id":"duplicate"},{"id":"duplicate","pence":520}]}'),
  ('50000000-0000-0000-0000-000000000004', 'budgets', 5, '{"version":"corrupt","adults":false}'),
  ('50000000-0000-0000-0000-000000000005', 'budgets', 6, '{}');

insert into auth.users (id) select user_id from backfill_fixtures;
insert into auth.users (id) values
  ('50000000-0000-0000-0000-000000000006'),
  ('50000000-0000-0000-0000-000000000007');
insert into public.budgets (user_id, revision, document)
  select user_id, revision, document from backfill_fixtures where source_table = 'budgets';
insert into public.households (user_id, revision, document)
  select user_id, revision, document from backfill_fixtures where source_table = 'households';
insert into public.households (user_id, revision, document) values
  ('50000000-0000-0000-0000-000000000003', 20, '{"version":2,"different":true}');
insert into public.budgets (user_id, revision, document) values
  ('50000000-0000-0000-0000-000000000007', 1, '{}');

select has_function('private', 'backfill_household',
  array['text', 'uuid', 'integer', 'jsonb', 'text'], 'explicit backfill operation exists');
select has_function('private', 'household_backfill_drift', array[]::name[], 'drift operation exists');
select has_table('private', 'household_backfill_sources', 'private source map exists');
select throws_ok($$select private.backfill_household('public.budgets', '50000000-0000-0000-0000-000000000003', 4,
  '{"version":3,"transactions":[{"id":"duplicate"},{"id":"duplicate","pence":520}]}', 'Europe/London')$$,
  '22023', 'Unknown household backfill source', 'only bare, allowlisted source names are accepted');
select throws_ok($$select private.backfill_household(null, '50000000-0000-0000-0000-000000000003', 20,
  '{"version":2,"different":true}', 'Europe/London')$$,
  '22023', 'Unknown household backfill source', 'dual-source account requires an explicit choice');
select throws_ok($$select private.backfill_household('budgets', '50000000-0000-0000-0000-000000000003', 20,
  '{"version":2,"different":true}', 'Europe/London')$$,
  '22023', 'Household backfill source changed', 'backfill does not fall back to the other source');
select throws_ok($$select private.backfill_household('budgets', '50000000-0000-0000-0000-000000000005', 7, '{}', 'Europe/London')$$,
  '22023', 'Household backfill source changed', 'wrong revision rejects before copying');
select throws_ok($$select private.backfill_household('budgets', '50000000-0000-0000-0000-000000000005', 6, '{"other":true}', 'Europe/London')$$,
  '22023', 'Household backfill source changed', 'wrong document rejects before copying');
select throws_ok($$select private.backfill_household('budgets', '50000000-0000-0000-0000-000000000008', 1, '{}', 'Europe/London')$$,
  '22023', 'Household backfill account does not exist', 'missing auth account rejects');
select throws_ok($$select private.backfill_household('budgets', '50000000-0000-0000-0000-000000000006', 1, '{}', 'Europe/London')$$,
  '22023', 'Household backfill source does not exist', 'missing chosen source rejects');
select throws_ok($$select private.backfill_household('budgets', '50000000-0000-0000-0000-000000000005', 6, '{}', 'Mars/Olympus')$$,
  '23514', 'Unknown household timezone', 'invalid timezone rejects');

-- Force a failure at the final write, after the new space, budget and owner exist.
create function tests.reject_backfill_map() returns trigger language plpgsql as $$
begin
  raise exception 'Synthetic mapping failure';
end;
$$;
create trigger reject_backfill_map before insert on private.household_backfill_sources
  for each row execute function tests.reject_backfill_map();
select throws_ok($$select private.backfill_household('budgets', '50000000-0000-0000-0000-000000000005', 6, '{}', 'Europe/London')$$,
  'P0001', 'Synthetic mapping failure', 'failure at the final write aborts backfill');
drop trigger reject_backfill_map on private.household_backfill_sources;
select is((select count(*) from public.household_spaces), 0::bigint, 'failed copies leave no spaces');
select is((select count(*) from public.household_budgets), 0::bigint, 'failed copies leave no budgets');
select is((select count(*) from public.household_memberships), 0::bigint, 'failed copies leave no memberships');
select is((select count(*) from private.household_backfill_sources), 0::bigint, 'failed copies leave no mappings');

grant select on backfill_fixtures to service_role;
set local role service_role;
select is(current_user::text, 'service_role', 'backfill runs as the real service role');
select ok(private.backfill_household(source_table, user_id, revision, document, 'Europe/London') is not null,
  'explicit source copied for fixture ' || user_id) from backfill_fixtures order by user_id;
select is((select count(*) from private.household_backfill_drift() where not drifted), 5::bigint, 'all chosen sources initially match');
select throws_ok('select * from private.household_backfill_sources', '42501', null,
  'service role can invoke operations without direct access to stored provenance');
reset role;

select results_eq(
  $$select s.source_user_id, s.source_table, s.source_revision, s.source_document
    from private.household_backfill_sources s order by s.source_user_id$$,
  $$select user_id, source_table, revision, document from backfill_fixtures order by user_id$$,
  'records the chosen source and exact revision and JSON for every fixture');
select results_eq(
  $$select s.source_user_id, b.revision, b.document from private.household_backfill_sources s
    join public.household_budgets b using (household_id) order by s.source_user_id$$,
  $$select user_id, revision, document from backfill_fixtures order by user_id$$,
  'candidate budgets preserve v1, v2, v3, duplicate IDs, malformed contents and empty objects');
select is(
  (select count(*) from private.household_backfill_sources s
    join public.household_spaces h on h.id = s.household_id
    where s.timezone = 'Europe/London' and h.timezone = s.timezone and s.migrated_at is not null),
  5::bigint, 'provenance records timezone and migration time');
select is(
  (select count(*) from private.household_backfill_sources s
    join public.household_memberships m on m.household_id = s.household_id and s.source_user_id = m.user_id
    where m.role = 'owner' and m.adult_id is null and m.revoked_at is null),
  5::bigint, 'each candidate has an active owner with no inferred adult link');
select is((select document from public.households where user_id = '50000000-0000-0000-0000-000000000003'),
  '{"version":2,"different":true}'::jsonb, 'the unchosen source remains intact');
select results_eq(
  $$select user_id, revision, document from public.budgets join backfill_fixtures using (user_id, revision, document)
    where source_table = 'budgets' order by user_id$$,
  $$select user_id, revision, document from backfill_fixtures where source_table = 'budgets' order by user_id$$,
  'chosen budgets remain intact');
select is((select document from public.households where user_id = '50000000-0000-0000-0000-000000000002'),
  '{"version":2,"adults":[]}'::jsonb, 'chosen legacy household remains intact');
select is(private.backfill_household('budgets', '50000000-0000-0000-0000-000000000005', 6, '{}', 'Europe/London'),
  (select household_id from private.household_backfill_sources where source_user_id = '50000000-0000-0000-0000-000000000005'),
  'identical retry returns the original household');
select is((select count(*) from public.household_spaces), 5::bigint, 'retry does not create another household');
select is((select count(*) from public.household_memberships), 5::bigint, 'retry does not create another owner');
select throws_ok($$select private.backfill_household('budgets', '50000000-0000-0000-0000-000000000005', 6, '{}', 'UTC')$$,
  '22023', 'Household backfill already recorded with different inputs', 'different timezone cannot change provenance');
select throws_ok($$select private.backfill_household('households', '50000000-0000-0000-0000-000000000003', 20, '{"version":2,"different":true}', 'Europe/London')$$,
  '22023', 'Household backfill already recorded with different inputs', 'second source cannot create a competing household');
select throws_ok(
  $$with new_space as (insert into public.household_spaces(timezone) values ('UTC') returning id)
    insert into private.household_backfill_sources
    (source_table, source_user_id, source_document, source_revision, household_id, timezone)
    select 'budgets', '50000000-0000-0000-0000-000000000002', '{}', 1, id, 'UTC' from new_space$$,
  '23505', null, 'database constraint rejects a second mapping for the same user');

select tests.authenticate('50000000-0000-0000-0000-000000000003');
select throws_ok('select * from public.household_budgets', '42501', null, 'ordinary owner cannot read the candidate budget');
select throws_ok('select * from private.household_backfill_sources', '42501', null, 'ordinary owner cannot read the private map');
select throws_ok($$select private.backfill_household('budgets', '50000000-0000-0000-0000-000000000003', 4, '{}', 'Europe/London')$$,
  '42501', null, 'ordinary owner cannot invoke backfill');
select throws_ok('select * from private.household_backfill_drift()', '42501', null, 'ordinary owner cannot inspect drift');
with changed as (
  update public.households set revision = 21 where user_id = auth.uid() returning revision
) select is((select revision from changed), 21, 'authenticated client can still change the unchosen source');
reset role;
select is((select drifted from private.household_backfill_drift() where source_user_id = '50000000-0000-0000-0000-000000000003'),
  false, 'changing the unchosen source does not affect drift');

select tests.authenticate('50000000-0000-0000-0000-000000000003');
with changed as (
  update public.budgets set revision = 5 where user_id = auth.uid() and revision = 4 returning revision
) select is((select revision from changed), 5, 'authenticated client can still change the chosen source revision');
reset role;
select is((select drifted from private.household_backfill_drift() where source_user_id = '50000000-0000-0000-0000-000000000003'),
  true, 'revision-only change is drift');
select throws_ok($$select private.backfill_household('budgets', '50000000-0000-0000-0000-000000000003', 4,
  '{"version":3,"transactions":[{"id":"duplicate"},{"id":"duplicate","pence":520}]}', 'Europe/London')$$,
  '22023', 'Household backfill source changed', 'old inputs cannot retry a drifted source');
select throws_ok($$select private.backfill_household('budgets', '50000000-0000-0000-0000-000000000003', 5,
  '{"version":3,"transactions":[{"id":"duplicate"},{"id":"duplicate","pence":520}]}', 'Europe/London')$$,
  '22023', 'Household backfill already recorded with different inputs', 'new source inputs cannot overwrite a candidate');
select tests.authenticate('50000000-0000-0000-0000-000000000002');
with changed as (
  update public.households set document = '{"version":2,"adults":[{"id":"new"}]}' where user_id = auth.uid()
  returning document
) select is((select document from changed), '{"version":2,"adults":[{"id":"new"}]}'::jsonb,
  'authenticated legacy client can still change the chosen source document');
reset role;
select is((select drifted from private.household_backfill_drift() where source_user_id = '50000000-0000-0000-0000-000000000002'),
  true, 'document-only change is drift');
delete from public.budgets where user_id = '50000000-0000-0000-0000-000000000005';
select is((select drifted from private.household_backfill_drift() where source_user_id = '50000000-0000-0000-0000-000000000005'),
  true, 'a deleted source row is drift');
select results_eq(
  $$select s.source_user_id, b.revision, b.document from private.household_backfill_sources s
    join public.household_budgets b using (household_id) order by s.source_user_id$$,
  $$select user_id, revision, document from backfill_fixtures order by user_id$$,
  'drift and retries leave the candidate revisions and documents intact');
select is((select count(*) from private.household_backfill_drift() where drifted), 3::bigint, 'only the three changed sources have drift');
select is((select count(*) from public.household_memberships where user_id = '50000000-0000-0000-0000-000000000007'),
  0::bigint, 'accounts without an explicit request were never copied');
select tests.anonymous();
select throws_ok('select * from private.household_backfill_drift()', '42501', null, 'anon cannot inspect drift');
select throws_ok($$select private.backfill_household('budgets', '50000000-0000-0000-0000-000000000005', 6, '{}', 'Europe/London')$$,
  '42501', null, 'anon cannot invoke backfill');
reset role;
select ok(not has_function_privilege('authenticated', 'private.backfill_household(text,uuid,integer,jsonb,text)', 'EXECUTE')
  and not has_function_privilege('anon', 'private.backfill_household(text,uuid,integer,jsonb,text)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'private.household_backfill_drift()', 'EXECUTE')
  and not has_function_privilege('anon', 'private.household_backfill_drift()', 'EXECUTE'),
  'neither operator function grants execution to ordinary roles');

select * from finish();
rollback;
