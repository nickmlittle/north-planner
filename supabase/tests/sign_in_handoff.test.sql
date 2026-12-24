begin;
create extension if not exists pgtap with schema extensions;
\ir household_helpers.sql
select plan(36);

create function tests.fixture(id integer) returns uuid language sql immutable as $$
  select ('79000000-0000-0000-0000-' || lpad(id::text, 12, '0'))::uuid
$$;
-- 1 Ada, 2 Ben, 3 an outsider with a household of their own.
insert into auth.users (id) select tests.fixture(i) from generate_series(1, 3) i;
insert into public.household_spaces (id, timezone) values (tests.fixture(11), 'Europe/London'), (tests.fixture(12), 'UTC');
insert into public.household_budgets (household_id, document, revision)
  select tests.fixture(i), '{"version":4,"budget":{"accounts":[],"pots":[]}}', 1 from generate_series(11, 12) i;
insert into private.household_persistence_activation (household_id, activated_at) select tests.fixture(i), now() from generate_series(11, 12) i;
insert into public.household_memberships (id, household_id, user_id, role, adult_id) values
  (tests.fixture(21), tests.fixture(11), tests.fixture(1), 'owner', 'ada'), (tests.fixture(22), tests.fixture(11), tests.fixture(2), 'member', 'ben'),
  (tests.fixture(23), tests.fixture(12), tests.fixture(3), 'owner', 'cal');
create temporary table made (id uuid);
grant select, insert on made to service_role;
grant usage on schema tests to service_role;

-- Ada starts, and the bank sends a browser back: what follows is only ever about who finishes.
create function tests.start(state text) returns void language sql as $$
  select private.begin_connection(tests.fixture(1), tests.fixture(11), tests.fixture(21), 'made-up', state, now() + interval '15 minutes')
$$;
create function tests.back(state text, ticket text, code text default 'code-1', lasts interval default interval '10 minutes') returns boolean language sql as $$
  select private.hold_connection_code(state, code, ticket, now() + lasts)
$$;
create function tests.finish(ticket text, person integer default 1, membership integer default 21) returns jsonb language sql as $$
  select private.claim_connection_code(tests.fixture(person), tests.fixture(membership), ticket)
$$;
create function tests.codes() returns bigint language sql security definer as $$ select count(*) from vault.secrets $$;
create temporary table before as select tests.codes() as codes;
grant select on before to service_role;
create function tests.held() returns bigint language sql as $$ select tests.codes() - before.codes from before $$;
grant execute on all functions in schema tests to service_role;

set local role service_role;
select throws_ok($$select private.claim_connection_state('x')$$, '42501', null, 'the server cannot use a sign-in without going through these steps');
select tests.start('state-1');
insert into made select (private.begin_connection(tests.fixture(1), tests.fixture(11), tests.fixture(21), 'made-up', 'state-1', now() + interval '15 minutes') ->> 'connection_id')::uuid;
select is(tests.back('unknown', 'ticket-0'), false, 'an unknown sign-in holds nothing');
select is(tests.back('state-1', 'ticket-1'), true, 'the bank''s code is held for the browser that came back');
select is(tests.held(), 1::bigint, 'in Vault');
select is(tests.back('state-1', 'ticket-again'), false, 'the same address opened again holds nothing');
select is(private.read_connection((select id from made)) -> 'tokens', 'null'::jsonb, 'and the connection has no access yet');
select is(tests.finish('ticket-wrong'), null, 'a wrong ticket finishes nothing');
select is(tests.finish('state-1'), null, 'nor does the sign-in''s own state, which whoever started it knows');
select is(tests.finish('ticket-1'), jsonb_build_object('connection_id', (select id from made), 'provider', 'made-up', 'code', 'code-1'), 'the person who started it gets the code');
select is(tests.held(), 0::bigint, 'which is then gone');
select is(tests.finish('ticket-1'), null, 'and the ticket works once');

-- Anyone else, and it is spent.
select tests.start('state-2'); select tests.back('state-2', 'ticket-2');
select is(tests.finish('ticket-2', 2, 22), null, 'the other adult cannot finish it');
select is(tests.held(), 0::bigint, 'and their trying throws the code away');
select is(tests.finish('ticket-2'), null, 'so nobody can afterwards');
select tests.start('state-3'); select tests.back('state-3', 'ticket-3');
select is(tests.finish('ticket-3', 2, 21), null, 'nor by naming the first adult''s membership');
select tests.start('state-4'); select tests.back('state-4', 'ticket-4');
select is(tests.finish('ticket-4', 3, 23), null, 'nor can someone in another household');

-- Time, and starting again.
select tests.start('state-5'); select tests.back('state-5', 'ticket-5', lasts => interval '-1 second');
select is(tests.finish('ticket-5'), null, 'a late one is refused');
select is(tests.held(), 0::bigint, 'and thrown away');
select tests.start('state-6'); select tests.back('state-6', 'ticket-6');
select tests.start('state-7');
select is(tests.held(), 0::bigint, 'starting again throws away the last one''s code');
select is(tests.finish('ticket-6'), null, 'so an older tab cannot finish');
select is(tests.back('state-7', 'ticket-7'), true, 'and the newer one can go on');
select private.begin_approval_again(tests.fixture(1), tests.fixture(21), (select id from made), 'state-8', now() + interval '15 minutes');
select is(tests.held(), 0::bigint, 'as does starting to approve again');
select is(tests.finish('ticket-7'), null, 'with the same result');
select is(tests.back('state-8', 'ticket-8'), true, 'approving again is held the same way');
select is(tests.finish('ticket-8') ->> 'connection_id', (select id::text from made), 'and finished the same way, on the same connection');

-- Refused at the bank.
select tests.start('state-9');
select is(tests.back('state-9', 'ticket-9', null), false, 'a return with no code holds nothing');
select is(tests.finish('ticket-9'), null, 'and there is nothing to finish');
select is(tests.back('state-9', 'ticket-9', 'code-late'), false, 'and that sign-in is over');

-- Stopped, disconnected, removed and lapsed.
select tests.start('state-10'); select tests.back('state-10', 'ticket-10');
select private.stop_household_sync(tests.fixture(2), tests.fixture(11), tests.fixture(22));
select is(tests.finish('ticket-10'), null, 'nothing finishes while everything is stopped');
select private.resume_household_sync(tests.fixture(2), tests.fixture(11), tests.fixture(22));
select tests.start('state-11'); select tests.back('state-11', 'ticket-11', lasts => interval '-1 second');
select private.end_idle_connections();
select is(tests.held(), 0::bigint, 'the daily run throws away a code nobody came back for');
select is(private.read_connection((select id from made)) ->> 'state', 'awaiting-approval', 'and ends nothing for it');
select tests.start('state-12'); select tests.back('state-12', 'ticket-12');
select private.end_idle_connections();
select is(tests.held(), 1::bigint, 'one still in time stays');
select private.end_connection(tests.fixture(1), tests.fixture(21), (select id from made));
select is(tests.held(), 0::bigint, 'disconnecting throws it away');
select is(tests.finish('ticket-12'), null, 'and it cannot be finished');
select tests.start('state-13'); select tests.back('state-13', 'ticket-13');
reset role;
update public.household_memberships set revoked_at = clock_timestamp() where id = tests.fixture(21);
set local role service_role;
select is(tests.held(), 0::bigint, 'so does being removed from the household');
select is(tests.finish('ticket-13'), null, 'and a removed adult finishes nothing');

select * from finish();
rollback;
