begin;
create extension if not exists pgtap with schema extensions;
\ir household_helpers.sql
select plan(6);

-- Someone who lives on a set amount can have a goal in that rule. The checks from before it existed take it as it is.
insert into auth.users(id, email, email_confirmed_at) values ('b0000000-0000-0000-0000-00000000000a', 'live-on@example.test', now());

create function pg_temp.document(goal jsonb) returns jsonb language sql immutable as $$
  select jsonb_build_object('version', 4, 'workflow', '{"setupComplete":true}'::jsonb,
    'household', '{"name":"Ours","adults":[{"id":"ada","name":"Ada"},{"id":"ben","name":"Ben"}]}'::jsonb,
    'payConfirmations', '{"2027-01":{"ada":{"at":"2026-12-23T09:00:00.000Z","by":"ada","amountPence":560000,"landsInAccountId":"monzo"}}}'::jsonb,
    'ticks', '{"2027-01":{"ada:fund:extra:out:monzo":{"amountPence":250000,"at":"2026-12-23T09:01:00.000Z","by":"ada"},
      "ada:move:extra:goal:course":{"amountPence":80000,"at":"2026-12-23T09:02:00.000Z","by":"ada","earlier":[{"amountPence":30000,"at":"2026-12-23T09:01:30.000Z"}]}}}'::jsonb,
    'budget', jsonb_build_object('accounts', '[{"id":"monzo","name":"Monzo","ownerPersonIds":["ada"]}]'::jsonb,
      'pots', '[{"id":"course","name":"Course fees","accountId":"monzo"},{"id":"contractor","name":"Contractor savings","accountId":"monzo"}]'::jsonb,
      'categories', '[]'::jsonb, 'items', '[]'::jsonb,
      'incomeSources', '[{"id":"pay","personId":"ada","name":"Salary","type":"employment","baseAmountPence":310000,"changes":{}}]'::jsonb,
      'incomePolicies', jsonb_build_array(jsonb_build_object('personId', 'ada', 'base', '{"mode":"all-income","liveOnPence":0}'::jsonb,
        'changes', jsonb_build_object('2027-01', '{"mode":"live-on","varies":true,"liveOnPence":310000,"surplusDestination":{"kind":"pot","potId":"contractor"}}'::jsonb
          || case when goal is null then '{}'::jsonb else jsonb_build_object('goal', goal) end)))))
$$;
create function pg_temp.goal() returns jsonb language sql immutable as $$ select '{"potId":"course","leftPence":200000,"eachPence":80000,"from":"2027-01"}'::jsonb $$;

insert into public.household_spaces(id, timezone) values ('b1000000-0000-0000-0000-000000000001', 'Europe/London');
insert into public.household_memberships(id, household_id, user_id, role, adult_id) values
  ('b2000000-0000-0000-0000-00000000000a', 'b1000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-00000000000a', 'owner', 'ada');
insert into public.household_budgets(household_id, document, revision) values ('b1000000-0000-0000-0000-000000000001', pg_temp.document(null), 5);
insert into private.household_persistence_activation(household_id, activated_at) values ('b1000000-0000-0000-0000-000000000001', now());

create function pg_temp.save(expected integer, request integer, document jsonb) returns jsonb language sql as $$
  select public.save_household_budget('b1000000-0000-0000-0000-000000000001', 'b2000000-0000-0000-0000-00000000000a', expected,
    ('b3000000-0000-0000-0000-' || lpad(request::text, 12, '0'))::uuid, document)
$$;

select tests.authenticate('b0000000-0000-0000-0000-00000000000a');
select is(pg_temp.save(5, 1, pg_temp.document(pg_temp.goal())), '{"status":"saved","revision":6}', 'a goal, the amount that came in and its moves are saved');
select is(public.read_household_budget_snapshot('b1000000-0000-0000-0000-000000000001', 'b2000000-0000-0000-0000-00000000000a') -> 'document',
  pg_temp.document(pg_temp.goal()), 'and read back exactly as they were');
select is(pg_temp.save(6, 2, pg_temp.document(null)), '{"status":"saved","revision":7}', 'the goal can be taken off again');
reset role;
select ok(private.v3_policy_valid(pg_temp.document(pg_temp.goal()) #> '{budget,incomePolicies,0,changes,2027-01}',
  private.v3_ids(pg_temp.document(null) #> '{budget,accounts}'), private.v3_ids(pg_temp.document(null) #> '{budget,pots}')), 'the version 3 check, for going back, takes it too');
select ok(not private.v3_policy_valid('{"mode":"live-on","liveOnPence":-1,"goal":{}}', '[]', '[]'), 'the rest of the rule is still checked');
select ok(not private.v3_policy_valid('{"mode":"live-on","liveOnPence":1,"surplusDestination":{"kind":"pot","potId":"gone"}}', '[]', '[]'), 'and so is the pot for the rest');
select * from finish();
rollback;
