begin;
create extension if not exists pgtap with schema extensions;
\ir household_helpers.sql
select plan(55);

create function tests.fixture(id integer) returns uuid language sql immutable as $$
  select ('75000000-0000-0000-0000-' || lpad(id::text, 12, '0'))::uuid
$$;
-- The household keeps Auckland time, which is never the same as UTC.
create function tests.household_day(days integer) returns date language sql stable as $$
  select (now() at time zone 'Pacific/Auckland')::date + days
$$;

-- 1 Ada, 2 Ben, 3 an outsider, 4 a revoked member, 5 a member with no adult link.
insert into auth.users (id) select tests.fixture(i) from generate_series(1, 5) i;
insert into public.household_spaces (id, timezone) values
  (tests.fixture(11), 'Pacific/Auckland'), (tests.fixture(12), 'UTC');
create temporary table original_budget as
  select '{"version":4,"card":{"transactions":[
    {"id":"tx-ada","personId":"ada"},
    {"id":"tx-ada-2","personId":"ada"},
    {"id":"tx-ada-3","personId":"ada"},
    {"id":"tx-ben","personId":"ben"},
    {"id":"tx-unknown"}
  ]}}'::jsonb as document;
insert into public.household_budgets (household_id, document, revision) values
  (tests.fixture(11), (select document from original_budget), 41),
  (tests.fixture(12), '{"version":4}', 42);
insert into public.household_memberships (id, household_id, user_id, role, adult_id, revoked_at) values
  (tests.fixture(21), tests.fixture(11), tests.fixture(1), 'owner', 'ada', null),
  (tests.fixture(22), tests.fixture(11), tests.fixture(2), 'member', 'ben', null),
  (tests.fixture(23), tests.fixture(12), tests.fixture(3), 'owner', 'cal', null),
  (tests.fixture(24), tests.fixture(11), tests.fixture(4), 'member', 'dee', now()),
  (tests.fixture(25), tests.fixture(11), tests.fixture(5), 'member', null, null);

select ok((select relrowsecurity from pg_class where oid = 'public.household_surprises'::regclass),
  'the marks table has row level security enabled');

select tests.anonymous();
select throws_ok('select * from public.household_surprises', '42501', null,
  'anonymous callers cannot read marks');
select throws_ok($$select public.mark_household_surprise(tests.fixture(11), tests.fixture(21), 'tx-ada', null)$$,
  '42501', null, 'anonymous callers cannot mark');
select throws_ok($$select public.set_household_surprise_day(tests.fixture(11), tests.fixture(21), 'tx-ada', null)$$,
  '42501', null, 'anonymous callers cannot set a day');
select throws_ok($$select public.reveal_household_surprise(tests.fixture(11), tests.fixture(21), 'tx-ada')$$,
  '42501', null, 'anonymous callers cannot reveal');
reset role;
set local role service_role;
select throws_ok($$select public.mark_household_surprise('75000000-0000-0000-0000-000000000011', '75000000-0000-0000-0000-000000000021', 'tx-ada', null)$$,
  '42501', null, 'marking is unavailable to service_role');
reset role;

select tests.authenticate(tests.fixture(3));
select throws_ok($$select public.mark_household_surprise(tests.fixture(11), tests.fixture(23), 'tx-ada', null)$$,
  '42501', 'Household surprise unavailable', 'an outsider cannot mark');
select throws_ok($$select public.set_household_surprise_day(tests.fixture(11), tests.fixture(23), 'tx-ada', null)$$,
  '42501', 'Household surprise unavailable', 'an outsider cannot set a day');
select throws_ok($$select public.reveal_household_surprise(tests.fixture(11), tests.fixture(23), 'tx-ada')$$,
  '42501', 'Household surprise unavailable', 'an outsider cannot reveal');
reset role;

select tests.authenticate(tests.fixture(1));
select lives_ok($$select public.mark_household_surprise(tests.fixture(11), tests.fixture(21), 'tx-ada', null)$$,
  'Ada marks her own purchase');
select results_eq(
  $$select household_id, transaction_id, purchaser_adult_id, membership_id, reveal_on, reveal_at, revealed_at,
      created_at is not null from public.household_surprises$$,
  $$values (tests.fixture(11), 'tx-ada', 'ada', tests.fixture(21), null::date, null::timestamptz,
      null::timestamptz, true)$$,
  'the mark records the purchase, Ada and her membership, with no day');
select throws_ok($$select public.mark_household_surprise(tests.fixture(11), tests.fixture(22), 'tx-ada-3', null)$$,
  '42501', 'Household surprise unavailable', 'Ada cannot act through Ben''s membership');
select throws_ok($$select public.mark_household_surprise(tests.fixture(11), tests.fixture(21), 'tx-ada', null, 'ben')$$,
  '42883', null, 'marking has no purchaser override');
