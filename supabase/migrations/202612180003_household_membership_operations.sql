create table private.household_membership_audit (
  id bigint generated always as identity primary key,
  household_id uuid not null references public.household_spaces (id),
  membership_id uuid not null references public.household_memberships (id),
  actor_user_id uuid not null,
  action text not null check (action in ('role_changed', 'revoked', 'adult_link_confirmed')),
  previous_role text,
  new_role text,
  adult_id text,
  occurred_at timestamptz not null default clock_timestamp()
);

alter table private.household_membership_audit enable row level security;
revoke all on private.household_membership_audit from public, anon, authenticated, service_role;

-- Future budget, invitation and surprise mutations must also lock the household
-- first, before locking member rows or other household-owned data.
create function private.lock_household_memberships(target_household uuid)
returns void
language plpgsql
set search_path = ''
as $$
begin
  perform 1 from public.household_spaces as household
    where household.id = target_household for update;
  perform 1 from public.household_memberships as membership
    where membership.household_id = target_household
    order by membership.id for update;
end;
$$;

create function private.lock_household_membership_target(target_id uuid, allow_self boolean)
returns public.household_memberships
language plpgsql
set search_path = ''
as $$
declare
  target public.household_memberships;
  target_household uuid;
  actor uuid := auth.uid();
begin
  -- Resolve eligible targets without locking rows belonging to outsiders.
  select membership.household_id into target_household
    from public.household_memberships as membership
    where membership.id = target_id
      and (
        private.is_household_owner(membership.household_id)
        or (allow_self and membership.user_id = actor and membership.revoked_at is null)
      );
  if not found then
    raise exception 'Household membership unavailable' using errcode = '42501';
  end if;

  perform private.lock_household_memberships(target_household);
  select membership.* into target
    from public.household_memberships as membership
    where membership.id = target_id and membership.household_id = target_household;
  if not found or not (
    private.is_household_owner(target_household)
    or (allow_self and target.user_id = actor and target.revoked_at is null)
  ) then
    raise exception 'Household membership unavailable' using errcode = '42501';
  end if;
  return target;
end;
$$;

create function private.require_other_household_owner(target public.household_memberships)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if target.role = 'owner' and not exists (
    select from public.household_memberships as membership
      where membership.household_id = target.household_id
        and membership.id <> target.id
        and membership.role = 'owner'
        and membership.revoked_at is null
  ) then
    raise exception 'Household requires an active owner' using errcode = '23514';
  end if;
end;
$$;

revoke all on function private.lock_household_memberships(uuid),
  private.lock_household_membership_target(uuid, boolean),
  private.require_other_household_owner(public.household_memberships)
  from public, anon, authenticated, service_role;

create function public.set_household_member_role(membership_id uuid, expected_role text, new_role text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.household_memberships;
begin
  target := private.lock_household_membership_target(membership_id, false);
  if target.revoked_at is not null then
    raise exception 'Household membership unavailable' using errcode = '42501';
  end if;
  if expected_role is null or expected_role not in ('owner', 'member')
    or new_role is null or new_role not in ('owner', 'member') then
    raise exception 'Invalid household membership role' using errcode = '22023';
  end if;
  if target.role <> expected_role then
    raise exception 'Household membership role changed' using errcode = '22023';
  end if;
  if target.role = new_role then
    return;
  end if;

  perform private.require_other_household_owner(target);
  update public.household_memberships as membership set role = $3 where membership.id = target.id;
  insert into private.household_membership_audit
    (household_id, membership_id, actor_user_id, action, previous_role, new_role)
    values (target.household_id, target.id, auth.uid(), 'role_changed', target.role, $3);
end;
$$;

create function public.revoke_household_membership(membership_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.household_memberships;
  revoked_time timestamptz;
begin
  target := private.lock_household_membership_target(membership_id, true);
  -- A current owner can retry revocation of a record they can already see.
  if target.revoked_at is not null then
    return;
  end if;

  perform private.require_other_household_owner(target);
  revoked_time := clock_timestamp();
  update public.household_memberships as membership set revoked_at = revoked_time
    where membership.id = target.id;
  insert into private.household_membership_audit
    (household_id, membership_id, actor_user_id, action, previous_role, occurred_at)
    values (target.household_id, target.id, auth.uid(), 'revoked', target.role, revoked_time);
end;
$$;

create function public.confirm_household_adult_link(household_id uuid, adult_id text)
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
  if budget_document->'version' is distinct from '3'::jsonb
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

revoke all on function public.set_household_member_role(uuid, text, text),
  public.revoke_household_membership(uuid), public.confirm_household_adult_link(uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function public.set_household_member_role(uuid, text, text),
  public.revoke_household_membership(uuid), public.confirm_household_adult_link(uuid, text)
  to authenticated;
