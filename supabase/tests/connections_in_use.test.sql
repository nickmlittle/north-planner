begin;
create extension if not exists pgtap with schema extensions;
\ir household_helpers.sql
select no_plan();

-- A connection that feeds something linked is in use, whoever's setup linked it, and Undo is offered only for what is still linked.
create function tests.fixture(id integer) returns uuid language sql immutable as $$
  select ('7c000000-0000-0000-0000-' || lpad(id::text, 12, '0'))::uuid
$$;
insert into auth.users (id) select tests.fixture(i) from generate_series(1, 2) i;
insert into public.household_spaces (id, timezone) values (tests.fixture(11), 'Europe/London');
insert into public.household_budgets (household_id, document, revision) values (tests.fixture(11),
  '{"version":4,"budget":{"accounts":[{"id":"joint"}],"pots":[{"id":"spare","accountId":"joint","main":true},{"id":"bills","accountId":"joint"},{"id":"food","accountId":"joint"}]}}', 1);
insert into private.household_persistence_activation (household_id, activated_at) values (tests.fixture(11), now());
insert into public.household_memberships (id, household_id, user_id, role, adult_id) values
  (tests.fixture(21), tests.fixture(11), tests.fixture(1), 'owner', 'ada'), (tests.fixture(22), tests.fixture(11), tests.fixture(2), 'member', 'ben');
create temporary table made (name text primary key, id uuid);
grant select, insert, update, delete on made to authenticated, service_role;
create function pg_temp.made(name text) returns uuid language sql stable as $$ select made.id from made where made.name = $1 $$;
-- Ada's connects first, so it feeds the joint account. Ben's sees the same account.
insert into made select row.name, (private.begin_connection(tests.fixture(row.person), tests.fixture(11), tests.fixture(row.person + 20), 'made-up', 'hash-' || row.name, now() + interval '15 minutes') ->> 'connection_id')::uuid
  from (values ('ada', 1), ('ben', 2)) as row(name, person);
select private.save_connection_tokens(pg_temp.made(name), 'person-' || name, 'token-' || name, 'token-r', now() + interval '30 hours') from unnest(array['ada', 'ben']) as name;
select private.take_refresh_lock(pg_temp.made('ada'), tests.fixture(51), 600);
select private.save_source_accounts(pg_temp.made('ada'), tests.fixture(51), '[{"provider_id":"p-joint","kind":"current","currency":"GBP","joint":true,"closed":false,"owner_ids":["person-ada","person-ben"],
  "pots":[{"provider_id":"p-bills","name":"Bills","closed":false,"spent_from_directly":false},{"provider_id":"p-food","name":"Food","closed":false,"spent_from_directly":false}]}]');
insert into made select name, id from private.source_pots;
insert into made select 'account', id from private.source_accounts;
update public.account_connections set state = 'active', last_good_update_at = now() - interval '1 hour';

create function pg_temp.start() returns void language sql as $$
  insert into made select 'setup', (public.read_setup(pg_temp.made('ada'), tests.fixture(21), now()) #>> '{setup,id}')::uuid on conflict (name) do update set id = excluded.id
$$;
create function pg_temp.link(source text, north text, kind text default 'pot') returns void language sql as $$
  select public.finish_setup(pg_temp.made('setup'), tests.fixture(21), (select last_good_update_at from public.account_connections where id = pg_temp.made('ada')),
    jsonb_build_array(jsonb_build_object('source_kind', kind, 'source_id', pg_temp.made(source), 'north_id', north)), '[]', '[]', '[]', '[]')
$$;
create function pg_temp.connection(name text) returns jsonb language sql stable as $$
  select row.value from jsonb_array_elements(public.read_account_rows(tests.fixture(11), tests.fixture(21)) -> 'connections') as row(value) where (row.value ->> 'id')::uuid = pg_temp.made($1)
$$;

select ok(not has_function_privilege(name, 'private.feeds_linked(uuid)', 'execute') and not has_function_privilege(name, 'private.links_from_setup(uuid)', 'execute')
  and not has_function_privilege(name, 'private.unfinished_ends_at(uuid)', 'execute'), name || ' cannot call the parts') from unnest(array['anon', 'authenticated', 'service_role']) as name;
select ok(has_function_privilege('service_role', 'private.idle_connections()', 'execute') and not has_function_privilege('authenticated', 'private.idle_connections()', 'execute'), 'only the daily run names the idle ones');

-- Ada links Bills, then the joint account moves to being fed by Ben's connection, which has no setup of its own.
select tests.authenticate(tests.fixture(1));
select pg_temp.start();
select pg_temp.link('Bills', 'bills');
select is(pg_temp.connection('ada') #> '{finished_setup,can_undo}', 'true'::jsonb, 'a setup with a pot still linked can be undone');
reset role;
update private.source_accounts set fed_by_connection_id = pg_temp.made('ben');
update public.account_connections set created_at = now() - interval '31 days';
select tests.authenticate(tests.fixture(1));
select is(pg_temp.connection('ben') -> 'ends_at', 'null'::jsonb, 'a connection that feeds a linked joint pot has no day to end on');
reset role;
set local role service_role;
select is(private.idle_connections()::text, '[]', 'nor is it idle, though its own adult set nothing up');
select is(private.end_idle_connections(), 0, 'and the daily run leaves it');
reset role;
select is((select state from public.account_connections where id = pg_temp.made('ben')), 'active', 'so it goes on');

-- The same for an account's main balance alone.
savepoint main_only;
update private.source_pots set north_pot_id = null, counts_from = null, moved_before_pence = null, held_at_start_pence = null, linked_by_setup_id = null;
update private.source_accounts set north_account_id = 'joint', counts_from = now(), moved_before_pence = 0;
select is(private.idle_connections()::text, '[]', 'one that feeds a linked main balance isn''t idle either');
rollback to savepoint main_only;

-- A removed adult's ends whatever it feeds.
savepoint removed;
update public.household_memberships set revoked_at = now() where id = tests.fixture(22);
select ok(not exists (select from public.account_connections where id = pg_temp.made('ben') and state <> 'ended') or private.idle_connections() ? pg_temp.made('ben')::text, 'a removed adult''s is still ended');
rollback to savepoint removed;

-- Unlinked by themselves, there is nothing left to undo.
select tests.authenticate(tests.fixture(1));
select public.end_links(tests.fixture(11), tests.fixture(21), jsonb_build_array(jsonb_build_object('source_kind', 'pot', 'source_id', pg_temp.made('Bills'))));
select isnt(pg_temp.connection('ada') #> '{finished_setup,id}', null, 'its setup is still the last finished one');
select is(pg_temp.connection('ada') #> '{finished_setup,can_undo}', 'false'::jsonb, 'but with nothing it linked still linked, it can''t be undone');
reset role;
set local role service_role;
select is(private.idle_connections()::text, format('["%s"]', pg_temp.made('ben')), 'and Ben''s, feeding nothing linked, is idle again');
select is(private.end_idle_connections(), 1, 'so the daily run ends it');
reset role;
select is((select array_agg(state order by state) from public.account_connections), array['active', 'ended'], 'and only it');
select * from finish();
rollback;
