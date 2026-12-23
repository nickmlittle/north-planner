begin;
create extension if not exists pgtap with schema extensions;
\ir household_helpers.sql
select plan(29);

create function tests.fixture(id integer) returns uuid language sql immutable as $$
  select ('77000000-0000-0000-0000-' || lpad(id::text, 12, '0'))::uuid
$$;
-- 1 Ada, 2 Ben, 3 an outsider, 4 a removed member.
insert into auth.users (id) select tests.fixture(i) from generate_series(1, 4) i;
insert into public.household_spaces (id, timezone) values (tests.fixture(11), 'Europe/London'), (tests.fixture(12), 'UTC');
insert into public.household_budgets (household_id, document, revision) values
  (tests.fixture(11), '{"version":4,"budget":{"accounts":[],"pots":[]}}', 1), (tests.fixture(12), '{"version":4}', 1);
insert into private.household_persistence_activation (household_id, activated_at) values (tests.fixture(11), now());
insert into public.household_memberships (id, household_id, user_id, role, adult_id, revoked_at) values
  (tests.fixture(21), tests.fixture(11), tests.fixture(1), 'owner', 'ada', null),
  (tests.fixture(22), tests.fixture(11), tests.fixture(2), 'member', 'ben', null),
  (tests.fixture(23), tests.fixture(12), tests.fixture(3), 'owner', 'cal', null),
  (tests.fixture(24), tests.fixture(11), tests.fixture(4), 'member', 'dee', now());

create temporary table told (connection uuid);
insert into told select (private.begin_connection(tests.fixture(1), tests.fixture(11), tests.fixture(21), 'made-up', 'hash-tell', now() + interval '15 minutes') ->> 'connection_id')::uuid;
grant select on told to service_role;
select private.save_connection_tokens((select connection from told), 'person-ada', 'token-a', 'token-r', now() + interval '30 hours');
select private.set_connection_state((select connection from told), 'catching-up');
select private.take_refresh_lock((select connection from told), tests.fixture(51), 600);

-- One whole refresh: Ada's own account at one balance, the joint one at another, and a joint pot.
create function tests.refresh(own integer, joint integer, outcome text default 'good') returns void language plpgsql security definer as $$
declare
  target uuid := (select connection from told);
  made uuid := private.start_account_update(target, tests.fixture(51));
  account record;
begin
  perform private.save_source_accounts(target, tests.fixture(51), '[
    {"provider_id":"p-ada","kind":"current","currency":"GBP","joint":false,"closed":false,"owner_ids":["person-ada"],"pots":[]},
    {"provider_id":"p-joint","kind":"current","currency":"GBP","joint":true,"closed":false,"owner_ids":["person-ada","person-ben"],"pots":[]}]');
  for account in select map.source_account_id as id, map.provider_account_id as provider_id from private.source_account_connections as map loop
    perform private.save_account_rows(target, tests.fixture(51), account.id, jsonb_build_object('transactions', '[]'::jsonb, 'moves', '[]'::jsonb, 'pot_lists', '[]'::jsonb,
      'readings', jsonb_build_array(jsonb_build_object('kind', 'account', 'provider_id', account.provider_id, 'currency', 'GBP', 'true_at', clock_timestamp(),
        'pence', case account.provider_id when 'p-ada' then own else joint end))));
  end loop;
  perform private.finish_account_update(made, outcome, now() - interval '89 days', false);
end;
$$;
-- How many times Ada, Ben and the removed member have each been told.
create function tests.told() returns text language sql stable security definer as $$
  select string_agg((select count(*) from realtime.messages where topic = 'bank:' || tests.fixture(asked.member))::text, ' ' order by asked.member) from unnest(array[21, 22, 24]) as asked(member)
$$;
-- What Realtime asks when this person joins this member's channel.
create function tests.can_hear(person integer, membership integer) returns boolean language plpgsql as $$
declare heard boolean;
begin
  perform tests.authenticate(tests.fixture(person));
  perform set_config('realtime.topic', 'bank:' || tests.fixture(membership), true);
  select exists (select from realtime.messages where topic = 'bank:' || tests.fixture(membership)) into heard;
  perform set_config('role', 'postgres', true);
  return heard;
end;
$$;

