begin;
create extension if not exists pgtap with schema extensions;
\ir household_helpers.sql
select plan(49);

-- Who can reach the moves North makes. What the functions do is proved in scripts/transfer-stories.mjs, through the server's own code.
create temporary table made_tables (name text);
insert into made_tables values ('transfer_permissions'), ('pot_transfers'), ('transfer_halves'), ('transfer_known_moves');
grant select on made_tables to anon, authenticated, service_role;

select is((select relrowsecurity from pg_class where oid = ('private.' || name)::regclass), true, name || ' has row level security enabled') from made_tables;
select tests.anonymous();
select throws_ok(format('select * from private.%I', name), '42501', null, 'anonymous callers cannot read ' || name) from made_tables;
reset role;
select tests.authenticate('77000000-0000-0000-0000-000000000001');
select throws_ok(format('select * from private.%I', name), '42501', null, 'signed-in people cannot read ' || name) from made_tables;
select throws_ok(format('delete from private.%I', name), '42501', null, 'or change ' || name) from made_tables;
reset role;
set local role service_role;
select throws_ok(format('select * from private.%I', name), '42501', null, 'the functions cannot read the table ' || name) from made_tables;
select throws_ok(format('insert into private.%I default values', name), '42501', null, 'or write to ' || name) from made_tables;
reset role;

create temporary table made_functions as
  select oid, proname::text as name from pg_proc where pronamespace = 'private'::regnamespace
    and (proname like '%transfer%' or proname in ('half_is_clear', 'half_settles_at', 'half_is_settled', 'bank_record', 'drawn_from_now', 'made_by_hand', 'note_known_moves', 'north_record', 'north_marks', 'is_out_of_date', 'try_refresh_lock', 'is_unfinished', 'moved_today', 'tell_household', 'ends_are_linked', 'note_own_moves', 'save_bank_rows', 'bank_rows', 'account_rows'));
select is((select count(*) from made_functions where has_function_privilege('anon', oid, 'execute') or has_function_privilege('authenticated', oid, 'execute')), 0::bigint,
  'no browser can run any of the functions');
select is((select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname like '%transfer%'), 0::bigint, 'and none of them is in the public schema');
select set_eq($$select name from made_functions where has_function_privilege('service_role', oid, 'execute')$$,
  array['turn_on_transfers', 'turn_off_transfers', 'begin_transfers', 'begin_transfer_again', 'leave_transfer', 'pause_transfers', 'claim_transfer_half',
    'try_refresh_lock', 'note_transfer_answer', 'end_transfer_work', 'transfers_waiting'], 'the server can run only what it needs');
select ok(has_function_privilege('service_role', 'private.save_account_rows(uuid, uuid, uuid, jsonb)', 'execute')
  and not has_function_privilege('service_role', 'private.save_bank_rows(uuid, uuid, uuid, jsonb)', 'execute'), 'and can save rows only where North’s own moves are looked for');
select is((select count(*) from made_functions join pg_proc using (oid) where not coalesce(proconfig::text like '%search_path=%', false) and proname <> 'transfer_limits'), 0::bigint, 'each has a fixed search path');
select results_eq('select per_move_pence, per_day_pence from private.transfer_limits()', 'values (1000000::bigint, 5000000::bigint)', '£10,000 a move and £50,000 a day');

-- A key can't hold a colon, and a half can't be saved twice under one.
insert into auth.users (id) values ('77000000-0000-0000-0000-000000000001');
insert into public.household_spaces (id, timezone) values ('77000000-0000-0000-0000-000000000011', 'Europe/London');
insert into public.household_memberships (id, household_id, user_id, role, adult_id) values ('77000000-0000-0000-0000-000000000021', '77000000-0000-0000-0000-000000000011', '77000000-0000-0000-0000-000000000001', 'owner', 'ada');
insert into public.account_connections (id, household_id, membership_id, provider) values ('77000000-0000-0000-0000-000000000031', '77000000-0000-0000-0000-000000000011', '77000000-0000-0000-0000-000000000021', 'monzo');
insert into private.pot_transfers (id, household_id, membership_id, connection_id, process, place, from_kind, to_kind, pence, working_until)
  values ('77000000-0000-0000-0000-000000000041', '77000000-0000-0000-0000-000000000011', '77000000-0000-0000-0000-000000000021', '77000000-0000-0000-0000-000000000031', 'amex', 1, 'pot', 'pot', 1, now());
