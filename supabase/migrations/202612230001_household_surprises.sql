-- A mark hides what one purchase is from the rest of the household. It sits
-- beside the budget, so saving or restoring a budget never changes a mark.
-- The purchaser is part of the key: a mark only belongs to the adult who set it.
create table public.household_surprises (
  household_id uuid not null references public.household_spaces (id),
  transaction_id text not null check (length(transaction_id) > 0),
  purchaser_adult_id text not null check (length(purchaser_adult_id) > 0),
  membership_id uuid not null references public.household_memberships (id),
  reveal_on date,
  -- Midnight at the start of reveal_on in the household's time zone, fixed when the day is set.
  reveal_at timestamptz,
  revealed_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (household_id, transaction_id, purchaser_adult_id),
  check ((reveal_on is null) = (reveal_at is null))
);

alter table public.household_surprises enable row level security;
revoke all on public.household_surprises from public, anon, authenticated, service_role;
grant select on public.household_surprises to authenticated;

-- Marks change only through the functions below, so there is no write policy.
create policy "Active members can read their household surprises"
  on public.household_surprises for select to authenticated
  using (private.is_household_member(household_id));

-- Locks the household, then returns the adult linked to the caller's current membership.
create function private.lock_household_surprise_purchaser(household_id uuid, expected_membership_id uuid)
returns text
language plpgsql
set search_path = ''
as $$
declare
  purchaser text;
begin
  -- Skip row locks for outsiders, then resolve the current membership under lock.
  if not private.is_household_member($1) then
    raise exception 'Household surprise unavailable' using errcode = '42501';
  end if;

  perform private.lock_household_memberships($1);
  select membership.adult_id into purchaser
    from public.household_memberships as membership
    where membership.household_id = $1
      and membership.id = $2
      and membership.user_id = auth.uid()
      and membership.revoked_at is null
      and membership.adult_id is not null;
  if not found then
    raise exception 'Household surprise unavailable' using errcode = '42501';
  end if;
  return purchaser;
end;
$$;

-- The instant a reveal day starts for the household. No day gives no instant.
create function private.household_surprise_reveal_at(household_id uuid, reveal_on date)
returns timestamptz
language plpgsql
set search_path = ''
as $$
declare
  zone text;
begin
  if reveal_on is null then
    return null;
  end if;
  select household.timezone into zone
    from public.household_spaces as household where household.id = $1;
  if not found or not reveal_on > (now() at time zone zone)::date then
    raise exception 'Invalid household surprise day' using errcode = '22023';
  end if;
  return reveal_on::timestamp at time zone zone;
end;
$$;

-- Locks and returns the purchaser's own mark while it is still hidden. A mark
-- is revealed once it has been revealed by hand or its reveal instant has come.
create function private.lock_hidden_household_surprise(household_id uuid, purchaser text, transaction_id text)
returns public.household_surprises
language plpgsql
set search_path = ''
as $$
declare
  mark public.household_surprises;
begin
  select surprise.* into mark
    from public.household_surprises as surprise
    where surprise.household_id = $1
      and surprise.purchaser_adult_id = $2
      and surprise.transaction_id = $3
    for update;
  if not found or mark.revealed_at is not null or mark.reveal_at <= now() then
    raise exception 'Household surprise unavailable' using errcode = '22023';
  end if;
  return mark;
end;
$$;

revoke all on function private.lock_household_surprise_purchaser(uuid, uuid),
  private.household_surprise_reveal_at(uuid, date),
  private.lock_hidden_household_surprise(uuid, text, text)
  from public, anon, authenticated, service_role;

create function public.mark_household_surprise(
  household_id uuid, expected_membership_id uuid, transaction_id text, reveal_on date
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  purchaser text;
  reveal_time timestamptz;
  transactions jsonb;
begin
  purchaser := private.lock_household_surprise_purchaser($1, $2);
  if transaction_id is null or length(transaction_id) = 0 then
    raise exception 'Invalid household surprise arguments' using errcode = '22023';
  end if;
  reveal_time := private.household_surprise_reveal_at($1, $4);

  -- A purchase can be marked before the budget holds it. Once the budget holds
  -- it, only the adult it belongs to can mark it.
  select budget.document #> '{card,transactions}' into transactions
    from public.household_budgets as budget where budget.household_id = $1;
  if jsonb_typeof(transactions) = 'array' and exists (
    select from jsonb_array_elements(transactions) as held(value)
      where held.value ->> 'id' = $3
        and held.value ->> 'personId' is distinct from purchaser
  ) then
    raise exception 'Household surprise unavailable' using errcode = '22023';
  end if;

  if exists (
    select from public.household_surprises as surprise
      where surprise.household_id = $1
        and surprise.purchaser_adult_id = purchaser
        and surprise.transaction_id = $3
  ) then
    -- Marking again only changes the day, and never hides a revealed purchase again.
    perform private.lock_hidden_household_surprise($1, purchaser, $3);
    update public.household_surprises as surprise set reveal_on = $4, reveal_at = reveal_time
      where surprise.household_id = $1
        and surprise.purchaser_adult_id = purchaser
        and surprise.transaction_id = $3;
    return;
  end if;

  insert into public.household_surprises
    (household_id, transaction_id, purchaser_adult_id, membership_id, reveal_on, reveal_at)
    values ($1, $3, purchaser, $2, $4, reveal_time);
end;
$$;

create function public.set_household_surprise_day(
  household_id uuid, expected_membership_id uuid, transaction_id text, reveal_on date
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  purchaser text;
  reveal_time timestamptz;
begin
  purchaser := private.lock_household_surprise_purchaser($1, $2);
  reveal_time := private.household_surprise_reveal_at($1, $4);
  perform private.lock_hidden_household_surprise($1, purchaser, $3);
  update public.household_surprises as surprise set reveal_on = $4, reveal_at = reveal_time
    where surprise.household_id = $1
      and surprise.purchaser_adult_id = purchaser
      and surprise.transaction_id = $3;
end;
$$;

create function public.reveal_household_surprise(
  household_id uuid, expected_membership_id uuid, transaction_id text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  purchaser text;
begin
  purchaser := private.lock_household_surprise_purchaser($1, $2);
  perform private.lock_hidden_household_surprise($1, purchaser, $3);
  update public.household_surprises as surprise set revealed_at = now()
    where surprise.household_id = $1
      and surprise.purchaser_adult_id = purchaser
      and surprise.transaction_id = $3;
end;
$$;

revoke all on function public.mark_household_surprise(uuid, uuid, text, date),
  public.set_household_surprise_day(uuid, uuid, text, date),
  public.reveal_household_surprise(uuid, uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function public.mark_household_surprise(uuid, uuid, text, date),
  public.set_household_surprise_day(uuid, uuid, text, date),
  public.reveal_household_surprise(uuid, uuid, text)
  to authenticated;
