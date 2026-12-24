begin;
create extension if not exists pgtap with schema extensions;
\ir household_helpers.sql
select no_plan();

-- What setup's answers need that the first setup functions had no place for: ticks not to go by, and when a connection ends.
create function tests.fixture(id integer) returns uuid language sql immutable as $$
  select ('7b000000-0000-0000-0000-' || lpad(id::text, 12, '0'))::uuid
$$;
insert into auth.users (id) select tests.fixture(i) from generate_series(1, 2) i;
insert into public.household_spaces (id, timezone) values (tests.fixture(11), 'Europe/London');
insert into public.household_budgets (household_id, document, revision) values (tests.fixture(11),
  '{"version":4,"budget":{"accounts":[{"id":"joint"}],"pots":[{"id":"bills","accountId":"joint"},{"id":"food","accountId":"joint"}]}}', 1);
insert into private.household_persistence_activation (household_id, activated_at) values (tests.fixture(11), now());
insert into public.household_memberships (id, household_id, user_id, role, adult_id) values
  (tests.fixture(21), tests.fixture(11), tests.fixture(1), 'owner', 'ada'), (tests.fixture(22), tests.fixture(11), tests.fixture(2), 'member', 'ben');
create temporary table made (name text primary key, id uuid);
grant select, insert, update, delete on made to authenticated;
create function pg_temp.made(name text) returns uuid language sql stable as $$ select made.id from made where made.name = $1 $$;
insert into made select 'connection', (private.begin_connection(tests.fixture(1), tests.fixture(11), tests.fixture(21), 'made-up', 'hash-ada', now() + interval '15 minutes') ->> 'connection_id')::uuid;
select private.save_connection_tokens(pg_temp.made('connection'), 'person-ada', 'token-a', 'token-r', now() + interval '30 hours');
select private.take_refresh_lock(pg_temp.made('connection'), tests.fixture(51), 600);
select private.save_source_accounts(pg_temp.made('connection'), tests.fixture(51), '[{"provider_id":"p-joint","kind":"current","currency":"GBP","joint":true,"closed":false,"owner_ids":["person-ada"],
  "pots":[{"provider_id":"p-bills","name":"Bills","closed":false,"spent_from_directly":false},{"provider_id":"p-food","name":"Food","closed":false,"spent_from_directly":false}]}]');
insert into made select name, id from private.source_pots;
update public.account_connections set state = 'active', last_good_update_at = now() - interval '1 hour', created_at = '2026-12-16T20:50:00Z';

