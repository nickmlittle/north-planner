-- Provisioning leaves routing inactive. Cutover marks the assignment active
-- independently of membership so revocation cannot reopen the personal route.
create table private.household_budget_assignments (
  user_id uuid primary key references auth.users (id) on delete restrict,
  household_id uuid not null references public.household_spaces (id),
  active boolean not null default false
);

alter table private.household_budget_assignments enable row level security;
revoke all on private.household_budget_assignments from public, anon, authenticated, service_role;

create function public.get_household_budget_route()
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, pg_temp
as $$
  select case
    when caller.user_id is null then jsonb_build_object('kind', 'unavailable')
    when assignment.user_id is null then jsonb_build_object('kind', 'personal')
    when activation.household_id is null or budget.household_id is null or membership.id is null
      then jsonb_build_object('kind', 'unavailable')
    else (
      select jsonb_build_object(
        'kind', 'shared',
        'household_id', assignment.household_id,
        'membership_id', membership.id,
        'adult_id', membership.adult_id,
        'active_adult_ids', jsonb_agg(distinct linked.adult_id collate "C" order by linked.adult_id collate "C")
          filter (where linked.revoked_at is null),
        'protected_adult_ids', jsonb_agg(distinct linked.adult_id collate "C" order by linked.adult_id collate "C")
      )
      from public.household_memberships as linked
      where linked.household_id = assignment.household_id and linked.adult_id is not null
    )
  end
  from (select auth.uid() as user_id) as caller
  left join private.household_budget_assignments as assignment on assignment.user_id = caller.user_id and assignment.active
  left join private.household_persistence_activation as activation using (household_id)
  left join public.household_budgets as budget using (household_id)
  left join public.household_memberships as membership on membership.household_id = assignment.household_id
    and membership.user_id = caller.user_id and membership.revoked_at is null and membership.adult_id is not null;
$$;

revoke all on function public.get_household_budget_route() from public, anon, authenticated, service_role;
grant execute on function public.get_household_budget_route() to authenticated;

drop policy "Active members can read their household budget" on public.household_budgets;
revoke all on public.household_budgets from public, anon, authenticated, service_role;

drop function public.read_household_budget_snapshot(uuid);
drop function public.save_household_budget(uuid, integer, uuid, jsonb);

create function public.read_household_budget_snapshot(household_id uuid, expected_membership_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  snapshot jsonb;
begin
  -- Authorisation and both revisions use the same MVCC snapshot.
  select pg_catalog.jsonb_build_object(
    'revision', budget.revision,
    'document', budget.document,
    'previous', case when prior.household_id is not null then
      pg_catalog.jsonb_build_object('revision', prior.revision, 'document', prior.document)
    end
  )
  into snapshot
  from public.household_budgets as budget
  join private.household_persistence_activation as activation on activation.household_id = budget.household_id
  left join private.household_prior_budgets as prior on prior.household_id = budget.household_id
  where budget.household_id = $1
    and exists (
      select from public.household_memberships as membership
      where membership.household_id = budget.household_id
        and membership.id = $2
        and membership.user_id = (select auth.uid())
        and membership.revoked_at is null
    );

  if not found then
    raise exception 'Household budget unavailable' using errcode = '42501';
  end if;

  return snapshot;
end;
$$;

revoke all on function public.read_household_budget_snapshot(uuid, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.read_household_budget_snapshot(uuid, uuid) to authenticated;

-- Validate the replacement while the caller holds the household and membership locks.
create or replace function private.validate_household_budget_save(household_id uuid, document jsonb)
returns void
language plpgsql
set search_path = pg_catalog, pg_temp
as $$
begin
  perform private.validate_household_budget_document(document);
  if exists (
    select from public.household_memberships as membership
      where membership.household_id = $1 and membership.adult_id is not null
        and not exists (
          select from pg_catalog.jsonb_array_elements(document #> '{household,adults}') as adult(value)
            where (adult.value ->> 'id') collate pg_catalog."C" = membership.adult_id
        )
  ) then
    raise exception 'Invalid household budget document' using errcode = '22023';
  end if;
end;
$$;

create function public.save_household_budget(
  household_id uuid, expected_membership_id uuid, expected_revision integer, request_id uuid, document jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  actor uuid := auth.uid();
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
  if not exists (
    select from public.household_memberships as membership
    where membership.household_id = $1
      and membership.id = expected_membership_id
      and membership.user_id = actor
      and membership.revoked_at is null
  ) or not exists (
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
    where saved.household_id = $1 and saved.membership_id = expected_membership_id and saved.request_id = $4;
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
  update public.household_budgets as budget set document = $5, revision = next_revision
    where budget.household_id = $1;
  insert into private.household_budget_save_receipts
    (household_id, membership_id, request_id, expected_revision, document_hash, committed_revision)
    values ($1, expected_membership_id, $4, $3, replacement_hash, next_revision);
  return pg_catalog.jsonb_build_object('status', 'saved', 'revision', next_revision);
end;
$$;

revoke all on function public.save_household_budget(uuid, uuid, integer, uuid, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.save_household_budget(uuid, uuid, integer, uuid, jsonb) to authenticated;
