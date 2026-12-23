begin;
create extension if not exists pgtap with schema extensions;
\ir household_helpers.sql
select plan(15);

create function tests.fixture(id integer) returns uuid language sql immutable as $$
  select ('79000000-0000-0000-0000-' || lpad(id::text, 12, '0'))::uuid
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
create function tests.made(who text) returns uuid language sql stable as $$ select made.id from made where made.who = $1 $$;
select private.save_connection_tokens(tests.made('ada'), 'person-ada', 'token-a', 'token-r', now() + interval '30 hours');
select private.save_connection_tokens(tests.made('ben'), 'person-ben', 'token-b', 'token-s', now() + interval '30 hours');
select private.set_connection_state(tests.made('ada'), 'catching-up');
select private.take_refresh_lock(tests.made('ada'), tests.fixture(51), 600);

create function tests.finish_one(outcome text) returns void language sql as $$
  select private.finish_account_update(private.start_account_update(tests.made('ada'), tests.fixture(51)), outcome, now() - interval '89 days', false)
$$;
-- What Ben's screen reads of each connection.
create function tests.failing() returns text language plpgsql as $$
declare said text;
begin
  perform tests.authenticate(tests.fixture(2));
  select string_agg(row.value ->> 'failing', ' ' order by row.value ->> 'adult_id') into said
    from jsonb_array_elements(public.read_account_rows(tests.fixture(11), tests.fixture(22)) -> 'connections') as row(value);
  perform set_config('role', 'postgres', true);
  return said;
end;
$$;
grant select on made to authenticated;
create function tests.told() returns bigint language sql stable security definer as $$ select count(*) from realtime.messages where topic = 'bank:' || tests.fixture(22) $$;

select is(tests.failing(), 'false false', 'a connection never read isn''t failing');
select tests.finish_one('failed');
select tests.finish_one('failed');
select tests.finish_one('failed');
select is(tests.failing(), 'true false', 'three that failed count though none was ever good, and only for that connection');
select tests.finish_one('good');
select is(tests.failing(), 'false false', 'a good one ends it');
create temporary table before as select tests.told() as count;
select tests.finish_one('failed');
select tests.finish_one('failed');
select is(tests.failing(), 'false false', 'two aren''t enough');
select is(tests.told() - (select count from before), 0::bigint, 'and nobody is told of them');
select tests.finish_one('limited');
select is(tests.failing(), 'false false', 'one the bank put off isn''t a failure');
select private.start_account_update(tests.made('ada'), tests.fixture(51));
select is(tests.failing(), 'false false', 'nor is one still running');
select tests.finish_one('failed');
select is(tests.failing(), 'true false', 'and neither breaks the run, so the third counts');
select is(tests.told() - (select count from before), 1::bigint, 'the open screens are told when it starts to fail');
select tests.finish_one('failed');
select is(tests.failing(), 'true false', 'a fourth is the same');
select is(tests.told() - (select count from before), 1::bigint, 'and isn''t news');
select tests.finish_one('good');
select is(tests.failing(), 'false false', 'a good one ends it again');
select is(tests.told() - (select count from before), 2::bigint, 'which the screens are told');

select tests.authenticate(tests.fixture(1));
select throws_ok('select private.is_failing(tests.fixture(99))', '42501', null, 'no browser can ask directly');
reset role;
set local role service_role;
select throws_ok('select private.is_failing(null)', '42501', null, 'nor can the functions');
reset role;

select * from finish();
rollback;
