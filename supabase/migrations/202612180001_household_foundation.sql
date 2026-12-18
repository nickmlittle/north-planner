create schema private;
revoke all on schema private from public, anon, authenticated, service_role;
grant usage on schema private to authenticated;

create table public.household_spaces (
  id uuid primary key default gen_random_uuid(),
  timezone text not null,
  created_at timestamptz not null default now()
);

create table public.household_budgets (
  household_id uuid primary key references public.household_spaces (id),
  document jsonb not null check (jsonb_typeof(document) = 'object'),
  revision integer not null default 1 check (revision > 0)
);

create table public.household_memberships (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.household_spaces (id),
  -- Account deletion must resolve access and history explicitly.
  user_id uuid not null references auth.users (id) on delete restrict,
  role text not null check (role in ('owner', 'member')),
  adult_id text,
  joined_at timestamptz not null default now(),
  revoked_at timestamptz
);

create unique index household_memberships_active_user
  on public.household_memberships (household_id, user_id)
  where revoked_at is null;
create unique index household_memberships_active_adult
  on public.household_memberships (household_id, adult_id)
  where revoked_at is null and adult_id is not null;

create function private.validate_household_timezone()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select from pg_catalog.pg_timezone_names where name = new.timezone
  ) then
    raise exception 'Unknown household timezone' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger validate_household_timezone
  before insert or update of timezone on public.household_spaces
  for each row execute function private.validate_household_timezone();

create function private.prevent_membership_id_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.id is distinct from new.id then
    raise exception 'Household membership ID is immutable' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger prevent_membership_id_change
  before update of id on public.household_memberships
  for each row execute function private.prevent_membership_id_change();

-- Read membership as the table owner so the memberships policy can use this
-- predicate without re-entering row-level security on the same table.
create function private.is_household_member(household_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select from public.household_memberships as membership
    where membership.household_id = $1
      and membership.user_id = (select auth.uid())
      and membership.revoked_at is null
  );
$$;

create function private.is_household_owner(household_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select from public.household_memberships as membership
    where membership.household_id = $1
      and membership.user_id = (select auth.uid())
      and membership.role = 'owner'
      and membership.revoked_at is null
  );
$$;

revoke all on function private.validate_household_timezone(), private.prevent_membership_id_change(),
  private.is_household_member(uuid), private.is_household_owner(uuid)
  from public, anon, authenticated, service_role;
grant execute on function private.is_household_member(uuid), private.is_household_owner(uuid)
  to authenticated;

alter table public.household_spaces enable row level security;
alter table public.household_budgets enable row level security;
alter table public.household_memberships enable row level security;

revoke all on public.household_spaces, public.household_budgets, public.household_memberships
  from public, anon, authenticated, service_role;
grant select on public.household_spaces, public.household_budgets, public.household_memberships
  to authenticated, anon;

create policy "Active members can read their household"
  on public.household_spaces for select to authenticated
  using (private.is_household_member(id));
create policy "Active members can read their household budget"
  on public.household_budgets for select to authenticated
  using (private.is_household_member(household_id));
create policy "Active members can read their household memberships"
  on public.household_memberships for select to authenticated
  using (private.is_household_member(household_id));
