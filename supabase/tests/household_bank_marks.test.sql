begin;
create extension if not exists pgtap with schema extensions;
\ir household_helpers.sql
select no_plan();

insert into auth.users(id, email, email_confirmed_at) values ('b0000000-0000-0000-0000-00000000000a', 'ada@example.test', now());

create function pg_temp.document(extra jsonb default '{}', card jsonb default '{}') returns jsonb language sql immutable as $$
  select jsonb_build_object('version', 4, 'workflow', '{"setupComplete":true}'::jsonb,
    'household', '{"name":"Ours","adults":[{"id":"ada","name":"Ada"},{"id":"ben","name":"Ben"}]}'::jsonb,
    'budget', '{"accounts":[{"id":"joint","name":"Joint","ownerPersonIds":["ada","ben"]}],"pots":[{"id":"food","name":"Food","accountId":"joint"},{"id":"amex-pot","name":"Amex","accountId":"joint"}],
      "categories":[],"incomeSources":[],"incomePolicies":[],"items":[]}'::jsonb,
    'card', '{"cards":[{"id":"amex","name":"Amex","closeDay":24,"dueDaysAfterClose":25,"payFromAccountId":"joint","cardholders":[]}],"transactions":[],"rules":[],"statements":{},"months":{},"pots":{},"imports":[]}'::jsonb || card) || extra
$$;

insert into public.household_spaces(id, timezone) values ('b1000000-0000-0000-0000-000000000001', 'Europe/London');
insert into public.household_memberships(id, household_id, user_id, role, adult_id)
  values ('b2000000-0000-0000-0000-00000000000a', 'b1000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-00000000000a', 'owner', 'ada');
insert into public.household_budgets(household_id, document, revision) values ('b1000000-0000-0000-0000-000000000001', pg_temp.document(), 5);
insert into private.household_persistence_activation(household_id, activated_at) values ('b1000000-0000-0000-0000-000000000001', now());

create function pg_temp.save(expected integer, document jsonb) returns jsonb language sql as $$
  select public.save_household_budget('b1000000-0000-0000-0000-000000000001', 'b2000000-0000-0000-0000-00000000000a', expected, gen_random_uuid(), document)
$$;
create function pg_temp.refused(document jsonb, description text) returns text language sql as $$
  select throws_ok(format('select pg_temp.save(8, %L::jsonb)', document), '22023', 'Invalid household budget document', description)
$$;

select is((select count(*) from pg_catalog.pg_proc as p where p.pronamespace = 'private'::regnamespace and p.proname in ('is_from_bank', 'card_has_bank_records', 'v3_invalid_section')
  and not (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('service_role', p.oid, 'execute'))),
  3::bigint, 'no API role can call the checks');

select tests.authenticate('b0000000-0000-0000-0000-00000000000a');
select is(pg_temp.save(5, pg_temp.document()), '{"status":"saved","revision":6}', 'a budget as North saves it today');
select is(pg_temp.save(6, pg_temp.document('{"bankMoveAnswers":{"made-up:1":{"kind":"spent"},"made-up:2":{"kind":"planned","month":"2026-12","stepKey":"household:move:food"}}}')),
  '{"status":"saved","revision":7}', 'with answers about bank moves');
select is(pg_temp.save(7, pg_temp.document('{"bankMoveAnswers":{"made-up:1":{"kind":"dream"},"made-up:2":5}}')), '{"status":"saved","revision":8}', 'a bad answer never locks a budget');

select pg_temp.refused(pg_temp.document('{"ticks":{"2026-12":{"household:move:food":{"amountPence":1,"at":"x","by":"bank:made-up"}}}}'), 'a payday tick from the bank');
select pg_temp.refused(pg_temp.document(card => record.value::jsonb), record.key || ' from the bank') from (values
  ('a Pay tick', '{"statements":{"amex:2026-11-24":{"cardId":"amex","closeDate":"2026-11-24","ticks":{"settle:pay":{"amountPence":1,"at":"x","by":"bank:made-up"}}}}}'),
  ('a cover tick', '{"months":{"2026-11":{"coverTicks":{"cover:food":{"amountPence":1,"at":"x","by":"bank:made-up"}}}}}'),
  ('a set-aside move', '{"moves":[{"id":"bank:made-up:1","cardId":"amex","at":"x","transactions":[]}]}'),
  ('a move between pots', '{"potMoves":[{"id":"bank:made-up:1","at":"x","from":{"kind":"pot","potId":"food"},"to":{"kind":"pot","potId":"amex-pot"},"pence":1}]}'),
  ('a top-up', '{"gapMoves":[{"id":"bank:made-up:1","cardId":"amex","at":"x","pence":1,"destination":{"kind":"pot","potId":"food"}}]}'),
  ('a pot check', '{"pots":{"food":{"checkedBalance":{"pence":1,"at":"x","by":"bank:made-up"}}}}'),
  ('money out of a carry-over', '{"pots":{"food":{"movedOut":[{"id":"bank:made-up:1","pence":1,"at":"x"}]}}}'),
  ('a main balance check', '{"accounts":{"joint":{"checkedBalance":{"pence":1,"at":"x","by":"bank:made-up"}}}}'),
  ('money held ahead', '{"movedAhead":{"cardId":"amex","from":[],"people":[]}}')) as record(key, value);
select is(pg_temp.save(8, pg_temp.document(card => '{"moves":[{"id":"kept:made-up:1","cardId":"amex","at":"x","transactions":[]}],"pots":{"food":{"checkedBalance":{"pence":1,"at":"x","by":"ada"},"movedOut":[{"pence":1,"at":"x"}]}}}')),
  '{"status":"saved","revision":9}', 'the same records as a person’s own are saved');

select * from finish();
rollback;
