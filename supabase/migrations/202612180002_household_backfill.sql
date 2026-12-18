create table private.household_backfill_sources (
  source_table text not null check (source_table in ('budgets', 'households')),
  source_user_id uuid not null unique,
  household_id uuid not null unique references public.household_spaces (id),
  source_revision integer not null check (source_revision > 0),
  source_document jsonb not null check (jsonb_typeof(source_document) = 'object'),
  timezone text not null,
  migrated_at timestamptz not null default now(),
  primary key (source_table, source_user_id)
);

alter table private.household_backfill_sources enable row level security;
revoke all on private.household_backfill_sources from public, anon, authenticated, service_role;

create function private.backfill_household(
  source_table text,
  source_user_id uuid,
  expected_revision integer,
  expected_document jsonb,
  timezone text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  chosen_revision integer;
  chosen_document jsonb;
  existing_source private.household_backfill_sources%rowtype;
  destination_id uuid;
begin
  if $1 is null or $1 not in ('budgets', 'households') then
    raise exception 'Unknown household backfill source' using errcode = '22023';
  end if;

  -- Serialize requests for an account even when they choose different source tables.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended($2::text, 202612180002));

  -- Keep the account and row stable from verification through the copy.
  perform 1 from auth.users as account where account.id = $2 for key share;
  if not found then
    raise exception 'Household backfill account does not exist' using errcode = '22023';
  end if;

  if $1 = 'budgets' then
    select source.revision, source.document into chosen_revision, chosen_document
      from public.budgets as source where source.user_id = $2 for update;
  else
    select source.revision, source.document into chosen_revision, chosen_document
      from public.households as source where source.user_id = $2 for update;
  end if;

  if not found then
    raise exception 'Household backfill source does not exist' using errcode = '22023';
  end if;
  if chosen_revision is distinct from $3 or chosen_document is distinct from $4 then
    raise exception 'Household backfill source changed' using errcode = '22023';
  end if;

  select source.* into existing_source
    from private.household_backfill_sources as source where source.source_user_id = $2;

  if found then
    if existing_source.source_table is distinct from $1
      or existing_source.source_revision is distinct from $3
      or existing_source.source_document is distinct from $4
      or existing_source.timezone is distinct from $5 then
      raise exception 'Household backfill already recorded with different inputs' using errcode = '22023';
    end if;
    return existing_source.household_id;
  end if;

  insert into public.household_spaces (timezone)
    values ($5) returning id into destination_id;
  insert into public.household_budgets (household_id, document, revision)
    values (destination_id, chosen_document, chosen_revision);
  insert into public.household_memberships (household_id, user_id, role, adult_id)
    values (destination_id, $2, 'owner', null);
  insert into private.household_backfill_sources
    (source_table, source_user_id, household_id, source_revision, source_document, timezone)
    values ($1, $2, destination_id, chosen_revision, chosen_document, $5);

  return destination_id;
end;
$$;

create function private.household_backfill_drift()
returns table (household_id uuid, source_table text, source_user_id uuid, drifted boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select mapped.household_id, mapped.source_table, mapped.source_user_id,
    case mapped.source_table
      when 'budgets' then budget.revision is distinct from mapped.source_revision
        or budget.document is distinct from mapped.source_document
      when 'households' then legacy.revision is distinct from mapped.source_revision
        or legacy.document is distinct from mapped.source_document
    end
  from private.household_backfill_sources as mapped
  left join public.budgets as budget
    on mapped.source_table = 'budgets' and budget.user_id = mapped.source_user_id
  left join public.households as legacy
    on mapped.source_table = 'households' and legacy.user_id = mapped.source_user_id;
$$;

revoke all on function private.backfill_household(text, uuid, integer, jsonb, text),
  private.household_backfill_drift() from public, anon, authenticated, service_role;
grant usage on schema private to service_role;
grant execute on function private.backfill_household(text, uuid, integer, jsonb, text),
  private.household_backfill_drift() to service_role;