insert into private.transfer_halves (transfer_id, half, key, direction) values ('77000000-0000-0000-0000-000000000041', 1, 'north-one', 'withdraw');
select throws_ok($$insert into private.transfer_halves (transfer_id, half, key, direction) values ('77000000-0000-0000-0000-000000000041', 2, 'north:two', 'deposit')$$, '23514', null, 'a key has no colon');
select throws_ok($$insert into private.transfer_halves (transfer_id, half, key, direction) values ('77000000-0000-0000-0000-000000000041', 2, 'north-one', 'deposit')$$, '23505', null, 'and belongs to one half');

-- When the bank's record has had long enough: to try again with the same key, and to use a new one.
create function tests.clear_after(half_answer text, answered interval, read interval, for_new_key boolean, unclear interval default null) returns boolean language plpgsql as $$
declare account uuid;
begin
  insert into private.source_accounts (household_id, provider, kind, currency, joint, closed, read_up_to)
    values ('77000000-0000-0000-0000-000000000011', 'monzo', 'current', 'GBP', true, false, now() + read) returning id into account;
  update private.pot_transfers set source_account_id = account;
  update private.transfer_halves set attempted_at = now(), answered_at = now() + answered, answer = half_answer, unclear_at = now() + unclear;
  return (select private.half_is_clear(held, for_new_key) from private.transfer_halves as held);
end;
$$;
select is(tests.clear_after('refused', '1 second', '5 seconds', false), false, 'a record read too soon after a no settles nothing');
select is(tests.clear_after('refused', '1 second', '7 seconds', false), true, 'one read well after it does');
select is(tests.clear_after('refused', '1 second', '7 seconds', true), true, 'and is enough for a new key');
select is(tests.clear_after('refused', '1 second', '7 seconds', true, '-30 seconds'), false, 'but not when an earlier try was unclear');
select is(tests.clear_after('refused', '1 second', '569 seconds', true, '-30 seconds'), false, 'or for ten minutes after it');
select is(tests.clear_after('refused', '1 second', '571 seconds', true, '-30 seconds'), true, 'and no longer than that');
select is(tests.clear_after(null, null, '34 seconds', false), false, 'a call with no answer is given as long as it may have been out');
select is(tests.clear_after(null, null, '36 seconds', false), true, 'and may then be tried again');
select is(tests.clear_after(null, null, '629 seconds', true), false, 'but not with a new key');
select is(tests.clear_after(null, null, '631 seconds', true), true, 'for ten minutes more');
select is(tests.clear_after('accepted', '1 second', '120 seconds', false), false, 'a yes is believed for two minutes');
select is(tests.clear_after('accepted', '1 second', '122 seconds', false), true, 'and no longer');
select is(tests.clear_after('accepted', '1 second', '600 seconds', true), false, 'but a new key waits ten after one');
select is(tests.clear_after('accepted', '1 second', '602 seconds', true), true, 'and then is allowed');

-- Waiting for the connection leaves whoever has it alone.
select is(private.try_refresh_lock('77000000-0000-0000-0000-000000000031', '77000000-0000-0000-0000-000000000051', 60), true, 'a free connection is taken');
select is(private.try_refresh_lock('77000000-0000-0000-0000-000000000031', '77000000-0000-0000-0000-000000000052', 60), false, 'and one that is held isn''t');
select is(private.release_refresh_lock('77000000-0000-0000-0000-000000000031', '77000000-0000-0000-0000-000000000051'), false, 'and whoever has it isn''t asked for another refresh');
select * from finish();
rollback;
