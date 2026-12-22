begin;
create extension if not exists pgtap with schema extensions;
\ir household_helpers.sql
select no_plan();

-- Ada and Ben share the first household. Cy has a budget of their own. The second is switched over while on version 4.
insert into auth.users(id, email, email_confirmed_at)
  select ('a0000000-0000-0000-0000-00000000000' || letter)::uuid, letter || '@example.test', now() from unnest(array['a','b','c','d','e']) as letter;
create function pg_temp.account(letter text) returns uuid language sql immutable as $$ select ('a0000000-0000-0000-0000-00000000000' || letter)::uuid $$;

-- The same plan both ways: Rent goes up in March.
create function pg_temp.document(version integer, name text default 'Ours') returns jsonb language sql immutable as $$
  select jsonb_build_object('version', version, 'workflow', '{"setupComplete":true}'::jsonb, 'additive', '{"preserve":true}'::jsonb,
    'household', jsonb_build_object('name', name, 'adults', '[{"id":"ada","name":"Ada"},{"id":"ben","name":"Ben"}]'::jsonb),
    'budget', '{"accounts":[{"id":"joint","name":"Joint","ownerPersonIds":["ada","ben"]}],"pots":[],"categories":[{"id":"home","name":"Home"}],"incomeSources":[],"incomePolicies":[]}'::jsonb
      || case version when 3 then '{"snapshots":{
        "2026-11":{"items":[{"id":"rent","name":"Rent","categoryId":"home","entryAmountPence":10000,"amountPence":10000,"frequency":"monthly","funding":"equal","destination":{"kind":"account","accountId":"joint"}}]},
        "2027-03":{"items":[{"id":"rent","name":"Rent","categoryId":"home","entryAmountPence":11000,"amountPence":11000,"frequency":"monthly","funding":"equal","destination":{"kind":"account","accountId":"joint"}}]}}}'::jsonb
      else '{"items":[{"id":"rent","spans":[{"from":"2026-11","starts":{"name":"Rent","categoryId":"home","destination":{"kind":"account","accountId":"joint"},"price":{"entryAmountPence":10000,"frequency":"monthly"},"split":{"funding":"equal"}},
        "changes":{"2027-03":{"price":{"entryAmountPence":11000,"frequency":"monthly"}}}}]}]}'::jsonb end)
$$;

insert into public.household_spaces(id, timezone) values ('a1000000-0000-0000-0000-000000000001', 'Europe/London');
insert into public.household_memberships(id, household_id, user_id, role, adult_id) values
  ('a2000000-0000-0000-0000-00000000000a', 'a1000000-0000-0000-0000-000000000001', pg_temp.account('a'), 'owner', 'ada'),
  ('a2000000-0000-0000-0000-00000000000b', 'a1000000-0000-0000-0000-000000000001', pg_temp.account('b'), 'member', null);
insert into public.household_budgets(household_id, document, revision) values ('a1000000-0000-0000-0000-000000000001', pg_temp.document(3), 5);
insert into private.household_persistence_activation(household_id, activated_at) values ('a1000000-0000-0000-0000-000000000001', now());
insert into public.budgets(user_id, document, revision) values (pg_temp.account('c'), pg_temp.document(3, 'Cy'), 2);

create function pg_temp.save(expected integer, request integer, document jsonb) returns jsonb language sql as $$
  select public.save_household_budget('a1000000-0000-0000-0000-000000000001', 'a2000000-0000-0000-0000-00000000000a', expected,
    ('a3000000-0000-0000-0000-' || lpad(request::text, 12, '0'))::uuid, document)