reset role;

select tests.authenticate(tests.fixture(3));
select is((select count(*) from public.household_surprises), 0::bigint, 'an outsider reads no marks');
reset role;

select tests.authenticate(tests.fixture(2));
select is((select purchaser_adult_id from public.household_surprises where transaction_id = 'tx-ada'), 'ada',
  'Ben reads Ada''s mark');
select throws_ok($$insert into public.household_surprises (household_id, transaction_id, purchaser_adult_id, membership_id)
    values (tests.fixture(11), 'tx-ben', 'ben', tests.fixture(22))$$,
  '42501', null, 'Ben cannot insert a mark directly');
select throws_ok($$update public.household_surprises set revealed_at = now()$$,
  '42501', null, 'Ben cannot update a mark directly');
select throws_ok($$delete from public.household_surprises$$,
  '42501', null, 'Ben cannot delete a mark directly');
select throws_ok($$select public.mark_household_surprise(tests.fixture(11), tests.fixture(22), 'tx-ada-2', null)$$,
  '22023', 'Household surprise unavailable', 'Ben cannot mark Ada''s purchase');
select throws_ok($$select public.set_household_surprise_day(tests.fixture(11), tests.fixture(22), 'tx-ada', null)$$,
  '22023', 'Household surprise unavailable', 'Ben cannot set the day on Ada''s mark');
select throws_ok($$select public.reveal_household_surprise(tests.fixture(11), tests.fixture(22), 'tx-ada')$$,
  '22023', 'Household surprise unavailable', 'Ben cannot reveal Ada''s mark');
reset role;

select tests.authenticate(tests.fixture(1));
select lives_ok($$select public.mark_household_surprise(tests.fixture(11), tests.fixture(21), 'tx-ada-2', null)$$,
  'Ada can still mark the purchase Ben tried to mark');
select lives_ok($$select public.mark_household_surprise(tests.fixture(11), tests.fixture(21), 'tx-not-saved-yet', null)$$,
  'a purchase the budget does not hold yet can be marked');
select throws_ok($$select public.mark_household_surprise(tests.fixture(11), tests.fixture(21), 'tx-unknown', null)$$,
  '22023', 'Household surprise unavailable', 'a purchase with no person cannot be marked');
select throws_ok($$select public.mark_household_surprise(tests.fixture(11), tests.fixture(21), '', null)$$,
  '22023', 'Invalid household surprise arguments', 'an empty purchase ID is refused');
select throws_ok($$select public.mark_household_surprise(tests.fixture(11), tests.fixture(21), 'tx-ada-3', tests.household_day(0))$$,
  '22023', 'Invalid household surprise day', 'a reveal day of today is refused');
select lives_ok($$select public.mark_household_surprise(tests.fixture(11), tests.fixture(21), 'tx-ada-3', tests.household_day(1))$$,
  'a reveal day of tomorrow is accepted');
select results_eq(
  $$select reveal_on, reveal_at from public.household_surprises where transaction_id = 'tx-ada-3'$$,
  $$select tests.household_day(1), tests.household_day(1)::timestamp at time zone 'Pacific/Auckland'$$,
  'the reveal instant is midnight in the household''s time zone');
select isnt((select reveal_at from public.household_surprises where transaction_id = 'tx-ada-3'),
  tests.household_day(1)::timestamp at time zone 'UTC', 'the reveal instant is not midnight UTC');

select lives_ok($$select public.mark_household_surprise(tests.fixture(11), tests.fixture(21), 'tx-ada-3', tests.household_day(9))$$,
  'marking again changes the day of a hidden mark');
select results_eq(
  $$select reveal_on, count(*) over () from public.household_surprises where transaction_id = 'tx-ada-3'$$,
  $$select tests.household_day(9), 1::bigint$$, 'marking again keeps one mark with the new day');
select throws_ok($$select public.set_household_surprise_day(tests.fixture(11), tests.fixture(21), 'tx-ada-3', tests.household_day(0))$$,
  '22023', 'Invalid household surprise day', 'the day cannot be changed to today');
select lives_ok($$select public.set_household_surprise_day(tests.fixture(11), tests.fixture(21), 'tx-ada-3', tests.household_day(2))$$,
  'Ada changes the day');
select results_eq(
  $$select reveal_on, reveal_at from public.household_surprises where transaction_id = 'tx-ada-3'$$,
  $$select tests.household_day(2), tests.household_day(2)::timestamp at time zone 'Pacific/Auckland'$$,
  'changing the day moves the reveal instant');
select lives_ok($$select public.set_household_surprise_day(tests.fixture(11), tests.fixture(21), 'tx-ada-3', null)$$,
  'Ada clears the day');
select results_eq(
  $$select reveal_on, reveal_at from public.household_surprises where transaction_id = 'tx-ada-3'$$,
  $$values (null::date, null::timestamptz)$$, 'clearing the day clears the reveal instant');
