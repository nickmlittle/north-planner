-- North turns a linked bank's moves and balances into its own records in memory, marked "bank:" in their id or by.
-- They are worked out afresh each time, so a budget carrying one is refused, as the app's decoder refuses it.
--
-- What someone said a bank move was is saved, in the optional "bankMoveAnswers". Like pins and price reminders, a bad
-- one is dropped when the budget is read and never locks it, so nothing here refuses it.
-- scripts/test-household-validation.mjs compares all of this with the app.

-- unmarked in src/domain/cardTracker.ts, the other way round.
create function private.is_from_bank(record jsonb)
returns boolean language sql immutable
return coalesce(jsonb_typeof(record) = 'object' and (
  jsonb_typeof(record -> 'id') = 'string' and starts_with(record ->> 'id', 'bank:')
  or jsonb_typeof(record -> 'by') = 'string' and starts_with(record ->> 'by', 'bank:')), false);

-- For a card section already known to have the right shape. "movedAhead" is only ever in memory.
create function private.card_has_bank_records(card jsonb)
returns boolean language sql immutable set search_path = pg_catalog, pg_temp as $$
  select card ? 'movedAhead'
    or exists (select from unnest(array['moves', 'potMoves', 'gapMoves', 'billPayments']) as list(name), jsonb_array_elements(card -> list.name) as row(value)
      where private.is_from_bank(row.value))
    or exists (select from jsonb_each(card -> 'statements') as statement(key, value), jsonb_each(statement.value -> 'ticks') as tick(key, value)
      where private.is_from_bank(tick.value))
    or exists (select from jsonb_each(card -> 'months') as month(key, value), jsonb_each(month.value -> 'coverTicks') as tick(key, value)
      where private.is_from_bank(tick.value))
    or exists (select from unnest(array['pots', 'accounts']) as list(name), jsonb_each(card -> list.name) as place(key, value)
      where private.is_from_bank(place.value -> 'checkedBalance'))
    or exists (select from jsonb_each(card -> 'pots') as pot(key, value), jsonb_array_elements(pot.value -> 'movedOut') as row(value)
      where private.is_from_bank(row.value));
$$;

create or replace function private.v3_invalid_section(document jsonb)
returns text language plpgsql immutable set search_path = pg_catalog, pg_temp as $$
declare
  people jsonb;
  accounts jsonb;
  pots jsonb;
begin
  if not private.v3_is(document, 'object') or not coalesce(document -> 'version' in ('3'::jsonb, '4'::jsonb), false) then return 'version'; end if;
  if not private.v3_is(document #> '{workflow,setupComplete}', 'boolean') then return 'workflow'; end if;
  if not private.v3_household_valid(document -> 'household') then return 'household'; end if;
  people := private.v3_ids(document #> '{household,adults}');
  if not private.v3_is(document -> 'budget', 'object')
    or not (case document -> 'version' when '4'::jsonb then private.v4_budget_valid(document -> 'budget', people)
      else private.v3_budget_valid(document -> 'budget', people) end) then return 'budget'; end if;
  accounts := private.v3_ids(document #> '{budget,accounts}');
  pots := private.v3_ids(document #> '{budget,pots}');
  if document -> 'ticks' is not null and not private.v3_ticks_valid(document -> 'ticks') then return 'ticks'; end if;
  -- A payday tick is marked only by who made it.
  if exists (
    select from jsonb_each(document -> 'ticks') as month(key, value), jsonb_each(month.value) as tick(key, value)
    where private.is_from_bank(tick.value - 'id')
  ) then return 'ticks'; end if;
  if document -> 'card' is not null
    and not private.v3_card_valid(document -> 'card', accounts, pots, people) then return 'card'; end if;
  if document -> 'card' is not null and private.card_has_bank_records(document -> 'card') then return 'card'; end if;
  if document -> 'bills' is not null and not private.v3_bills_valid(document -> 'bills') then return 'bills'; end if;
  if document -> 'scenarios' is not null and not private.v3_scenarios_valid(document -> 'scenarios') then return 'scenarios'; end if;
  return null;
end;
$$;

revoke all on function private.is_from_bank(jsonb), private.card_has_bank_records(jsonb) from public, anon, authenticated, service_role;
