begin;
create extension if not exists pgtap with schema extensions;
\ir household_helpers.sql
select plan(43);

create function tests.fixture(id integer) returns uuid language sql immutable as $$
  select ('78000000-0000-0000-0000-' || lpad(id::text, 12, '0'))::uuid
$$;
insert into auth.users (id) select tests.fixture(i) from generate_series(1, 2) i;
insert into public.household_spaces (id, timezone) values (tests.fixture(11), 'Europe/London');
insert into public.household_budgets (household_id, document, revision) values (tests.fixture(11), '{"version":4,"budget":{"accounts":[],"pots":[]}}', 1);
insert into private.household_persistence_activation (household_id, activated_at) values (tests.fixture(11), now());
insert into public.household_memberships (id, household_id, user_id, role, adult_id) values
  (tests.fixture(21), tests.fixture(11), tests.fixture(1), 'owner', 'ada'), (tests.fixture(22), tests.fixture(11), tests.fixture(2), 'member', 'ben');
create temporary table made (who text, id uuid);
insert into made select 'ada', (private.begin_connection(tests.fixture(1), tests.fixture(11), tests.fixture(21), 'made-up', 'hash-ada', now() + interval '15 minutes') ->> 'connection_id')::uuid;
insert into made select 'ben', (private.begin_connection(tests.fixture(2), tests.fixture(11), tests.fixture(22), 'made-up', 'hash-ben', now() + interval '15 minutes') ->> 'connection_id')::uuid;
grant select on made to service_role;
grant usage on schema tests to service_role;
create function tests.made(who text) returns uuid language sql stable as $$ select made.id from made where made.who = $1 $$;
select private.save_connection_tokens(tests.made('ada'), 'person-ada', 'token-a', 'token-r', now() + interval '30 hours');
select private.save_connection_tokens(tests.made('ben'), 'person-ben', 'token-b', 'token-s', now() + interval '30 hours');

-- Webhooks ---------------------------------------------------------------------------------------------------------
set local role service_role;
select is((private.read_connection_webhooks(tests.made('ada')) ->> 'due')::boolean, true, 'a new connection has its webhooks still to look at');
select matches(private.read_connection_webhooks(tests.made('ada')) ->> 'key', '^[0-9a-f]{64}$', 'a key is the shape the function checks for');
select is(private.connection_for_webhook(private.read_connection_webhooks(tests.made('ada')) ->> 'key'), tests.made('ada'), 'and finds its connection');
select lives_ok($$select private.set_webhooks_due(tests.made('ada'), false)$$, 'they have been looked at');
select is((private.read_connection_webhooks(tests.made('ada')) ->> 'due')::boolean, false, 'so they are not due');
select is((private.read_connection_webhooks(tests.made('ben')) ->> 'due')::boolean, true, 'and nobody else''s changed');
select is(private.read_connection_webhooks(tests.fixture(99)), null, 'an unknown connection has none');
select throws_ok('select webhook_key from private.account_connection_secrets', '42501', null, 'the table itself stays closed');
reset role;

-- Messages ---------------------------------------------------------------------------------------------------------
set local role service_role;
select is(private.wait_for_messages(tests.made('ada'), tests.fixture(51), 1000), 1000, 'the first message waits a moment');
select is(private.wait_for_messages(tests.made('ada'), tests.fixture(52), 1000), null, 'the next has nothing to do');
select is(private.wait_for_messages(tests.made('ben'), tests.fixture(53), 1000), 1000, 'another connection has a wait of its own');
select is(private.end_message_wait(tests.made('ada'), tests.fixture(52)), false, 'only the one waiting can end it');
select is(private.end_message_wait(tests.made('ada'), tests.fixture(51)), true, 'and does');
select is(private.end_message_wait(tests.made('ada'), tests.fixture(51)), false, 'once');
select is((select waited.ms between 4000 and 5000 from (select private.wait_for_messages(tests.made('ada'), tests.fixture(54), 1000) as ms) as waited), true, 'a message after that waits until 5 seconds after the last start');
select is(private.end_message_wait(tests.made('ada'), tests.fixture(54)), true, 'and starts');
select is(private.wait_for_messages(tests.made('ada'), tests.fixture(55), 300000), 300000, 'a longer wait asked for is kept');
reset role;
select is((select cardinality(started) from private.message_waits where connection_id = tests.made('ada')), 2, 'each start is counted');