select throws_ok($$select public.set_household_surprise_day(tests.fixture(11), tests.fixture(21), 'tx-never-marked', null)$$,
  '22023', 'Household surprise unavailable', 'a day cannot be set where there is no mark');
select throws_ok($$select public.reveal_household_surprise(tests.fixture(11), tests.fixture(21), 'tx-never-marked')$$,
  '22023', 'Household surprise unavailable', 'a reveal needs a mark');

select lives_ok($$select public.reveal_household_surprise(tests.fixture(11), tests.fixture(21), 'tx-ada')$$,
  'Ada reveals her mark');
select is((select revealed_at from public.household_surprises where transaction_id = 'tx-ada'), now(),
  'the reveal records the time');
select throws_ok($$select public.set_household_surprise_day(tests.fixture(11), tests.fixture(21), 'tx-ada', tests.household_day(3))$$,
  '22023', 'Household surprise unavailable', 'a revealed mark refuses a new day');
select throws_ok($$select public.reveal_household_surprise(tests.fixture(11), tests.fixture(21), 'tx-ada')$$,
  '22023', 'Household surprise unavailable', 'a revealed mark refuses a second reveal');
select throws_ok($$select public.mark_household_surprise(tests.fixture(11), tests.fixture(21), 'tx-ada', null)$$,
  '22023', 'Household surprise unavailable', 'a revealed purchase cannot be marked again');
select results_eq(
  $$select reveal_on, revealed_at from public.household_surprises where transaction_id = 'tx-ada'$$,
  $$values (null::date, now())$$, 'the revealed mark is still there, unchanged');
reset role;

-- A reveal day that has arrived counts as revealed without anything running at midnight.
update public.household_surprises
  set reveal_on = tests.household_day(0), reveal_at = now()
  where transaction_id = 'tx-ada-2';
select tests.authenticate(tests.fixture(1));
select throws_ok($$select public.set_household_surprise_day(tests.fixture(11), tests.fixture(21), 'tx-ada-2', tests.household_day(3))$$,
  '22023', 'Household surprise unavailable', 'a mark whose day has arrived refuses a new day');
select throws_ok($$select public.reveal_household_surprise(tests.fixture(11), tests.fixture(21), 'tx-ada-2')$$,
  '22023', 'Household surprise unavailable', 'a mark whose day has arrived refuses a reveal');
select throws_ok($$select public.mark_household_surprise(tests.fixture(11), tests.fixture(21), 'tx-ada-2', null)$$,
  '22023', 'Household surprise unavailable', 'a mark whose day has arrived cannot be marked again');
reset role;

select tests.authenticate(tests.fixture(4));
select is((select count(*) from public.household_surprises), 0::bigint, 'a revoked member reads no marks');
select throws_ok($$select public.mark_household_surprise(tests.fixture(11), tests.fixture(24), 'tx-dee', null)$$,
  '42501', 'Household surprise unavailable', 'a revoked member cannot mark');
select throws_ok($$select public.set_household_surprise_day(tests.fixture(11), tests.fixture(24), 'tx-dee', null)$$,
  '42501', 'Household surprise unavailable', 'a revoked member cannot set a day');
select throws_ok($$select public.reveal_household_surprise(tests.fixture(11), tests.fixture(24), 'tx-dee')$$,
  '42501', 'Household surprise unavailable', 'a revoked member cannot reveal');
reset role;

select tests.authenticate(tests.fixture(5));
select throws_ok($$select public.mark_household_surprise(tests.fixture(11), tests.fixture(25), 'tx-later', null)$$,
  '42501', 'Household surprise unavailable', 'a member with no adult link cannot mark');
reset role;

-- Ada's membership is renewed: the old one is revoked and a new one links the same adult.
update public.household_memberships set revoked_at = now() where id = tests.fixture(21);
insert into public.household_memberships (id, household_id, user_id, role, adult_id) values
  (tests.fixture(26), tests.fixture(11), tests.fixture(1), 'owner', 'ada');
select tests.authenticate(tests.fixture(1));
select throws_ok($$select public.mark_household_surprise(tests.fixture(11), tests.fixture(21), 'tx-ada-3', null)$$,
  '42501', 'Household surprise unavailable', 'a renewed membership''s old ID is refused');
select throws_ok($$select public.mark_household_surprise(tests.fixture(11), tests.fixture(26), 'tx-ada', null)$$,
  '22023', 'Household surprise unavailable', 'a revealed purchase stays revealed after the membership is renewed');
reset role;

select results_eq($$select document, revision from public.household_budgets where household_id = tests.fixture(11)$$,
  $$select document, 41 from original_budget$$, 'marks leave the budget JSON and revision alone');

select * from finish();
rollback;
