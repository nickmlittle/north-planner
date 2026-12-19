create table private.household_persistence_activation (
  household_id uuid primary key references public.household_spaces (id),
  activated_at timestamptz not null
);

create table private.household_prior_budgets (
  household_id uuid primary key references public.household_budgets (household_id),
  document jsonb not null check (pg_catalog.jsonb_typeof(document) = 'object'),
  revision integer not null check (revision > 0)
);

alter table private.household_persistence_activation enable row level security;
alter table private.household_prior_budgets enable row level security;

revoke all on private.household_persistence_activation, private.household_prior_budgets
  from public, anon, authenticated, service_role;

create function public.read_household_budget_snapshot(household_id uuid)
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
    and private.is_household_member(budget.household_id);

  if not found then
    raise exception 'Household budget unavailable' using errcode = '42501';
  end if;

  return snapshot;
end;
$$;

revoke all on function public.read_household_budget_snapshot(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.read_household_budget_snapshot(uuid) to authenticated;
