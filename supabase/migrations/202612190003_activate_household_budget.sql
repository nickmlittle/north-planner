-- The administrative switch from a per-user budget to the shared household, and
-- the barrier it leaves on the two legacy tables. An account with an active
-- assignment can no longer read or write either of them.
--
-- Reads are refused by a row-level policy, which Postgres only runs against a row
-- it has found. So the switch leaves a marker row wherever an enrolled account
-- has none, and no read by that account can come back empty.

create table private.household_cutovers (
  household_id uuid primary key references public.household_spaces (id),
  source_table text not null check (source_table in ('budgets', 'households')),
  source_user_id uuid not null,
  source_revision integer not null check (source_revision > 0),
  links jsonb not null,
  completed_at timestamptz not null default clock_timestamp()
);

-- Every legacy row of both accounts as it stood at the switch.
create table private.household_cutover_sources (
  household_id uuid not null references private.household_cutovers (household_id),
  source_table text not null check (source_table in ('budgets', 'households')),
  user_id uuid not null,
  revision integer not null,
  document jsonb not null,
  authoritative boolean not null,
  primary key (household_id, source_table, user_id)
);

alter table private.household_cutovers enable row level security;
alter table private.household_cutover_sources enable row level security;
revoke all on private.household_cutovers, private.household_cutover_sources
  from public, anon, authenticated, service_role;

create function private.legacy_budget_retired(account uuid)
returns boolean
language plpgsql
-- Volatile, so a writer that waited for the switch sees that it committed.
volatile
security definer
set search_path = pg_catalog, pg_temp
as $$
begin
  return exists (
    select from private.household_budget_assignments as assignment
    where assignment.user_id = account and assignment.active
  );
end;
$$;