$$;
create function pg_temp.stored() returns text language sql as $$
  select concat_ws(' ', budget.document ->> 'version', budget.document #>> '{household,name}', budget.revision) from public.household_budgets as budget
    where budget.household_id = 'a1000000-0000-0000-0000-000000000001'
$$;

-- What's kept, and who can reach it.
select has_table('private', 'budget_format_originals', 'originals have private storage');
select is((select count(*) from pg_catalog.pg_proc as p where p.pronamespace = 'private'::regnamespace
  and p.proname in ('v4_items_valid', 'v4_budget_valid', 'guard_budget_format', 'v3_invalid_section')
  and not (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('service_role', p.oid, 'execute'))),
  4::bigint, 'no API role can call the new functions');
select ok(not (has_table_privilege('anon', 'private.budget_format_originals', 'select') or has_table_privilege('authenticated', 'private.budget_format_originals', 'select')
  or has_table_privilege('service_role', 'private.budget_format_originals', 'select')), 'no API role can read originals');

-- A shared budget goes from version 3 to 4.
select tests.authenticate(pg_temp.account('a'));
select is(pg_temp.save(5, 1, pg_temp.document(3, 'Old app')), '{"status":"saved","revision":6}', 'an older North still saves version 3');
reset role;
select is((select count(*) from private.budget_format_originals), 0::bigint, 'and nothing is kept for it');
select tests.authenticate(pg_temp.account('a'));
select is(pg_temp.save(6, 2, pg_temp.document(4, 'New app')), '{"status":"saved","revision":7}', 'version 4 saves over version 3');
reset role;
select results_eq('select household_id, user_id, revision, document from private.budget_format_originals',
  $$values ('a1000000-0000-0000-0000-000000000001'::uuid, null::uuid, 6, pg_temp.document(3, 'Old app'))$$, 'the version 3 budget is kept as it was');
select tests.authenticate(pg_temp.account('a'));
select is(pg_temp.save(7, 3, pg_temp.document(4, 'New again')), '{"status":"saved","revision":8}', 'version 4 saves over version 4');
select is(pg_temp.save(5, 1, pg_temp.document(3, 'Old app')), '{"status":"saved","revision":6}', 'an old save sent again is still answered');
select is(pg_temp.save(6, 4, pg_temp.document(3, 'Late')), '{"status":"conflict","revision":8}', 'an overtaken version 3 save is a conflict');
select throws_ok($$select pg_temp.save(8, 5, pg_temp.document(3, 'Wrong'))$$, '22023', 'Budget is in a newer format. Reload North to continue.', 'version 3 cannot replace version 4');
select is(public.read_household_budget_snapshot('a1000000-0000-0000-0000-000000000001', 'a2000000-0000-0000-0000-00000000000a') #>> '{previous,document,version}', '4', 'the version before is readable');
select throws_ok('select * from private.budget_format_originals', '42501', null, 'a signed-in account cannot read originals');
select throws_ok($$select private.v4_budget_valid('{}', '{}')$$, '42501', null, 'nor run the new checks');
reset role;
select is(pg_temp.stored(), '4 New again 8', 'refused saves change nothing');
select results_eq('select revision from private.budget_format_originals', 'values (6)', 'the kept original stays the first');

-- Linking an adult reads the budget's people in either version.
select tests.authenticate(pg_temp.account('b'));
select lives_ok($$select public.confirm_household_adult_link('a1000000-0000-0000-0000-000000000001', 'ben')$$, 'an adult can be linked on version 4');
reset role;

-- A budget of one's own.
select tests.authenticate(pg_temp.account('c'));
update public.budgets set document = pg_temp.document(3, 'Cy again'), revision = 3 where user_id = pg_temp.account('c');
update public.budgets set document = pg_temp.document(4, 'Cy new'), revision = 4 where user_id = pg_temp.account('c');
select throws_ok($$update public.budgets set document = pg_temp.document(3, 'Old tab'), revision = 5 where user_id = pg_temp.account('c')$$,
  '22023', 'Budget is in a newer format. Reload North to continue.', 'version 3 cannot replace version 4 there either');
update public.budgets set document = pg_temp.document(4, 'Cy newer'), revision = 5 where user_id = pg_temp.account('c');
reset role;
select is((select concat_ws(' ', document ->> 'version', document #>> '{household,name}', revision) from public.budgets where user_id = pg_temp.account('c')), '4 Cy newer 5', 'and version 4 goes on saving');
select results_eq($$select household_id, revision, document from private.budget_format_originals where user_id = pg_temp.account('c')$$,
  $$values (null::uuid, 3, pg_temp.document(3, 'Cy again'))$$, 'its version 3 budget is kept too');
delete from auth.users where id = pg_temp.account('c');
select is((select count(*) from private.budget_format_originals where user_id is not null), 0::bigint, 'and goes with the account');

-- The switch to a shared household, and back, on version 4.
insert into public.budgets(user_id, document, revision) values (pg_temp.account('d'), pg_temp.document(4, 'Dee'), 3);
create temporary table switched as select private.backfill_household('budgets', pg_temp.account('d'), 3, pg_temp.document(4, 'Dee'), 'Europe/London') as household;
select lives_ok($$select private.activate_household_budget((select household from switched), 'budgets', pg_temp.account('d'), 3, pg_temp.document(4, 'Dee'),
  jsonb_build_array(jsonb_build_object('user_id', pg_temp.account('d'), 'adult_id', 'ada'), jsonb_build_object('user_id', pg_temp.account('e'), 'adult_id', 'ben')), '[]')$$,
  'a version 4 budget can be switched to a shared one');
select lives_ok($$select private.reopen_legacy_budget((select household from switched), 3)$$, 'and switched back');
select is((select document from public.budgets where user_id = pg_temp.account('d')), pg_temp.document(4, 'Dee'), 'as it was');

-- The way back: the budget as it is now, written as version 3 by scripts/budget-to-v3.mjs.
create function pg_temp.restore(expected integer, document jsonb, household uuid default 'a1000000-0000-0000-0000-000000000001', account uuid default null) returns integer language sql as $$
  select private.restore_v3_budget(household, account, expected, document)
$$;
select throws_ok($$select pg_temp.restore(7, pg_temp.document(3, 'Back'))$$, '22023', 'Budget changed since it was read', 'a budget saved since is not restored over');
select throws_ok($$select pg_temp.restore(8, pg_temp.document(4, 'Back'))$$, '22023', 'Restoring needs a version 3 budget', 'only version 3 is restored');
select throws_ok($$select pg_temp.restore(8, pg_temp.document(3, 'Back') #- '{budget,pots}')$$, '22023', 'Invalid household budget document', 'and only a whole one');
select throws_ok($$select pg_temp.restore(8, pg_temp.document(3, 'Back'), account => pg_temp.account('d'))$$, '22023', 'Restoring needs one household or one account', 'both targets are refused');
select throws_ok($$select pg_temp.restore(8, pg_temp.document(3, 'Back'), household => null)$$, '22023', 'Restoring needs one household or one account', 'and so is neither');
select throws_ok($$select pg_temp.restore(8, pg_temp.document(3, 'Back'), household => gen_random_uuid())$$, '22023', 'Budget changed since it was read', 'and a household with no budget');
select is(pg_temp.stored(), '4 New again 8', 'none of which changes anything');
select is(pg_temp.restore(8, pg_temp.document(3, 'New again')), 9, 'the budget goes back to version 3 at the next revision');
select is(pg_temp.stored(), '3 New again 9', 'with the edit made on version 4');
select is(coalesce(current_setting('north.allow_older_format', true), ''), 'off', 'the guard is back on straight after');
select tests.authenticate(pg_temp.account('a'));
select is(public.read_household_budget_snapshot('a1000000-0000-0000-0000-000000000001', 'a2000000-0000-0000-0000-00000000000a') -> 'previous', 'null'::jsonb, 'an older North finds no version it cannot read');
select is(pg_temp.save(9, 6, pg_temp.document(3, 'Old app again')), '{"status":"saved","revision":10}', 'and saves again');
select is(pg_temp.save(10, 7, pg_temp.document(4, 'New once more')), '{"status":"saved","revision":11}', 'version 4 can be saved again later');
select throws_ok($$select pg_temp.restore(11, pg_temp.document(3))$$, '42501', null, 'a signed-in account cannot restore');
reset role;
select ok(not has_function_privilege('service_role', 'private.restore_v3_budget(uuid,uuid,integer,jsonb)', 'execute'), 'restoring is left to the database owner');
update public.budgets set revision = 12 where user_id = pg_temp.account('d');
select is(pg_temp.restore(12, pg_temp.document(3, 'Dee back'), household => null, account => pg_temp.account('d')), 13, 'an account’s own budget goes back too');
select is((select document from public.budgets where user_id = pg_temp.account('d')), pg_temp.document(3, 'Dee back'), 'as it was given');

select * from finish();
rollback;
