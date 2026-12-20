-- The database's copy of North's v3 document contract: decodeBudgetDocument in
-- src/domain/budgetDocument.ts and the validators it calls. It only checks the
-- stored document; the decoder's transforms (folding main balances, dropping
-- planChecks) stay in the app. scripts/test-household-validation.mjs compares the
-- two, so change them together.
--
-- A missing key is SQL null and a stored null is jsonb 'null', which keeps the
-- decoder's difference between absent and null. Every predicate returns true or
-- false, never null.
--
-- Predicates that run for each row avoid a SET clause, which would cost more than
-- the check and stop them inlining: a save validates two whole documents inside
-- the API role's statement timeout. The "return" bodies are bound when created,
-- and the plpgsql ones run under the search_path their entry point sets.

create function private.v3_is(value jsonb, kind text)
returns boolean language sql immutable
return coalesce(jsonb_typeof(value) = kind, false);

create function private.v3_optional(value jsonb, kind text)
returns boolean language sql immutable
return value is null or coalesce(jsonb_typeof(value) = kind, false);

-- A JavaScript number: the nearest double, or null for anything else. The cast
-- refuses magnitudes a double cannot hold, so very large values become infinity,
-- and very small ones keep their sign at 1e-307. Only those JavaScript reads as
-- zero, at or under half the smallest double, become zero.
create function private.v3_number(value jsonb)
returns double precision language sql immutable
return case
    when jsonb_typeof(value) is distinct from 'number' then null
    when abs(value::numeric) > 1e308 then 'Infinity'::double precision * sign(value::numeric)::double precision
    when abs(value::numeric) <= 2.470328229206232720882843964341107e-324 then 0::double precision
    when abs(value::numeric) < 1e-307 then 1e-307::double precision * sign(value::numeric)::double precision
    else value::numeric::double precision
  end;

-- Number.isSafeInteger, with optional bounds. Checked in numeric: a conversion to
-- double would round a tiny fraction to a whole number.
create function private.v3_int(
  value jsonb, low numeric default -9007199254740991, high numeric default 9007199254740991
)
returns boolean language sql immutable
return case when jsonb_typeof(value) = 'number'
    then value::numeric = trunc(value::numeric)
      and abs(value::numeric) <= 9007199254740991
      and value::numeric >= low and value::numeric <= high
    else false
  end;