create function pg_temp.start() returns void language sql as $$
  insert into made select 'setup', (public.read_setup(pg_temp.made('connection'), tests.fixture(21), now()) #>> '{setup,id}')::uuid on conflict (name) do update set id = excluded.id
$$;
create function pg_temp.tick(source text, step text, month text default '2026-12') returns jsonb language sql stable as $$
  select jsonb_build_array(jsonb_build_object('source_id', pg_temp.made(source), 'month', month, 'step_key', step))
$$;
create function pg_temp.finish(ticks jsonb) returns void language sql as $$
  select public.finish_setup(pg_temp.made('setup'), tests.fixture(21), (select last_good_update_at from public.account_connections),
    jsonb_build_array(jsonb_build_object('source_kind', 'pot', 'source_id', pg_temp.made('Bills'), 'north_id', 'bills')), '[]', '[]', '[]', ticks)
$$;
create function pg_temp.ticks(pot text, member integer default 21) returns jsonb language sql stable as $$
  select nullif(row.value -> 'uncounted_ticks', 'null') from jsonb_array_elements(public.read_account_rows(tests.fixture(11), tests.fixture(member)) -> 'pots') as row(value) where row.value ->> 'north_pot_id' = pot
$$;
create function pg_temp.connection() returns jsonb language sql stable as $$ select public.read_account_rows(tests.fixture(11), tests.fixture(21)) #> '{connections,0}' $$;

select ok((select relrowsecurity from pg_class where oid = 'private.uncounted_ticks'::regclass), 'the ticks have row level security');
select ok(not has_table_privilege(name, 'private.uncounted_ticks', 'select') and not has_table_privilege(name, 'private.uncounted_ticks', 'insert'), name || ' cannot reach them')
  from unnest(array['anon', 'authenticated', 'service_role']) as name;
select ok(not has_function_privilege(name, 'private.finish_setup(uuid, uuid, timestamptz, jsonb, jsonb, jsonb, jsonb)', 'execute')
    and not has_function_privilege(name, 'private.unfinished_ends_at(uuid)', 'execute'), name || ' cannot call the parts') from unnest(array['anon', 'authenticated', 'service_role']) as name;
select ok(has_function_privilege('authenticated', 'public.finish_setup(uuid, uuid, timestamptz, jsonb, jsonb, jsonb, jsonb, jsonb)', 'execute')
  and not has_function_privilege('anon', 'public.finish_setup(uuid, uuid, timestamptz, jsonb, jsonb, jsonb, jsonb, jsonb)', 'execute'), 'only someone signed in can finish');

select tests.authenticate(tests.fixture(1));
select is((pg_temp.connection() ->> 'ends_at')::timestamptz, '2027-01-15T20:50:00Z'::timestamptz, 'an unfinished setup says when its connection ends');
select is((pg_temp.connection() ->> 'connected_at')::timestamptz, '2026-12-16T20:50:00Z'::timestamptz, 'and when it was made');
select pg_temp.start();
select throws_ok($$select pg_temp.finish(pg_temp.tick('Food', 'household:move:food'))$$, '22023', null, 'a tick for a pot this setup didn''t link is refused');
select throws_ok($$select pg_temp.finish(pg_temp.tick('Bills', 'household:move:food'))$$, '22023', null, 'so is another pot''s step');
select throws_ok($$select pg_temp.finish(pg_temp.tick('Bills', 'household:move:bills', '2026-13'))$$, '22023', null, 'and a month that isn''t one');
select throws_ok($$select pg_temp.finish('{}')$$, '22023', null, 'and ticks that aren''t a list');
select is(pg_temp.ticks('bills'), null, 'a refused finish links nothing');
select lives_ok($$select pg_temp.finish(pg_temp.tick('Bills', 'household:move:bills'))$$, 'a tick on the linked pot''s own step is taken');
select is(pg_temp.ticks('bills'), '[{"month":"2026-12","step_key":"household:move:bills"}]'::jsonb, 'and read back');
select lives_ok($$select pg_temp.finish('[]')$$, 'finishing twice is quiet');
select is(jsonb_array_length(pg_temp.ticks('bills')), 1, 'and changes nothing');
select is(pg_temp.connection() -> 'ends_at', 'null'::jsonb, 'a finished setup''s connection doesn''t end by itself');
select is((pg_temp.connection() #>> '{finished_setup,id}')::uuid, pg_temp.made('setup'), 'and says which setup can be undone');
select is(pg_temp.connection() #> '{finished_setup,can_undo}', 'true'::jsonb, 'while it can be');
select is(pg_temp.connection() -> 'setup_undone', 'false'::jsonb, 'nothing has been undone');
reset role;
-- A move in a pot that setup left out, from an account it linked nothing to, changes nothing. One in a pot it linked does.
insert into private.bank_moves (source_account_id, provider_id, source_pot_id, pence, at, label, from_other_account)
  select account.id, 'left-out', pg_temp.made('Food'), -100, now() + interval '1 minute', 'other', false from private.source_accounts as account;
select tests.authenticate(tests.fixture(1));
select is(pg_temp.connection() #> '{finished_setup,can_undo}', 'true'::jsonb, 'a later move in a pot it left out doesn''t stop undo');
reset role;
insert into private.bank_moves (source_account_id, provider_id, source_pot_id, pence, at, label, from_other_account)
  select account.id, 'later', pg_temp.made('Bills'), -100, now() + interval '1 minute', 'other', false from private.source_accounts as account;
select tests.authenticate(tests.fixture(1));
select is(pg_temp.connection() #> '{finished_setup,can_undo}', 'false'::jsonb, 'a later move in a pot it linked does');
select throws_ok(format('select public.undo_setup(%L, tests.fixture(21))', pg_temp.made('setup')), '22023', null, 'and the server refuses it by the same rule');
reset role;
delete from private.bank_moves where provider_id in ('left-out', 'later');
select tests.authenticate(tests.fixture(2));
select is(jsonb_array_length(pg_temp.ticks('bills', 22)), 1, 'the other adult''s screen leaves the tick out too');
reset role;

select tests.authenticate(tests.fixture(1));
select public.undo_setup(pg_temp.made('setup'), tests.fixture(21));
select is(pg_temp.connection() -> 'finished_setup', 'null'::jsonb, 'an undone setup is no longer the finished one');
select ok((pg_temp.connection() ->> 'ends_at')::timestamptz > now() + interval '29 days', 'and the 30 days start again');
select is(pg_temp.connection() -> 'setup_undone', 'true'::jsonb, 'and it says it was undone');
select pg_temp.start();
select is(pg_temp.connection() -> 'setup_undone', 'false'::jsonb, 'until setting up starts again');
select lives_ok(format('select public.finish_setup(%L, tests.fixture(21), (select last_good_update_at from public.account_connections), %L, ''[]'', ''[]'', ''[]'')', pg_temp.made('setup'),
  jsonb_build_array(jsonb_build_object('source_kind', 'pot', 'source_id', pg_temp.made('Bills'), 'north_id', 'bills'))), 'an app that sends no ticks still finishes');
select is(pg_temp.ticks('bills'), null, 'and the undone setup''s tick doesn''t come back');
reset role;

select is(private.v3_invalid_section('{"version":4,"workflow":{"setupComplete":true},"household":{"name":"Ours","adults":[]},"budget":{"accounts":[],"pots":[],"categories":[],"incomeSources":[],"incomePolicies":[],"items":[]},"uncountedTicks":[]}'),
  'ticks', 'a budget with the in-memory mark is refused');
select * from finish();
rollback;