-- A wait whose function died is taken over.
update private.message_waits set held_until = clock_timestamp() - interval '1 second' where connection_id = tests.made('ada');
set local role service_role;
select is((select waited.ms between 1000 and 5000 from (select private.wait_for_messages(tests.made('ada'), tests.fixture(56), 1000) as ms) as waited), true, 'a wait nobody ended is taken over');
select is(private.end_message_wait(tests.made('ada'), tests.fixture(55)), false, 'and the one that lost it starts nothing');
reset role;

-- The limit.
update private.message_waits set held_until = null, holder = null,
  started = array(select clock_timestamp() - i * interval '10 seconds' from generate_series(1, 29) i) where connection_id = tests.made('ada');
savepoint limits;
set local role service_role;
select is(private.wait_for_messages(tests.made('ada'), tests.fixture(57), 1000), 1000, 'the 30th in an hour starts as usual');
select is(private.end_message_wait(tests.made('ada'), tests.fixture(57)), true, 'it starts');
select is((select waited.ms between 58000 and 60000 from (select private.wait_for_messages(tests.made('ada'), tests.fixture(58), 1000) as ms) as waited), true, 'the one after waits a minute, and is not lost');
reset role;
rollback to savepoint limits;
update private.message_waits set started = array(select clock_timestamp() - interval '61 minutes' from generate_series(1, 50) i) where connection_id = tests.made('ada');
set local role service_role;
select is(private.wait_for_messages(tests.made('ada'), tests.fixture(59), 1000), 1000, 'what is over an hour old no longer counts');
select is(private.end_message_wait(tests.made('ada'), tests.fixture(59)), true, 'it starts too');
reset role;
select is((select cardinality(started) from private.message_waits where connection_id = tests.made('ada')), 1, 'and is not kept');

-- Nothing for a connection that may not run.
savepoint stopped;
insert into private.household_sync_stops (household_id, by_membership_id) values (tests.fixture(11), tests.fixture(21));
set local role service_role;
select is(private.wait_for_messages(tests.made('ada'), tests.fixture(60), 1000), null, 'nothing waits while everything is stopped');
reset role;
rollback to savepoint stopped;
set local role service_role;
select is(private.wait_for_messages(tests.fixture(99), tests.fixture(60), 1000), null, 'nor for a connection that does not exist');
reset role;
select is((select count(*) from private.message_waits), 2::bigint, 'which leaves nothing behind');

-- Ending what nobody finished ----------------------------------------------------------------------------------------
set local role service_role;
select is(private.idle_connections()::text, '[]', 'a new connection is not idle');
reset role;
update public.account_connections set created_at = now() - interval '31 days' where id = tests.made('ben');
set local role service_role;
select is(private.idle_connections()::text, format('["%s"]', tests.made('ben')), 'one never set up in 30 days is named first');
select is(private.read_connection(tests.made('ben')) #>> '{tokens,access}', 'token-b', 'while its access can still be used');
select is(private.end_idle_connections(), 1, 'and then ended');
select is(private.idle_connections()::text, '[]', 'and not named again');
select is(private.end_connection(tests.fixture(1), tests.fixture(21), tests.made('ada')) ->> 'access', 'token-a', 'Ada disconnects');
select matches(private.read_connection_webhooks(tests.made('ada')) ->> 'key', '^[0-9a-f]{64}$', 'the key outlives that, so her webhooks can be found and removed');
select is(private.wait_for_messages(tests.made('ada'), tests.fixture(61), 1000), null, 'and a message to it does nothing');
select is(private.delete_connection_data(tests.fixture(1), tests.fixture(21), tests.made('ada')), true, 'her data goes');
select is(private.read_connection_webhooks(tests.made('ada')), null, 'and the key with it');
reset role;

-- Browsers ------------------------------------------------------------------------------------------------------------
set local role authenticated;
select throws_ok('select * from private.message_waits', '42501', null, 'no browser reads the waits');
select throws_ok($$select private.read_connection_webhooks('78000000-0000-0000-0000-000000000099')$$, '42501', null, 'or a key');
select throws_ok($$select private.wait_for_messages('78000000-0000-0000-0000-000000000099', '78000000-0000-0000-0000-000000000099', 0)$$, '42501', null, 'or waits');
select throws_ok($$select private.set_webhooks_due('78000000-0000-0000-0000-000000000099', true)$$, '42501', null, 'or changes what is due');
reset role;

select * from finish();
rollback;