create function private.require_legacy_budget(account uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
begin
  if private.legacy_budget_retired(account) then
    -- PostgREST turns PT426 into HTTP 426 Upgrade Required.
    raise exception 'This budget has moved to a shared household. Update North to continue.' using errcode = 'PT426';
  end if;
end;
$$;

-- A document no version of North can read, so it is never mistaken for a budget.
create function private.moved_budget_marker()
returns jsonb
language sql immutable
return '{"version":"moved-to-shared-household"}'::jsonb;

create function private.legacy_budget_open()
returns boolean
language plpgsql
stable
security definer
set search_path = pg_catalog, pg_temp
as $$
begin
  perform private.require_legacy_budget(auth.uid());
  return true;
end;
$$;

-- Statement triggers refuse a retired caller even when no row matches; row
-- triggers protect the frozen rows from every role.
create function private.guard_legacy_budget_statement()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
begin
  perform private.require_legacy_budget(auth.uid());
  return null;
end;
$$;

create function private.guard_legacy_budget_row()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
begin
  if tg_op <> 'INSERT' then
    perform private.require_legacy_budget(old.user_id);
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  perform private.require_legacy_budget(new.user_id);
  return new;
end;
$$;

revoke all on function private.legacy_budget_retired(uuid), private.require_legacy_budget(uuid),
  private.moved_budget_marker(), private.legacy_budget_open(),
  private.guard_legacy_budget_statement(), private.guard_legacy_budget_row()
  from public, anon, authenticated, service_role;
grant execute on function private.legacy_budget_open() to authenticated;

create policy "Moved accounts get an upgrade error" on public.budgets
  as restrictive for all to authenticated
  using (private.legacy_budget_open()) with check (private.legacy_budget_open());
create policy "Moved accounts get an upgrade error" on public.households
  as restrictive for all to authenticated
  using (private.legacy_budget_open()) with check (private.legacy_budget_open());

create trigger guard_moved_account before insert or update or delete on public.budgets
  for each statement execute function private.guard_legacy_budget_statement();
create trigger guard_moved_row before insert or update or delete on public.budgets
  for each row execute function private.guard_legacy_budget_row();
create trigger guard_moved_account before insert or update or delete on public.households
  for each statement execute function private.guard_legacy_budget_statement();
create trigger guard_moved_row before insert or update or delete on public.households
  for each row execute function private.guard_legacy_budget_row();

-- Every check for a switch. It writes nothing; activation runs it again under locks.
-- "links" is [{"user_id", "adult_id"}, ...] for the two accounts. "set_aside" lists
-- every other legacy row of those accounts as [{"source_table", "user_id", "revision"}].
create function private.preflight_household_cutover(
  household_id uuid,
  source_table text,
  source_user_id uuid,
  expected_revision integer,
  expected_document jsonb,
  links jsonb,
  set_aside jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  accounts uuid[];
  mapping private.household_backfill_sources;
  chosen_revision integer;
  chosen_document jsonb;
  others jsonb;
begin
  if exists (select from private.household_cutovers as done where done.household_id = $1) then
    raise exception 'Household cutover already completed' using errcode = '22023';
  end if;

  select source.* into mapping from private.household_backfill_sources as source
    where source.household_id = $1 and source.source_table = $2 and source.source_user_id = $3;
  if not found then
    raise exception 'Household cutover source was not backfilled into this household' using errcode = '22023';
  end if;

  if pg_catalog.jsonb_typeof(links) is distinct from 'array' or pg_catalog.jsonb_array_length(links) <> 2
    or exists (
      select from pg_catalog.jsonb_array_elements(links) as link(value)
      where pg_catalog.jsonb_typeof(link.value -> 'user_id') is distinct from 'string'
        or pg_catalog.jsonb_typeof(link.value -> 'adult_id') is distinct from 'string'
        or link.value ->> 'adult_id' = ''
    ) then
    raise exception 'Household cutover needs two distinct account and adult links' using errcode = '22023';
  end if;
  select pg_catalog.array_agg((link.value ->> 'user_id')::uuid) into accounts
    from pg_catalog.jsonb_array_elements(links) as link(value);
  if accounts[1] = accounts[2] or links #>> '{0,adult_id}' = links #>> '{1,adult_id}'
    or not coalesce(source_user_id = any(accounts), false) then
    raise exception 'Household cutover needs two distinct account and adult links' using errcode = '22023';
  end if;
  if (select pg_catalog.count(*) from auth.users as account
    where account.id = any(accounts) and account.email is not null and account.email_confirmed_at is not null) <> 2 then
    raise exception 'Household cutover accounts must have verified emails' using errcode = '22023';
  end if;
  if exists (
    select from private.household_budget_assignments as assignment
    where (assignment.user_id = any(accounts) and (assignment.household_id <> $1 or assignment.active))
      or (assignment.household_id = $1 and not assignment.user_id = any(accounts))
  ) or exists (
    select from private.household_persistence_activation as activation where activation.household_id = $1
  ) then
    raise exception 'Household cutover accounts or household are already assigned' using errcode = '22023';
  end if;

  if source_table = 'budgets' then
    select legacy.revision, legacy.document into chosen_revision, chosen_document
      from public.budgets as legacy where legacy.user_id = $3;
  else
    select legacy.revision, legacy.document into chosen_revision, chosen_document
      from public.households as legacy where legacy.user_id = $3;
  end if;
  if chosen_revision is distinct from expected_revision or chosen_document is distinct from expected_document
    or chosen_revision is null or chosen_revision < mapping.source_revision
    or (chosen_revision = mapping.source_revision and chosen_document is distinct from mapping.source_document) then
    raise exception 'Household cutover source changed' using errcode = '22023';
  end if;

  if not exists (
    select from public.household_budgets as candidate
    where candidate.household_id = $1 and candidate.revision = mapping.source_revision
      and candidate.document = mapping.source_document
  ) or exists (
    select from private.household_prior_budgets as prior where prior.household_id = $1
  ) or exists (
    select from private.household_budget_save_receipts as receipt where receipt.household_id = $1
  ) then
    raise exception 'Household cutover candidate has drifted' using errcode = '22023';
  end if;

  -- The review list must match the other copies exactly, so a late change is looked at again.
  with copies as (
    select 'budgets' as store, legacy.user_id as account, legacy.revision from public.budgets as legacy
      where legacy.user_id = any(accounts)
    union all
    select 'households', legacy.user_id, legacy.revision from public.households as legacy
      where legacy.user_id = any(accounts)
  )
  select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'source_table', copies.store, 'user_id', copies.account, 'revision', copies.revision)
      order by copies.store, copies.account)
    into others
    from copies where not (copies.store = $2 and copies.account = $3);
  others := coalesce(others, '[]');
  if pg_catalog.jsonb_typeof(set_aside) is distinct from 'array'
    or pg_catalog.jsonb_array_length(set_aside) <> pg_catalog.jsonb_array_length(others)
    or not set_aside @> others then
    raise exception 'Household cutover has other legacy copies to review'
      using errcode = '22023', detail = 'Other copies: ' || others::text;
  end if;

  if exists (
    select from public.household_memberships as membership
    where membership.household_id = $1 and membership.revoked_at is null
      and not exists (
        select from pg_catalog.jsonb_array_elements(links) as link(value)
        where (link.value ->> 'user_id')::uuid = membership.user_id
          and (membership.adult_id is null or membership.adult_id = link.value ->> 'adult_id')
      )
  ) or not exists (
    select from public.household_memberships as membership
    where membership.household_id = $1 and membership.user_id = $3 and membership.revoked_at is null
  ) then
    raise exception 'Household cutover memberships do not match the links' using errcode = '22023';
  end if;

  -- The stored payload is validated as it is; nothing rewrites it.
  perform private.validate_household_budget_save($1, expected_document);
  if exists (
    select from pg_catalog.jsonb_array_elements(links) as link(value)
    where not exists (
      select from pg_catalog.jsonb_array_elements(expected_document #> '{household,adults}') as adult(value)
      where (adult.value ->> 'id') collate pg_catalog."C" = link.value ->> 'adult_id'
    )
  ) then
    raise exception 'Household cutover adult is not in the budget' using errcode = '22023';
  end if;

  return pg_catalog.jsonb_build_object(
    'household_id', household_id,
    'source_revision', expected_revision,
    'links', (
      select pg_catalog.jsonb_agg(link.value || pg_catalog.jsonb_build_object('email', account.email))
      from pg_catalog.jsonb_array_elements(links) as link(value)
      join auth.users as account on account.id = (link.value ->> 'user_id')::uuid
    )
  );
end;
$$;

create function private.activate_household_budget(
  household_id uuid,
  source_table text,
  source_user_id uuid,
  expected_revision integer,
  expected_document jsonb,
  links jsonb,
  set_aside jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  accounts uuid[];
begin
  -- Later statements must see writes that committed while the locks were awaited.
  if pg_catalog.current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'Household cutover needs a read committed transaction' using errcode = '25001';
  end if;
  -- Wait for every legacy writer, and hold new ones until this commits. Always this order.
  lock table public.budgets in share row exclusive mode;
  lock table public.households in share row exclusive mode;
  perform private.lock_household_memberships($1);

  perform private.preflight_household_cutover($1, $2, $3, $4, $5, $6, $7);
  select pg_catalog.array_agg((link.value ->> 'user_id')::uuid) into accounts
    from pg_catalog.jsonb_array_elements(links) as link(value);

  insert into private.household_cutovers (household_id, source_table, source_user_id, source_revision, links)
    values ($1, $2, $3, $4, $6);
  insert into private.household_cutover_sources (household_id, source_table, user_id, revision, document, authoritative)
    select $1, 'budgets', legacy.user_id, legacy.revision, legacy.document, $2 = 'budgets' and legacy.user_id = $3
      from public.budgets as legacy where legacy.user_id = any(accounts)
    union all
    select $1, 'households', legacy.user_id, legacy.revision, legacy.document, $2 = 'households' and legacy.user_id = $3
      from public.households as legacy where legacy.user_id = any(accounts);

  update public.household_budgets as budget set document = $5, revision = $4 where budget.household_id = $1;
  update public.household_memberships as membership set adult_id = link.value ->> 'adult_id'
    from pg_catalog.jsonb_array_elements(links) as link(value)
    where membership.household_id = $1 and membership.revoked_at is null
      and membership.user_id = (link.value ->> 'user_id')::uuid;
  insert into public.household_memberships (household_id, user_id, role, adult_id)
    select $1, (link.value ->> 'user_id')::uuid, 'member', link.value ->> 'adult_id'
      from pg_catalog.jsonb_array_elements(links) as link(value)
      where not exists (
        select from public.household_memberships as membership
        where membership.household_id = $1 and membership.revoked_at is null
          and membership.user_id = (link.value ->> 'user_id')::uuid
      );

  -- Rows must exist before the assignments close these tables to the accounts.
  insert into public.budgets (user_id, document)
    select account, private.moved_budget_marker() from pg_catalog.unnest(accounts) as account
    on conflict (user_id) do nothing;
  insert into public.households (user_id, document)
    select account, private.moved_budget_marker() from pg_catalog.unnest(accounts) as account
    on conflict (user_id) do nothing;

  -- Legacy access ends, the household opens and routing appears in one commit.
  insert into private.household_budget_assignments as assignment (user_id, household_id, active)
    select account, $1, true from pg_catalog.unnest(accounts) as account
    on conflict (user_id) do update set active = true where assignment.household_id = excluded.household_id;
  insert into private.household_persistence_activation (household_id, activated_at)
    values ($1, pg_catalog.clock_timestamp());

  return pg_catalog.jsonb_build_object('household_id', household_id, 'source_revision', expected_revision);
end;
$$;

-- Recovery after a switch: close the shared budget and put its latest document,
-- with every shared edit, in the source account's legacy budget.
create function private.reopen_legacy_budget(household_id uuid, expected_revision integer)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  switched private.household_cutovers;
  latest public.household_budgets;
  reopened_revision integer;
begin
  if pg_catalog.current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'Household cutover needs a read committed transaction' using errcode = '25001';
  end if;
  lock table public.budgets in share row exclusive mode;
  lock table public.households in share row exclusive mode;
  -- Shared saves take this lock first, so none can land after the copy.
  perform private.lock_household_memberships($1);

  select done.* into switched from private.household_cutovers as done where done.household_id = $1;
  if not found or not exists (
    select from private.household_persistence_activation as activation where activation.household_id = $1
  ) then
    raise exception 'Household budget is not switched over' using errcode = '22023';
  end if;
  select budget.* into latest from public.household_budgets as budget where budget.household_id = $1;
  if latest.revision is distinct from expected_revision then
    raise exception 'Shared budget changed since it was checked' using errcode = '22023';
  end if;

  update private.household_budget_assignments as assignment set active = false where assignment.household_id = $1;
  delete from private.household_persistence_activation as activation where activation.household_id = $1;
  -- The published app reads "budgets". A higher revision than either copy makes a stale client conflict.
  insert into public.budgets as legacy (user_id, document, revision)
    values (switched.source_user_id, latest.document, latest.revision + 1)
    on conflict (user_id) do update
      set document = excluded.document,
        revision = greatest(legacy.revision + 1, excluded.revision)
    returning legacy.revision into reopened_revision;

  delete from public.budgets as legacy where legacy.document = private.moved_budget_marker()
    and exists (select from private.household_budget_assignments as assignment
      where assignment.household_id = $1 and assignment.user_id = legacy.user_id);
  delete from public.households as legacy where legacy.document = private.moved_budget_marker()
    and exists (select from private.household_budget_assignments as assignment
      where assignment.household_id = $1 and assignment.user_id = legacy.user_id);

  return pg_catalog.jsonb_build_object('source_user_id', switched.source_user_id, 'revision', reopened_revision);
end;
$$;

revoke all on function private.preflight_household_cutover(uuid, text, uuid, integer, jsonb, jsonb, jsonb),
  private.activate_household_budget(uuid, text, uuid, integer, jsonb, jsonb, jsonb),
  private.reopen_legacy_budget(uuid, integer)
  from public, anon, authenticated, service_role;
grant execute on function private.preflight_household_cutover(uuid, text, uuid, integer, jsonb, jsonb, jsonb),
  private.activate_household_budget(uuid, text, uuid, integer, jsonb, jsonb, jsonb)
  to service_role;
