-- Version 4 of North's document: each plan item once, with the dates it applies and its changes ("budget.items"),
-- in place of a copy of every item in each month that changed ("snapshots" and "importedBaseline").
-- Everything else in the document is as version 3 has it, and version 3 is still accepted, so an older North keeps
-- working until its budget is saved as version 4. From then on version 3 can't replace it.

-- validDatedItems in src/domain/datedItems.ts. An item is put together at its start and after every change, and
-- each result is checked as a version 3 item. scripts/test-household-validation.mjs compares this with the app.
create function private.v4_details_shaped(details jsonb, whole boolean)
returns boolean language sql immutable
return coalesce(jsonb_typeof(details) = 'object', false)
    and private.v3_optional(details -> 'price', 'object') and private.v3_optional(details -> 'split', 'object')
    and case when whole then details ? 'price' and details ? 'split'
      else details ?| array['name', 'categoryId', 'destination', 'price', 'split', 'bill'] end;

-- Only the keys each part owns count, so a stray one can't stand in for a missing one. A missing key and a stored
-- null differ, so nothing here adds a key that isn't there.
create function private.v4_item(details jsonb)
returns jsonb language sql immutable
return (details - array['entryAmountPence', 'frequency', 'amountPence', 'funding', 'singleFunderId', 'customShares', 'contributions'])
    || ((details -> 'split') - array['name', 'categoryId', 'destination', 'bill', 'entryAmountPence', 'frequency', 'amountPence'])
    || ((details -> 'price') - array['name', 'categoryId', 'destination', 'bill', 'funding', 'singleFunderId', 'customShares', 'contributions'])
    || jsonb_build_object('amountPence', case details #> '{price,frequency}'
      when '"annually"'::jsonb then to_jsonb(floor(private.v3_number(details #> '{price,entryAmountPence}') / 12 + 0.5))
      else details #> '{price,entryAmountPence}' end);

create function private.v4_items_valid(items jsonb, categories jsonb, accounts jsonb, pots jsonb, people jsonb)
returns boolean language plpgsql immutable set search_path = pg_catalog, pg_temp as $$
declare
  spans jsonb;
  span jsonb;
  details jsonb;
  change jsonb;
  month text;
  starts_on text;
  ends_on text;
  last_end text;
  first_span boolean;
begin
  if private.v3_ids(items) is null then return false; end if;
  for spans in select item.value -> 'spans' from jsonb_array_elements(items) as item(value) loop
    if not private.v3_is(spans, 'array') or jsonb_array_length(spans) = 0 then return false; end if;
    first_span := true;
    for span in select value from jsonb_array_elements(spans) loop
      if not private.v3_is(span, 'object') or not private.v3_is(span -> 'changes', 'object')
        or not private.v4_details_shaped(span -> 'starts', true)
        or not private.v3_optional(span -> 'from', 'string') or not private.v3_optional(span -> 'to', 'string') then return false; end if;
      starts_on := span ->> 'from';
      ends_on := span ->> 'to';
      if starts_on is not null and not private.v3_month(starts_on) or ends_on is not null and not private.v3_month(ends_on)
        or ends_on collate "C" < starts_on collate "C" then return false; end if;
      -- Each span after the first starts once the one before has ended.
      if not first_span and not coalesce(starts_on collate "C" > last_end collate "C", false) then return false; end if;
      first_span := false;
      last_end := ends_on;

      details := span -> 'starts';
      if not private.v3_item_valid(private.v4_item(details), categories, accounts, pots, people) then return false; end if;
      for month, change in select key, value from jsonb_each(span -> 'changes') order by key collate "C" loop
        if not private.v3_month(month) or month collate "C" <= starts_on collate "C" or month collate "C" > ends_on collate "C"
          or not private.v4_details_shaped(change, false) then return false; end if;
        details := details || change;
        -- A null bill in a change stops the bill. At the start it's just wrong.
        if change -> 'bill' = 'null'::jsonb then details := details - 'bill'; end if;
        if not private.v3_item_valid(private.v4_item(details), categories, accounts, pots, people) then return false; end if;
      end loop;
    end loop;
  end loop;
  return true;
end;
$$;

-- Everything but the items is checked by version 3's rules, with an empty plan in their place.
create function private.v4_budget_valid(budget jsonb, people jsonb)
returns boolean language plpgsql immutable set search_path = pg_catalog, pg_temp as $$
begin
  if budget ?| array['snapshots', 'importedBaseline'] then return false; end if;
  return private.v3_budget_valid((budget - 'items') || '{"snapshots":{}}'::jsonb, people)
    and private.v4_items_valid(budget -> 'items', private.v3_ids(budget -> 'categories'),
      private.v3_ids(budget -> 'accounts'), private.v3_ids(budget -> 'pots'), people);
end;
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
  if document -> 'card' is not null
    and not private.v3_card_valid(document -> 'card', accounts, pots, people) then return 'card'; end if;
  if document -> 'bills' is not null and not private.v3_bills_valid(document -> 'bills') then return 'bills'; end if;
  if document -> 'scenarios' is not null and not private.v3_scenarios_valid(document -> 'scenarios') then return 'scenarios'; end if;
  return null;
end;
$$;

create or replace function public.confirm_household_adult_link(household_id uuid, adult_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.household_memberships;
  budget_document jsonb;
  adults jsonb;
begin
  if not private.is_household_member(household_id) then
    raise exception 'Household membership unavailable' using errcode = '42501';
  end if;
  perform private.lock_household_memberships(household_id);
  select membership.* into target
    from public.household_memberships as membership
    where membership.household_id = $1
      and membership.user_id = auth.uid()
      and membership.revoked_at is null;
  if not found then
    raise exception 'Household membership unavailable' using errcode = '42501';
  end if;
  if target.adult_id is not null then
    raise exception 'Household adult link unavailable' using errcode = '22023';
  end if;

  select budget.document into budget_document
    from public.household_budgets as budget where budget.household_id = $1;
  adults := budget_document #> '{household,adults}';
  -- Backfill preserves raw documents. Only the current unambiguous identity
  -- shape is eligible for a link. The financial payload is never rewritten.
  if not coalesce(budget_document->'version' in ('3'::jsonb, '4'::jsonb), false)
    or jsonb_typeof(budget_document #> '{household,name}') is distinct from 'string'
    or jsonb_typeof(adults) is distinct from 'array' then
    raise exception 'Household adult data requires migration or recovery' using errcode = '22023';
  end if;
  if exists (
    select from jsonb_array_elements(adults) as adult(record)
    where jsonb_typeof(adult.record->'id') is distinct from 'string'
      or adult.record->>'id' = ''
      or jsonb_typeof(adult.record->'name') is distinct from 'string'
  ) or exists (
    select from jsonb_array_elements(adults) as adult(record)
    group by adult.record->>'id' having count(*) > 1
  ) then
    raise exception 'Household adult data requires migration or recovery' using errcode = '22023';
  end if;
  if not exists (
    select from jsonb_array_elements(adults) as adult(record) where adult.record->>'id' = $2
  ) or exists (
    select from public.household_memberships as membership
      where membership.household_id = $1
        and membership.adult_id = $2
        and membership.revoked_at is null
  ) then
    raise exception 'Household adult link unavailable' using errcode = '22023';
  end if;

  update public.household_memberships as membership set adult_id = $2 where membership.id = target.id;
  insert into private.household_membership_audit
    (household_id, membership_id, actor_user_id, action, adult_id)
    values (target.household_id, target.id, auth.uid(), 'adult_link_confirmed', $2);
end;
$$;

-- Each budget as it stood just before its first save as version 4.
create table private.budget_format_originals (
  household_id uuid unique references public.household_spaces (id) on delete cascade,
  user_id uuid unique references auth.users (id) on delete cascade,
  revision integer not null check (revision > 0),
  document jsonb not null,
  kept_at timestamptz not null default clock_timestamp(),
  check (num_nonnulls(household_id, user_id) = 1)
);

alter table private.budget_format_originals enable row level security;
revoke all on private.budget_format_originals from public, anon, authenticated, service_role;

create function private.guard_budget_format()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
begin
  if old.document -> 'version' = '4'::jsonb and new.document -> 'version' is distinct from '4'::jsonb
    and current_setting('north.allow_older_format', true) is distinct from 'on' then
    raise exception 'Budget is in a newer format. Reload North to continue.' using errcode = '22023';
  end if;
  if old.document -> 'version' = '3'::jsonb and new.document -> 'version' = '4'::jsonb then
    if tg_table_name = 'household_budgets' then
      insert into private.budget_format_originals (household_id, revision, document) values (old.household_id, old.revision, old.document)
        on conflict (household_id) do nothing;
    else
      insert into private.budget_format_originals (user_id, revision, document) values (old.user_id, old.revision, old.document)
        on conflict (user_id) do nothing;
    end if;
  end if;
  return new;
end;
$$;

create trigger guard_budget_format before update of document on public.household_budgets
  for each row execute function private.guard_budget_format();
create trigger guard_budget_format before update of document on public.budgets
  for each row execute function private.guard_budget_format();

revoke all on function private.v4_details_shaped(jsonb, boolean), private.v4_item(jsonb),
  private.v4_items_valid(jsonb, jsonb, jsonb, jsonb, jsonb), private.v4_budget_valid(jsonb, jsonb), private.guard_budget_format()
  from public, anon, authenticated, service_role;

-- The way back to an older North. An administrator reads the budget, writes it as version 3 with
-- scripts/budget-to-v3.mjs, and gives it here with the revision read. Later edits are in it, as it's today's budget.
create function private.restore_v3_budget(target_household uuid, target_user uuid, expected_revision integer, document jsonb)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  current_revision integer;
begin
  if num_nonnulls(target_household, target_user) <> 1 then
    raise exception 'Restoring needs one household or one account' using errcode = '22023';
  end if;
  if document -> 'version' is distinct from '3'::jsonb then
    raise exception 'Restoring needs a version 3 budget' using errcode = '22023';
  end if;
  if target_household is not null then
    -- Shared saves take this lock first.
    perform private.lock_household_memberships(target_household);
    perform private.validate_household_budget_save(target_household, document);
    select budget.revision into current_revision from public.household_budgets as budget where budget.household_id = target_household for update;
  else
    perform private.validate_household_budget_document(document);
    select budget.revision into current_revision from public.budgets as budget where budget.user_id = target_user for update;
  end if;
  if current_revision is null or current_revision is distinct from expected_revision then
    raise exception 'Budget changed since it was read' using errcode = '22023';
  end if;

  perform set_config('north.allow_older_format', 'on', true);
  if target_household is not null then
    update public.household_budgets as budget set document = $4, revision = current_revision + 1 where budget.household_id = target_household;
    -- An older North can't open a budget when the version before it is one it can't read.
    delete from private.household_prior_budgets as prior where prior.household_id = target_household;
  else
    update public.budgets as budget set document = $4, revision = current_revision + 1 where budget.user_id = target_user;
  end if;
  perform set_config('north.allow_older_format', 'off', true);
  return current_revision + 1;
end;
$$;

revoke all on function private.restore_v3_budget(uuid, uuid, integer, jsonb) from public, anon, authenticated, service_role;