select is(tests.told(), '0 0 0', 'nobody has been told anything yet');
select tests.refresh(1000, 5000);
select is(tests.told(), '1 1 0', 'the first refresh tells both adults once, and nobody who has left');
select tests.refresh(1000, 5000);
select tests.refresh(1000, 5000);
select is(tests.told(), '1 1 0', 'a refresh that finds the same again tells nobody');
select tests.refresh(1000, 5100);
select is(tests.told(), '2 2 0', 'a joint balance that changed tells both');
select tests.refresh(1200, 5100);
select is(tests.told(), '3 2 0', 'an account only Ada can see tells only Ada');
select tests.refresh(1200, 5200, 'limited');
select is(tests.told(), '4 3 0', 'an update cut short still tells of what it stored');
select private.set_connection_state((select connection from told), 'needs-approval');
select tests.refresh(1200, 5200, 'approve-again');
select is(tests.told(), '5 4 0', 'so does one that finds the bank has to be approved again');
select private.finish_account_update(id, 'good', now(), false) from public.account_updates;
select is(tests.told(), '5 4 0', 'an update that has already finished tells nobody again');

select is((select count(*) from realtime.messages where topic like 'bank:%' and (event <> 'changed' or not private or extension <> 'broadcast' or payload - 'id' <> '{}')), 0::bigint,
  'a message is private and says only that something changed');
select is((select count(*) from realtime.messages as sent where topic like 'bank:%' and exists (
    select from public.account_connections as made where sent.payload ->> 'id' in (made.id::text, made.household_id::text, made.membership_id::text))), 0::bigint,
  'and the ID Realtime adds to it is its own');

-- Who can listen.
select is(tests.can_hear(1, 21), true, 'Ada can hear her own');
select is(tests.can_hear(2, 22), true, 'Ben can hear his own');
select is(tests.can_hear(2, 21), false, 'Ben can''t hear Ada''s');
select is(tests.can_hear(3, 21), false, 'an outsider can''t hear Ada''s');
select is(tests.can_hear(3, 22), false, 'or Ben''s');
insert into realtime.messages (topic, extension, event, payload, private) values ('bank:' || tests.fixture(24), 'broadcast', 'changed', '{}', true);
select is(tests.can_hear(4, 24), false, 'someone who has left can''t hear the channel they had');
select is(tests.can_hear(4, 21), false, 'or anyone else''s');
select tests.anonymous();
select set_config('realtime.topic', 'bank:' || tests.fixture(21), true);
select is((select count(*) from realtime.messages), 0::bigint, 'nobody signed out can hear it');
reset role;
select tests.authenticate(tests.fixture(1));
select throws_ok($$insert into realtime.messages (topic, extension, event, payload, private) values ('bank:' || tests.fixture(21), 'broadcast', 'changed', '{}', true)$$,
  '42501', null, 'no browser can send');
select throws_ok('select * from private.told_members', '42501', null, 'or read who was told');
reset role;
set local role service_role;
select throws_ok('select * from private.told_members', '42501', null, 'nor can the functions');
select throws_ok('select private.account_rows(tests.fixture(11), tests.fixture(21))', '42501', null, 'which can''t read anyone''s rows either');
reset role;

-- Ben leaves with his channel still open.
update public.household_memberships set revoked_at = now() where id = tests.fixture(22);
select is(tests.can_hear(2, 22), false, 'once removed, Ben can''t listen again');
select tests.refresh(1200, 5300);
select is(tests.told(), '6 4 1', 'and nothing more is sent to the channel he had');

-- Telling fails.
create temporary table was (definition text);
insert into was select pg_get_functiondef('private.account_rows(uuid, uuid)'::regprocedure);
create or replace function private.account_rows(target_household uuid, target_membership uuid) returns jsonb language plpgsql stable as $$ begin raise exception 'broken'; end; $$;
select lives_ok('select tests.refresh(1200, 5400)', 'a refresh is kept when the screens can''t be told');
select is((select outcome from public.account_updates order by started_at desc limit 1), 'good', 'and is recorded as good');
select is((select pence from private.balance_readings order by received_at desc limit 1), 5400::bigint, 'with what it stored');
select is(tests.told(), '6 4 1', 'nobody was told');
do $$ begin execute (select definition from was); end; $$;
select tests.refresh(1200, 5400);
select is(tests.told(), '7 4 1', 'and the next refresh tells them, though it found nothing new');

select * from finish();
rollback;