create function private.v3_one_of(value jsonb, variadic allowed text[])
returns boolean language sql immutable
return coalesce(jsonb_typeof(value) = 'string' and (value #>> '{}') = any(allowed), false);

create function private.v3_matches(value jsonb, pattern text)
returns boolean language sql immutable
return coalesce(jsonb_typeof(value) = 'string' and (value #>> '{}') ~ pattern, false);

-- String.prototype.trim: JavaScript's white space and line terminators.
create function private.v3_trim(value text)
returns text language sql immutable
return regexp_replace(value,
    '^[\u0009-\u000D\u0020\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF]+|[\u0009-\u000D\u0020\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF]+$',
    '', 'g');

create function private.v3_named(value jsonb)
returns boolean language sql immutable
return coalesce(jsonb_typeof(value) = 'string' and private.v3_trim(value #>> '{}') <> '', false);

-- A string that is one of the keys of a set built by v3_ids.
create function private.v3_ref(known jsonb, value jsonb)
returns boolean language sql immutable
return coalesce(jsonb_typeof(value) = 'string' and known ? (value #>> '{}'), false);

-- The set of IDs of a list of records, or null unless every ID is present and distinct.
create function private.v3_ids(rows jsonb)
returns jsonb language plpgsql immutable set search_path = pg_catalog, pg_temp as $$
declare
  known jsonb;
  total bigint;
begin
  if not private.v3_is(rows, 'array') then return null; end if;
  if exists (
    select from jsonb_array_elements(rows) as entry(value)
    where not private.v3_is(entry.value -> 'id', 'string') or entry.value ->> 'id' = ''
  ) then return null; end if;
  select coalesce(jsonb_object_agg(entry.value ->> 'id', true), '{}'), count(*) into known, total
    from jsonb_array_elements(rows) as entry(value);
  if total <> (select count(*) from jsonb_object_keys(known)) then return null; end if;
  return known;
end;
$$;

create function private.v3_month(value text)
returns boolean language sql immutable
return coalesce(value ~ '^[0-9]{4}-(0[1-9]|1[0-2])$', false);

-- validIsoDate: a real calendar date, including year zero.
create function private.v3_iso_date(value text)
returns boolean language plpgsql immutable as $$
declare
  year integer;
  month integer;
  day integer;
begin
  if value is null or value !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then return false; end if;
  year := substr(value, 1, 4)::integer;
  month := substr(value, 6, 2)::integer;
  day := substr(value, 9, 2)::integer;
  return month between 1 and 12 and day between 1 and case
    when month in (4, 6, 9, 11) then 30
    when month <> 2 then 31
    when year % 4 = 0 and (year % 100 <> 0 or year % 400 = 0) then 29
    else 28
  end;
end;
$$;

create function private.v3_destination(value jsonb, accounts jsonb, pots jsonb)
returns boolean language sql immutable
return coalesce(jsonb_typeof(value) = 'object' and case value -> 'kind'
    when '"account"'::jsonb then private.v3_ref(accounts, value -> 'accountId')
    when '"pot"'::jsonb then private.v3_ref(pots, value -> 'potId')
  end, false);

create function private.v3_household_valid(household jsonb)
returns boolean language plpgsql immutable set search_path = pg_catalog, pg_temp as $$
begin
  if not private.v3_is(household, 'object') or not private.v3_is(household -> 'name', 'string') then return false; end if;
  if private.v3_ids(household -> 'adults') is null then return false; end if;
  return not exists (
    select from jsonb_array_elements(household -> 'adults') as adult(value)
    where not private.v3_is(adult.value -> 'name', 'string')
  );
end;
$$;

create function private.v3_bill_valid(bill jsonb, frequency jsonb)
returns boolean language plpgsql immutable as $$
begin
  if not private.v3_is(bill, 'object') or not private.v3_one_of(bill -> 'paidBy', 'direct-debit', 'card') then return false; end if;
  if bill -> 'cardId' is not null and (bill ->> 'paidBy' <> 'card'
    or not private.v3_is(bill -> 'cardId', 'string') or bill ->> 'cardId' = '') then return false; end if;
  if not (private.v3_one_of(bill -> 'day', 'last') or private.v3_int(bill -> 'day', 1, 28)) then return false; end if;
  if frequency = '"annually"'::jsonb then
    return private.v3_int(bill -> 'month', 1, 12) and (bill -> 'remindWeeks' is null
      or private.v3_int(bill -> 'remindWeeks', 0, 8) and private.v3_number(bill -> 'remindWeeks') in (0, 2, 4, 6, 8));
  end if;
  return bill -> 'month' is null and bill -> 'remindWeeks' is null;
end;
$$;

create function private.v3_item_valid(item jsonb, categories jsonb, accounts jsonb, pots jsonb, people jsonb)
returns boolean language plpgsql immutable as $$
declare
  shares jsonb := item -> 'customShares';
  contributions jsonb := item -> 'contributions';
  entry double precision;
begin
  if not private.v3_named(item -> 'name')
    or not private.v3_ref(categories, item -> 'categoryId')
    or not private.v3_int(item -> 'entryAmountPence', 0)
    or not private.v3_one_of(item -> 'frequency', 'monthly', 'annually')
    or not private.v3_int(item -> 'amountPence')
    or not private.v3_destination(item -> 'destination', accounts, pots)
    or not private.v3_one_of(item -> 'funding', 'proportional', 'equal', 'custom', 'single', 'fixed')
    or item -> 'singleFunderId' is not null and not private.v3_ref(people, item -> 'singleFunderId')
  then return false; end if;

  -- Math.round(entry / 12) for a yearly item.
  entry := private.v3_number(item -> 'entryAmountPence');
  if private.v3_number(item -> 'amountPence') <> (case item ->> 'frequency'
    when 'annually' then floor(entry / 12 + 0.5) else entry end) then return false; end if;

  -- The decoder reads shares with Object.values, so a number or boolean has none.
  if shares is not null then
    case jsonb_typeof(shares)
      when 'null' then return false;
      when 'string' then
        if shares <> '""'::jsonb then return false; end if;
      when 'object' then
        if exists (
          select from jsonb_each(shares) as share(person, value)
          where not coalesce(private.v3_number(share.value) >= 0 and private.v3_number(share.value) < 'Infinity', false)
            or not people ? share.person
        ) then return false; end if;
      when 'array' then
        if exists (
          select from jsonb_array_elements(shares) with ordinality as share(value, position)
          where not coalesce(private.v3_number(share.value) >= 0 and private.v3_number(share.value) < 'Infinity', false)
            or not people ? (share.position - 1)::text
        ) then return false; end if;
      else null;
    end case;
  end if;

  if contributions is not null then
    if not private.v3_is(contributions, 'array') then return false; end if;
    if exists (
      select from jsonb_array_elements(contributions) as part(value)
      where not private.v3_ref(people, part.value -> 'personId') or not private.v3_int(part.value -> 'amountPence', 0)
    ) then return false; end if;
    if (select count(distinct part.value ->> 'personId' collate "C") <> count(*)
      from jsonb_array_elements(contributions) as part(value)) then return false; end if;
  end if;
  if item ->> 'funding' = 'fixed' then
    if contributions is null then return false; end if;
    if (select coalesce(sum((part.value ->> 'amountPence')::numeric), 0) from jsonb_array_elements(contributions) as part(value))
      <> (item ->> 'amountPence')::numeric then return false; end if;
  end if;

  return item -> 'bill' is null or private.v3_bill_valid(item -> 'bill', item -> 'frequency');
end;
$$;

create function private.v3_items_valid(items jsonb, categories jsonb, accounts jsonb, pots jsonb, people jsonb)
returns boolean language plpgsql immutable set search_path = pg_catalog, pg_temp as $$
begin
  if private.v3_ids(items) is null then return false; end if;
  return not exists (
    select from jsonb_array_elements(items) as item(value)
    where not private.v3_item_valid(item.value, categories, accounts, pots, people)
  );
end;
$$;

create function private.v3_policy_valid(policy jsonb, accounts jsonb, pots jsonb)
returns boolean language sql immutable
return private.v3_is(policy, 'object')
    and private.v3_one_of(policy -> 'mode', 'all-income', 'live-on')
    and private.v3_int(policy -> 'liveOnPence', 0)
    and (policy -> 'surplusDestination' is null or private.v3_destination(policy -> 'surplusDestination', accounts, pots));

create function private.v3_budget_valid(budget jsonb, people jsonb)
returns boolean language plpgsql immutable set search_path = pg_catalog, pg_temp as $$
declare
  categories jsonb := private.v3_ids(budget -> 'categories');
  accounts jsonb := private.v3_ids(budget -> 'accounts');
  pots jsonb := private.v3_ids(budget -> 'pots');
  month text;
  snapshot jsonb;
  policy jsonb;
  rule jsonb;
  source jsonb;
  amount jsonb;
begin
  if categories is null or accounts is null or pots is null then return false; end if;

  if exists (
    select from jsonb_array_elements(budget -> 'categories') as category(value)
    where not private.v3_named(category.value -> 'name')
  ) then return false; end if;
  -- Names are unique ignoring case and surrounding space, lower-cased as JavaScript does.
  if (select count(distinct lower(private.v3_trim(category.value ->> 'name') collate "und-x-icu") collate "C") <> count(*)
    from jsonb_array_elements(budget -> 'categories') as category(value)) then return false; end if;

  for source in select value from jsonb_array_elements(budget -> 'accounts') loop
    if not private.v3_named(source -> 'name')
      or not private.v3_is(source -> 'ownerPersonIds', 'array')
      or not private.v3_optional(source -> 'provider', 'string')
      or source -> 'accountTypeId' is not null and not private.v3_one_of(source -> 'accountTypeId', 'current-account',
        'savings-account', 'cash-isa', 'stocks-shares-isa', 'mortgage', 'credit-card', 'loan', 'pension', 'other')
      or not private.v3_optional(source -> 'legacyOwner', 'string')
    then return false; end if;
    if exists (
      select from jsonb_array_elements(source -> 'ownerPersonIds') as owner(value)
      where not private.v3_ref(people, owner.value)
    ) then return false; end if;
  end loop;

  if exists (
    select from jsonb_array_elements(budget -> 'pots') as pot(value)
    where not private.v3_named(pot.value -> 'name')
      or not private.v3_ref(accounts, pot.value -> 'accountId')
      or pot.value -> 'kind' is not null and not private.v3_one_of(pot.value -> 'kind', 'spending', 'savings', 'credit-card')
      or pot.value -> 'main' is not null and pot.value -> 'main' <> 'true'::jsonb
  ) then return false; end if;
  if (select count(distinct pot.value ->> 'accountId' collate "C") <> count(*)
    from jsonb_array_elements(budget -> 'pots') as pot(value)
    where pot.value -> 'main' = 'true'::jsonb) then return false; end if;

  if not private.v3_is(budget -> 'snapshots', 'object') then return false; end if;
  if budget -> 'importedBaseline' is not null
    and not private.v3_items_valid(budget -> 'importedBaseline', categories, accounts, pots, people) then return false; end if;
  for month, snapshot in select * from jsonb_each(budget -> 'snapshots') loop
    if not private.v3_month(month) or not private.v3_is(snapshot, 'object')
      or not private.v3_items_valid(snapshot -> 'items', categories, accounts, pots, people)
      or not private.v3_optional(snapshot -> 'imported', 'boolean') then return false; end if;
  end loop;

  if not private.v3_is(budget -> 'incomePolicies', 'array') then return false; end if;
  for policy in select value from jsonb_array_elements(budget -> 'incomePolicies') loop
    if not private.v3_ref(people, policy -> 'personId')
      or not private.v3_policy_valid(policy -> 'base', accounts, pots)
      or not private.v3_is(policy -> 'changes', 'object') then return false; end if;
    for month, rule in select * from jsonb_each(policy -> 'changes') loop
      if not private.v3_month(month) or not private.v3_policy_valid(rule, accounts, pots) then return false; end if;
    end loop;
  end loop;

  if private.v3_ids(budget -> 'incomeSources') is null then return false; end if;
  for source in select value from jsonb_array_elements(budget -> 'incomeSources') loop
    if not private.v3_optional(source -> 'landsInAccountId', 'string')
      or not private.v3_ref(people, source -> 'personId')
      or not private.v3_named(source -> 'name')
      or not private.v3_one_of(source -> 'type', 'employment', 'additional')
      or not private.v3_int(source -> 'baseAmountPence', 0)
      or source -> 'baseEffectiveFrom' is not null and not private.v3_month(source ->> 'baseEffectiveFrom')
      or source -> 'baseEffectiveFrom' is not null and not private.v3_is(source -> 'baseEffectiveFrom', 'string')
      or not private.v3_is(source -> 'changes', 'object')
      or source -> 'liveOnPence' is not null and not private.v3_int(source -> 'liveOnPence', 0)
      or source -> 'surplusDestination' is not null
        and not private.v3_destination(source -> 'surplusDestination', accounts, pots)
      or source -> 'payday' is not null and not (private.v3_is(source -> 'payday', 'object')
        and private.v3_int(source #> '{payday,day}', 1, 31)
        and private.v3_one_of(source #> '{payday,ifNotWorkingDay}', 'previous', 'next'))
    then return false; end if;
    for month, amount in select * from jsonb_each(source -> 'changes') loop
      if not private.v3_month(month) or not private.v3_int(amount, 0) then return false; end if;
    end loop;
  end loop;
  return true;
end;
$$;

create function private.v3_ticks_valid(ticks jsonb)
returns boolean language plpgsql immutable set search_path = pg_catalog, pg_temp as $$
declare
  month text;
  steps jsonb;
begin
  if not private.v3_is(ticks, 'object') then return false; end if;
  for month, steps in select * from jsonb_each(ticks) loop
    if not private.v3_month(month) or not private.v3_is(steps, 'object') then return false; end if;
    if exists (
      select from jsonb_each(steps) as step(key, tick)
      -- JavaScript's "." stops at a line terminator.
      where step.key !~ '^[^:]+:(fund|move):[^\u000A\u000D\u2028\u2029]+$'
        or not private.v3_is(step.tick, 'object')
        or not private.v3_int(step.tick -> 'amountPence', 0)
        or not private.v3_is(step.tick -> 'at', 'string')
        or not private.v3_optional(step.tick -> 'by', 'string')
        or step.tick -> 'confirmedLater' is not null and step.tick -> 'confirmedLater' <> 'true'::jsonb
    ) then return false; end if;
  end loop;
  return true;
end;
$$;

-- An optional record of card ticks: statement settle-up and month covers.
create function private.v3_card_ticks_valid(ticks jsonb)
returns boolean language plpgsql immutable as $$
begin
  if ticks is null then return true; end if;
  if not private.v3_is(ticks, 'object') then return false; end if;
  return not exists (
    select from jsonb_each(ticks) as step(key, tick)
    where not private.v3_is(step.tick, 'object') or not private.v3_int(step.tick -> 'amountPence')
      or not private.v3_is(step.tick -> 'at', 'string')
  );
end;
$$;

-- parseStatementKey: a known card's ID, the last colon, then a real date.
create function private.v3_statement_key(key text, cards jsonb)
returns boolean language sql immutable
return coalesce(key ~ '^.+:[0-9]{4}-[0-9]{2}-[0-9]{2}$' and cards ? left(key, -11) and private.v3_iso_date(right(key, 10)), false);

create function private.v3_cards_valid(cards jsonb, accounts jsonb, pots jsonb, people jsonb)
returns boolean language plpgsql immutable set search_path = pg_catalog, pg_temp as $$
declare
  card jsonb;
begin
  if private.v3_ids(cards) is null then return false; end if;
  for card in select value from jsonb_array_elements(cards) loop
    if not private.v3_named(card -> 'name')
      or not private.v3_int(card -> 'closeDay', 1, 28)
      or not private.v3_int(card -> 'dueDaysAfterClose', 0, 90)
      or not private.v3_ref(accounts, card -> 'payFromAccountId')
      or card -> 'bufferDestination' is not null and not private.v3_destination(card -> 'bufferDestination', accounts, pots)
      or not private.v3_is(card -> 'cardholders', 'array')
    then return false; end if;
    if exists (
      select from jsonb_array_elements(card -> 'cardholders') as holder(value)
      where not private.v3_is(holder.value -> 'suffix', 'string') or holder.value ->> 'suffix' = ''
        or not private.v3_ref(people, holder.value -> 'personId')
    ) then return false; end if;
    if (select count(distinct holder.value ->> 'suffix' collate "C") <> count(*)
      from jsonb_array_elements(card -> 'cardholders') as holder(value)) then return false; end if;
    if card -> 'setAside' is not null and not (private.v3_is(card -> 'setAside', 'object')
      and private.v3_ref(pots, card #> '{setAside,potId}')
      and private.v3_is(card #> '{setAside,fromCloseDate}', 'string')
      and private.v3_iso_date(card #>> '{setAside,fromCloseDate}')) then return false; end if;
  end loop;
  return true;
end;
$$;

create function private.v3_waiting_valid(waiting jsonb, entry jsonb, people jsonb)
returns boolean language plpgsql immutable as $$
declare
  note text := waiting ->> 'note';
begin
  if not private.v3_is(waiting, 'object') or entry -> 'kind' = '"payment"'::jsonb or entry -> 'sort' is not null
    or not private.v3_is(waiting -> 'at', 'string') or not private.v3_is(waiting -> 'on', 'object') then return false; end if;
  if not (private.v3_one_of(waiting #> '{on,kind}', 'discuss')
    or private.v3_one_of(waiting #> '{on,kind}', 'person') and private.v3_ref(people, waiting #> '{on,personId}'))
  then return false; end if;
  if waiting -> 'note' is null then return true; end if;
  if not private.v3_is(waiting -> 'note', 'string') then return false; end if;
  -- JavaScript counts UTF-16 units: a character outside the basic plane is two.
  return 2 * length(note) - length(regexp_replace(note, '[\U00010000-\U0010FFFF]', '', 'g')) <= 140;
end;
$$;

create function private.v3_sort_valid(sort jsonb, total jsonb, accounts jsonb, pots jsonb)
returns boolean language plpgsql immutable as $$
declare
  discount jsonb := sort -> 'discount';
  percent double precision;
begin
  if not private.v3_is(sort, 'object') or not private.v3_is(sort -> 'lines', 'array') then return false; end if;
  if jsonb_array_length(sort -> 'lines') = 0
    or not private.v3_one_of(sort -> 'by', 'rule', 'person')
    or not private.v3_optional(sort -> 'ruleId', 'string')
    or not private.v3_is(sort -> 'at', 'string')
    or not private.v3_optional(sort -> 'checkedAt', 'string') then return false; end if;
  if exists (
    select from jsonb_array_elements(sort -> 'lines') as line(value)
    where not private.v3_is(line.value, 'object')
      or not private.v3_int(line.value -> 'amountPence')
      or not private.v3_destination(line.value -> 'destination', accounts, pots)
      or not private.v3_optional(line.value -> 'item', 'string')
      or not private.v3_optional(line.value -> 'note', 'string')
      or line.value -> 'expectingBack' is not null and line.value -> 'expectingBack' <> 'true'::jsonb
      or not private.v3_optional(line.value -> 'notComingBackAt', 'string')
      or line.value -> 'originalPence' is not null and not private.v3_int(line.value -> 'originalPence', 1)
  ) then return false; end if;
  if discount is not null then
    if not private.v3_is(discount, 'object') or not private.v3_int(discount -> 'pence', 1) then return false; end if;
    if discount -> 'percent' is not null then
      percent := private.v3_number(discount -> 'percent');
      if not coalesce(percent > 0 and percent <= 100, false) then return false; end if;
    end if;
  end if;
  return (select sum((line.value ->> 'amountPence')::numeric) from jsonb_array_elements(sort -> 'lines') as line(value))
    = (total #>> '{}')::numeric;
end;
$$;

create function private.v3_transactions_valid(
  transactions jsonb, cards jsonb, accounts jsonb, pots jsonb, people jsonb
)
returns boolean language plpgsql immutable set search_path = pg_catalog, pg_temp as $$
declare
  entry jsonb;
begin
  if private.v3_ids(transactions) is null then return false; end if;
  for entry in select value from jsonb_array_elements(transactions) loop
    if not private.v3_ref(cards, entry -> 'cardId')
      or not private.v3_is(entry -> 'date', 'string') or not private.v3_iso_date(entry ->> 'date')
      or not private.v3_is(entry -> 'description', 'string')
      or not private.v3_is(entry -> 'merchant', 'string')
      or not private.v3_int(entry -> 'amountPence')
      or not private.v3_one_of(entry -> 'kind', 'purchase', 'refund', 'payment')
      or not private.v3_is(entry -> 'cardSuffix', 'string')
      or not private.v3_is(entry -> 'statementKey', 'string')
    then return false; end if;
    if not private.v3_statement_key(entry ->> 'statementKey', cards)
      or not starts_with(entry ->> 'statementKey', (entry ->> 'cardId') || ':') then return false; end if;
    if entry -> 'personId' is not null and not private.v3_ref(people, entry -> 'personId')
      or not private.v3_optional(entry -> 'amexCategory', 'string')
      or not private.v3_is(entry -> 'importedAt', 'string') then return false; end if;
    if entry -> 'waiting' is not null and not private.v3_waiting_valid(entry -> 'waiting', entry, people) then return false; end if;
    if entry -> 'refundOf' is not null and not (private.v3_is(entry -> 'refundOf', 'object')
      and private.v3_is(entry #> '{refundOf,transactionId}', 'string')
      and (entry #> '{refundOf,lineIndex}' is null or private.v3_int(entry #> '{refundOf,lineIndex}', 0)))
    then return false; end if;
    if entry -> 'sort' is not null and (entry ->> 'kind' = 'payment'
      or not private.v3_sort_valid(entry -> 'sort', entry -> 'amountPence', accounts, pots)) then return false; end if;
  end loop;
  return true;
end;
$$;

create function private.v3_rules_valid(rules jsonb, accounts jsonb, pots jsonb)
returns boolean language plpgsql immutable set search_path = pg_catalog, pg_temp as $$
declare
  rule jsonb;
  split jsonb;
begin
  if private.v3_ids(rules) is null then return false; end if;
  for rule in select value from jsonb_array_elements(rules) loop
    split := rule -> 'split';
    if not private.v3_named(rule -> 'contains')
      or not private.v3_optional(rule -> 'cardSuffix', 'string')
      or not private.v3_is(rule -> 'createdAt', 'string')
      or rule -> 'destination' is not null and not private.v3_destination(rule -> 'destination', accounts, pots)
      or rule -> 'destination' is null and split is null then return false; end if;
    if split is not null then
      if not private.v3_is(split, 'array') then return false; end if;
      if jsonb_array_length(split) = 0 then return false; end if;
      if exists (
        select from jsonb_array_elements(split) as part(value)
        where not private.v3_is(part.value, 'object')
          or not private.v3_destination(part.value -> 'destination', accounts, pots)
          or not coalesce(private.v3_number(part.value -> 'percent') > 0, false)
      ) then return false; end if;
      -- Added in order as doubles, like the decoder.
      if not (select abs(sum(private.v3_number(part.value -> 'percent') order by part.position) - 100) < 1e-9
        from jsonb_array_elements(split) with ordinality as part(value, position)) then return false; end if;
    end if;
  end loop;
  return true;
end;
$$;

-- Statements, closed months and pot tracking, each keyed by what it describes.
create function private.v3_card_records_valid(
  statements jsonb, months jsonb, tracked jsonb, cards jsonb, accounts jsonb, pots jsonb
)
returns boolean language plpgsql immutable set search_path = pg_catalog, pg_temp as $$
declare
  key text;
  entry jsonb;
  summary jsonb;
  checked jsonb;
begin
  for key, entry in select * from jsonb_each(statements) loop
    if not private.v3_statement_key(key, cards) or not private.v3_is(entry, 'object') then return false; end if;
    if not coalesce(entry -> 'cardId' = to_jsonb(left(key, -11))
      and entry -> 'closeDate' = to_jsonb(right(key, 10)), false) then return false; end if;
    summary := entry -> 'amexSummary';
    if summary is not null and not (private.v3_is(summary, 'object') and private.v3_int(summary -> 'previousPence')
      and private.v3_int(summary -> 'paymentsAndCreditsPence') and private.v3_int(summary -> 'chargesPence')
      and private.v3_int(summary -> 'totalPence') and private.v3_is(summary -> 'at', 'string')) then return false; end if;
    if not private.v3_optional(entry -> 'finalImportAt', 'string')
      or not private.v3_optional(entry -> 'settleWithoutFinalAt', 'string')
      or not private.v3_optional(entry -> 'settledAt', 'string')
      or not private.v3_card_ticks_valid(entry -> 'ticks')
      or entry -> 'frontSource' is not null and not private.v3_destination(entry -> 'frontSource', accounts, pots)
    then return false; end if;
  end loop;

  for key, entry in select * from jsonb_each(months) loop
    if not private.v3_month(key) or not private.v3_is(entry, 'object')
      or not private.v3_optional(entry -> 'closedAt', 'string')
      or not private.v3_optional(entry -> 'allInAt', 'string')
      or not private.v3_optional(entry -> 'closedBy', 'string')
      or not private.v3_optional(entry -> 'summarySeenAt', 'string')
      or not private.v3_card_ticks_valid(entry -> 'coverTicks') then return false; end if;
    if entry -> 'covers' is not null then
      if not private.v3_is(entry -> 'covers', 'array') then return false; end if;
      if exists (
        select from jsonb_array_elements(entry -> 'covers') as cover(value)
        where not private.v3_is(cover.value, 'object')
          or not private.v3_ref(pots, cover.value -> 'potId')
          or not private.v3_int(cover.value -> 'amountPence', 1)
          or not (private.v3_is(cover.value -> 'source', 'object') and private.v3_one_of(cover.value #> '{source,kind}', 'next-month')
            or private.v3_destination(cover.value -> 'source', accounts, pots))
      ) then return false; end if;
    end if;
    if entry -> 'leftovers' is not null then
      if not private.v3_is(entry -> 'leftovers', 'object') then return false; end if;
      if exists (
        select from jsonb_each(entry -> 'leftovers') as left_over(pot, pence)
        where not pots ? left_over.pot or not private.v3_int(left_over.pence)
      ) then return false; end if;
    end if;
    if entry -> 'closedSpent' is not null then
      if not private.v3_is(entry -> 'closedSpent', 'object') then return false; end if;
      if exists (
        select from jsonb_each(entry -> 'closedSpent') as spent(destination, pence) where not private.v3_int(spent.pence)
      ) then return false; end if;
    end if;
  end loop;

  for key, entry in select * from jsonb_each(tracked) loop
    if not pots ? key or not private.v3_is(entry, 'object') then return false; end if;
    if entry -> 'pace' is not null and not private.v3_one_of(entry -> 'pace', 'steady', 'none')
      or not private.v3_optional(entry -> 'carriesOver', 'boolean')
      or entry -> 'kind' is not null
        and not private.v3_one_of(entry -> 'kind', 'tracked', 'funded-only', 'saving', 'carries-over')
      or entry -> 'buildUpLimit' is not null and not coalesce(private.v3_number(entry -> 'buildUpLimit') > 0
        and private.v3_number(entry -> 'buildUpLimit') < 'Infinity', false)
      or entry -> 'keptBuildUpPence' is not null and not private.v3_int(entry -> 'keptBuildUpPence')
    then return false; end if;
    checked := entry -> 'checkedBalance';
    if checked is not null and not (private.v3_is(checked, 'object') and private.v3_int(checked -> 'pence')
      and private.v3_is(checked -> 'at', 'string')
      and (checked -> 'reason' is null or private.v3_one_of(checked -> 'reason', 'spent-outside', 'transfer-not-made', 'other'))
      and private.v3_optional(checked -> 'note', 'string') and private.v3_optional(checked -> 'by', 'string'))
    then return false; end if;
    if entry -> 'movedOut' is not null then
      if not private.v3_is(entry -> 'movedOut', 'array') then return false; end if;
      if exists (
        select from jsonb_array_elements(entry -> 'movedOut') as moved(value)
        where not private.v3_int(moved.value -> 'pence', 1) or not private.v3_is(moved.value -> 'at', 'string')
      ) then return false; end if;
    end if;
  end loop;
  return true;
end;
$$;

-- The optional lists of money moved, plus balances, up-to-date marks and imports.
create function private.v3_card_movements_valid(card jsonb, cards jsonb, accounts jsonb, pots jsonb)
returns boolean language plpgsql immutable set search_path = pg_catalog, pg_temp as $$
declare
  transactions jsonb := private.v3_ids(card -> 'transactions');
  moves jsonb := card -> 'moves';
  gap_moves jsonb := card -> 'gapMoves';
  payments jsonb := card -> 'billPayments';
  pot_moves jsonb := card -> 'potMoves';
  fronts jsonb := card -> 'fronts';
  up_to_date jsonb := card -> 'upToDate';
  balances jsonb := card -> 'accounts';
begin
  if moves is not null then
    if private.v3_ids(moves) is null then return false; end if;
    if exists (
      select from jsonb_array_elements(moves) as move(value)
      where not private.v3_ref(cards, move.value -> 'cardId')
        or not private.v3_is(move.value -> 'at', 'string')
        or not private.v3_is(move.value -> 'transactions', 'array')
        or not private.v3_optional(move.value -> 'by', 'string')
        or not private.v3_optional(move.value -> 'ticked', 'string')
    ) then return false; end if;
    if exists (
      select from jsonb_array_elements(moves) as move(value),
        jsonb_array_elements(move.value -> 'transactions') as moved(value)
      where not private.v3_ref(transactions, moved.value -> 'transactionId')
        or not private.v3_is(moved.value -> 'lines', 'array')
    ) then return false; end if;
    if exists (
      select from jsonb_array_elements(moves) as move(value),
        jsonb_array_elements(move.value -> 'transactions') as moved(value),
        jsonb_array_elements(moved.value -> 'lines') as line(value)
      where not private.v3_int(line.value -> 'amountPence')
        or not private.v3_destination(line.value -> 'destination', accounts, pots)
    ) then return false; end if;
  end if;

  if gap_moves is not null then
    if private.v3_ids(gap_moves) is null then return false; end if;
    if exists (
      select from jsonb_array_elements(gap_moves) as move(value)
      where not private.v3_ref(cards, move.value -> 'cardId')
        or not private.v3_is(move.value -> 'at', 'string')
        or not private.v3_int(move.value -> 'pence') or private.v3_number(move.value -> 'pence') = 0
        or not private.v3_destination(move.value -> 'destination', accounts, pots)
    ) then return false; end if;
  end if;

  if payments is not null then
    if not private.v3_is(payments, 'array') then return false; end if;
    if exists (
      select from jsonb_array_elements(payments) as payment(value)
      where not private.v3_is(payment.value -> 'itemId', 'string')
        or not private.v3_matches(payment.value -> 'month', '^[0-9]{4}-[0-9]{2}$')
        or not private.v3_matches(payment.value -> 'date', '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
        or not private.v3_int(payment.value -> 'pence', 1)
        or not private.v3_destination(payment.value -> 'source', accounts, pots)
        or not private.v3_is(payment.value -> 'inBalance', 'boolean')
        or not private.v3_is(payment.value -> 'at', 'string')
    ) then return false; end if;
    if (select count(distinct ((payment.value ->> 'itemId') || ':' || (payment.value ->> 'month')) collate "C") <> count(*)
      from jsonb_array_elements(payments) as payment(value)) then return false; end if;
  end if;

  if pot_moves is not null then
    if private.v3_ids(pot_moves) is null then return false; end if;
    if exists (
      select from jsonb_array_elements(pot_moves) as move(value)
      where not private.v3_is(move.value -> 'at', 'string')
        or not private.v3_int(move.value -> 'pence', 1)
        or not private.v3_destination(move.value -> 'from', accounts, pots)
        or not private.v3_destination(move.value -> 'to', accounts, pots)
    ) then return false; end if;
  end if;

  if fronts is not null then
    if private.v3_ids(fronts) is null then return false; end if;
    if exists (
      select from jsonb_array_elements(fronts) as front(value)
      where not private.v3_ref(cards, front.value -> 'cardId')
        or not private.v3_is(front.value -> 'statementKey', 'string')
        or not private.v3_is(front.value -> 'at', 'string')
        or not private.v3_destination(front.value -> 'source', accounts, pots)
        or not private.v3_is(front.value -> 'transactions', 'array')
    ) then return false; end if;
    if exists (
      select from jsonb_array_elements(fronts) as front(value)
      where not private.v3_statement_key(front.value ->> 'statementKey', cards)
        or not starts_with(front.value ->> 'statementKey', (front.value ->> 'cardId') || ':')
        or jsonb_array_length(front.value -> 'transactions') = 0
    ) then return false; end if;
    if (select count(distinct front.value ->> 'statementKey' collate "C") <> count(*)
      from jsonb_array_elements(fronts) as front(value)) then return false; end if;
    if exists (
      select from jsonb_array_elements(fronts) as front(value),
        jsonb_array_elements(front.value -> 'transactions') as covered(value)
      where not private.v3_ref(transactions, covered.value -> 'transactionId')
        or not private.v3_int(covered.value -> 'pence')
    ) then return false; end if;
  end if;

  -- Date.parse of an ISO date or time, the form North writes.
  if up_to_date is not null then
    if not private.v3_is(up_to_date, 'object') then return false; end if;
    if exists (
      select from jsonb_each(up_to_date) as mark(card, at)
      where not cards ? mark.card or not private.v3_matches(mark.at,
        '^([0-9]{4}|\+[0-9]{6})(-(0[1-9]|1[0-2])(-(0[1-9]|[12][0-9]|3[01]))?)?([T ](([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9](\.[0-9]+)?)?|24:00(:00(\.0+)?)?)(Z|[+-]([01][0-9]|2[0-3]):?[0-5][0-9])?)?$')
    ) then return false; end if;
  end if;

  if balances is not null then
    if not private.v3_is(balances, 'object') then return false; end if;
    if exists (
      select from jsonb_each(balances) as balance(account, value)
      where not accounts ? balance.account or not private.v3_is(balance.value, 'object')
        or balance.value -> 'checkedBalance' is not null and not (private.v3_is(balance.value -> 'checkedBalance', 'object')
          and private.v3_int(balance.value #> '{checkedBalance,pence}')
          and private.v3_is(balance.value #> '{checkedBalance,at}', 'string'))
    ) then return false; end if;
  end if;

  return not exists (
    select from jsonb_array_elements(card -> 'imports') as import(value)
    where not private.v3_is(import.value -> 'at', 'string')
      or not private.v3_is(import.value -> 'cardId', 'string')
      or not private.v3_is(import.value -> 'fileName', 'string')
      or not private.v3_is(import.value -> 'statementKey', 'string')
      or not private.v3_int(import.value -> 'rows', 0)
      or not private.v3_int(import.value -> 'added', 0)
      or not private.v3_int(import.value -> 'skipped', 0)
      or not private.v3_int(import.value -> 'sortedByRules', 0)
      or not private.v3_is(import.value -> 'latestDate', 'string')
      or not private.v3_is(import.value -> 'matchesSummary', 'boolean')
  );
end;
$$;

create function private.v3_card_valid(card jsonb, accounts jsonb, pots jsonb, people jsonb)
returns boolean language plpgsql immutable set search_path = pg_catalog, pg_temp as $$
declare
  cards jsonb;
begin
  if not private.v3_is(card, 'object')
    or not private.v3_is(card -> 'cards', 'array')
    or not private.v3_is(card -> 'transactions', 'array')
    or not private.v3_is(card -> 'rules', 'array')
    or not private.v3_is(card -> 'statements', 'object')
    or not private.v3_is(card -> 'months', 'object')
    or not private.v3_is(card -> 'pots', 'object')
    or not private.v3_is(card -> 'imports', 'array') then return false; end if;
  if not private.v3_cards_valid(card -> 'cards', accounts, pots, people) then return false; end if;
  cards := private.v3_ids(card -> 'cards');
  return private.v3_transactions_valid(card -> 'transactions', cards, accounts, pots, people)
    and private.v3_rules_valid(card -> 'rules', accounts, pots)
    and private.v3_card_records_valid(card -> 'statements', card -> 'months', card -> 'pots', cards, accounts, pots)
    and private.v3_card_movements_valid(card, cards, accounts, pots);
end;
$$;

create function private.v3_bills_valid(bills jsonb)
returns boolean language plpgsql immutable set search_path = pg_catalog, pg_temp as $$
begin
  if not private.v3_is(bills, 'object') or not private.v3_is(bills -> 'renewals', 'object') then return false; end if;
  if bills -> 'answers' is not null then
    if not private.v3_is(bills -> 'answers', 'object') then return false; end if;
    if exists (
      select from jsonb_each(bills -> 'answers') as answer(item, value)
      where not private.v3_is(answer.value -> 'at', 'string') or not private.v3_is(answer.value -> 'same', 'boolean')
    ) then return false; end if;
  end if;
  return not exists (
    select from jsonb_each(bills -> 'renewals') as renewal(item, date)
    where renewal.item = '' or not private.v3_matches(renewal.date, '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
  );
end;
$$;

-- Shape only: a saved scenario may name a pot or account that has since gone.
create function private.v3_new_pot_valid(pot jsonb)
returns boolean language sql immutable
return private.v3_is(pot, 'object') and private.v3_is(pot -> 'name', 'string') and private.v3_is(pot -> 'accountId', 'string');

create function private.v3_scenarios_valid(scenarios jsonb)
returns boolean language plpgsql immutable set search_path = pg_catalog, pg_temp as $$
declare
  scenario jsonb;
  goal jsonb;
  into_pot jsonb;
begin
  if not private.v3_is(scenarios, 'array') then return false; end if;
  for scenario in select value from jsonb_array_elements(scenarios) loop
    if not private.v3_is(scenario, 'object') or not private.v3_is(scenario -> 'id', 'string')
      or not private.v3_is(scenario -> 'name', 'string') or not private.v3_is(scenario -> 'savedAt', 'string')
    then return false; end if;
    if private.v3_one_of(scenario -> 'kind', 'want') then
      goal := scenario -> 'goal';
      if not (private.v3_is(goal, 'object') and private.v3_int(goal -> 'amount', 0) and private.v3_is(goal -> 'potId', 'string')
        and (goal -> 'newPot' is null or private.v3_new_pot_valid(goal -> 'newPot'))
        and private.v3_is(goal -> 'by', 'string') and private.v3_month(goal ->> 'by')
        and private.v3_is(goal -> 'pots', 'array')) then return false; end if;
      if exists (
        select from jsonb_array_elements(goal -> 'pots') as pot(value) where not private.v3_is(pot.value, 'string')
      ) then return false; end if;
    elsif private.v3_one_of(scenario -> 'kind', 'cut') then
      into_pot := scenario -> 'into';
      if not (private.v3_is(scenario -> 'from', 'string') and private.v3_month(scenario ->> 'from')
        and (scenario -> 'months' = 'null'::jsonb and scenario -> 'months' is not null or private.v3_int(scenario -> 'months', 1))
        and private.v3_is(scenario -> 'cuts', 'array') and private.v3_is(into_pot, 'object')
        and (private.v3_is(into_pot -> 'potId', 'string') or private.v3_new_pot_valid(into_pot -> 'newPot'))) is true
      then return false; end if;
      if exists (
        select from jsonb_array_elements(scenario -> 'cuts') as cut(value)
        where not private.v3_is(cut.value, 'object') or not private.v3_is(cut.value -> 'potId', 'string')
          or not (private.v3_int(cut.value -> 'pence', 0) or coalesce(private.v3_number(cut.value -> 'percent') >= 0, false))
      ) then return false; end if;
    else
      return false;
    end if;
  end loop;
  return true;
end;
$$;

-- The first section of a document that breaks the contract, or null.
create function private.v3_invalid_section(document jsonb)
returns text language plpgsql immutable set search_path = pg_catalog, pg_temp as $$
declare
  people jsonb;
  accounts jsonb;
  pots jsonb;
begin
  if not private.v3_is(document, 'object') or document -> 'version' is distinct from '3'::jsonb then return 'version'; end if;
  if not private.v3_is(document #> '{workflow,setupComplete}', 'boolean') then return 'workflow'; end if;
  if not private.v3_household_valid(document -> 'household') then return 'household'; end if;
  people := private.v3_ids(document #> '{household,adults}');
  if not private.v3_is(document -> 'budget', 'object')
    or not private.v3_budget_valid(document -> 'budget', people) then return 'budget'; end if;
  accounts := private.v3_ids(document #> '{budget,accounts}');
  pots := private.v3_ids(document #> '{budget,pots}');
  if document -> 'ticks' is not null and not private.v3_ticks_valid(document -> 'ticks') then return 'ticks'; end if;
  if document -> 'card' is not null
    and not private.v3_card_valid(document -> 'card', accounts, pots, people) then return 'card'; end if;
  if document -> 'bills' is not null and not private.v3_bills_valid(document -> 'bills') then return 'bills'; end if;
  if document -> 'scenarios' is not null and not private.v3_scenarios_valid(document -> 'scenarios') then return 'scenarios'; end if;
  return null;
end;
$$;

create or replace function private.validate_household_budget_document(document jsonb)
returns void
language plpgsql
set search_path = pg_catalog, pg_temp
as $$
declare
  section text := private.v3_invalid_section(document);
begin
  if document is null or section is not null then
    raise exception 'Invalid household budget document'
      using errcode = '22023', detail = 'Section: ' || coalesce(section, 'version');
  end if;
end;
$$;

do $$
declare
  predicate regprocedure;
begin
  for predicate in
    select procedure.oid from pg_catalog.pg_proc as procedure
    where procedure.pronamespace = 'private'::regnamespace and procedure.proname like 'v3\_%'
  loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', predicate);
  end loop;
end;
$$;
