create table private.household_budget_save_receipts (
  household_id uuid not null references public.household_budgets (household_id),
  membership_id uuid not null references public.household_memberships (id),
  request_id uuid not null,
  expected_revision integer not null check (expected_revision > 0),
  document_hash bytea not null check (pg_catalog.octet_length(document_hash) = 32),
  committed_revision integer not null check (committed_revision::bigint = expected_revision::bigint + 1),
  primary key (household_id, membership_id, request_id)
);

alter table private.household_budget_save_receipts enable row level security;
revoke all on private.household_budget_save_receipts from public, anon, authenticated, service_role;

create function private.validate_household_budget_document(document jsonb)
returns void
language plpgsql
set search_path = pg_catalog, pg_temp
as $$
declare
  adults jsonb := document #> '{household,adults}';
  transactions jsonb := document #> '{card,transactions}';
begin
  if pg_catalog.jsonb_typeof(document) is distinct from 'object'
    or (document -> 'version') is distinct from '3'::jsonb
    or pg_catalog.jsonb_typeof(document -> 'household') is distinct from 'object'
    or pg_catalog.jsonb_typeof(document #> '{household,name}') is distinct from 'string'
    or pg_catalog.jsonb_typeof(document #> '{workflow,setupComplete}') is distinct from 'boolean'
    or pg_catalog.jsonb_typeof(document -> 'budget') is distinct from 'object'
    or pg_catalog.jsonb_typeof(adults) is distinct from 'array'
  then
    raise exception 'Invalid household budget document' using errcode = '22023';
  end if;

  if exists (
    select from pg_catalog.jsonb_array_elements(adults) as adult(value)
      where pg_catalog.jsonb_typeof(adult.value -> 'id') is distinct from 'string'
        or pg_catalog.length(adult.value ->> 'id') = 0
        or pg_catalog.jsonb_typeof(adult.value -> 'name') is distinct from 'string'
  ) or exists (
    select from pg_catalog.jsonb_array_elements(adults) as adult(value)
      group by (adult.value ->> 'id') collate pg_catalog."C" having count(*) > 1
  ) then
    raise exception 'Invalid household budget document' using errcode = '22023';
  end if;

  if document ? 'card' then
    if pg_catalog.jsonb_typeof(document -> 'card') is distinct from 'object'
      or pg_catalog.jsonb_typeof(transactions) is distinct from 'array'
    then
      raise exception 'Invalid household budget document' using errcode = '22023';
    end if;

    if exists (
      select from pg_catalog.jsonb_array_elements(transactions) as transaction(value)
        where pg_catalog.jsonb_typeof(transaction.value -> 'id') is distinct from 'string'
          or pg_catalog.length(transaction.value ->> 'id') = 0
    ) or exists (
      select from pg_catalog.jsonb_array_elements(transactions) as transaction(value)
        group by (transaction.value ->> 'id') collate pg_catalog."C" having count(*) > 1
    ) then
      raise exception 'Invalid household budget document' using errcode = '22023';
    end if;
  end if;
end;
$$;

-- Validate the replacement while the caller holds the household and membership locks.
create function private.validate_household_budget_save(household_id uuid, document jsonb)
returns void
language plpgsql
set search_path = pg_catalog, pg_temp
as $$
begin
  perform private.validate_household_budget_document(document);
  if exists (
    select from public.household_memberships as membership
      where membership.household_id = $1 and membership.revoked_at is null and membership.adult_id is not null
        and not exists (
          select from pg_catalog.jsonb_array_elements(document #> '{household,adults}') as adult(value)
            where (adult.value ->> 'id') collate pg_catalog."C" = membership.adult_id
        )
  ) then
    raise exception 'Invalid household budget document' using errcode = '22023';
  end if;
end;
$$;

revoke all on function private.validate_household_budget_document(jsonb),
  private.validate_household_budget_save(uuid, jsonb)
  from public, anon, authenticated, service_role;

create function public.save_household_budget(household_id uuid, expected_revision integer, request_id uuid, document jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  actor uuid := auth.uid();
  actor_membership_id uuid;
  current_budget public.household_budgets;
  receipt private.household_budget_save_receipts;
  replacement_hash bytea;
  next_revision integer;
begin
  -- Skip row locks for outsiders, then resolve the current incarnation under lock.
  if not private.is_household_member($1) then
    raise exception 'Household budget unavailable' using errcode = '42501';
  end if;

  perform private.lock_household_memberships($1);
  select membership.id into actor_membership_id
    from public.household_memberships as membership
    where membership.household_id = $1 and membership.user_id = actor and membership.revoked_at is null;
  if not found or not exists (
    select from private.household_persistence_activation as activation where activation.household_id = $1
  ) then
    raise exception 'Household budget unavailable' using errcode = '42501';
  end if;

  select budget.* into current_budget
    from public.household_budgets as budget where budget.household_id = $1 for update;
  if not found then
    raise exception 'Household budget unavailable' using errcode = '42501';
  end if;
  if request_id is null or expected_revision is null or expected_revision <= 0 or document is null then
    raise exception 'Invalid household budget save arguments' using errcode = '22023';
  end if;

  replacement_hash := pg_catalog.sha256(pg_catalog.convert_to(document::text, 'UTF8'));
  select saved.* into receipt from private.household_budget_save_receipts as saved
    where saved.household_id = $1 and saved.membership_id = actor_membership_id and saved.request_id = $3;
  if found then
    if receipt.expected_revision <> expected_revision or receipt.document_hash <> replacement_hash then
      raise exception 'Household budget save request changed' using errcode = '22023';
    end if;
    return pg_catalog.jsonb_build_object('status', 'saved', 'revision', receipt.committed_revision);
  end if;

  if expected_revision <> current_budget.revision then
    return pg_catalog.jsonb_build_object('status', 'conflict', 'revision', current_budget.revision);
  end if;
  if current_budget.revision = 2147483647 then
    raise exception 'Household budget revision limit reached' using errcode = '22023';
  end if;

  perform private.validate_household_budget_document(current_budget.document);
  perform private.validate_household_budget_save($1, document);
  next_revision := current_budget.revision + 1;

  insert into private.household_prior_budgets (household_id, document, revision)
    values ($1, current_budget.document, current_budget.revision)
    on conflict on constraint household_prior_budgets_pkey do update
      set document = excluded.document, revision = excluded.revision;
  update public.household_budgets as budget set document = $4, revision = next_revision
    where budget.household_id = $1;
  insert into private.household_budget_save_receipts
    (household_id, membership_id, request_id, expected_revision, document_hash, committed_revision)
    values ($1, actor_membership_id, $3, $2, replacement_hash, next_revision);
  return pg_catalog.jsonb_build_object('status', 'saved', 'revision', next_revision);
end;
$$;

revoke all on function public.save_household_budget(uuid, integer, uuid, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.save_household_budget(uuid, integer, uuid, jsonb) to authenticated;
