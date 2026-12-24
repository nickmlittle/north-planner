-- What setting up needs that the first setup functions had no place for.
--
-- A payday step ticked by hand that the bank never shows: someone can say it still needs moving. Setup writes nothing to
-- the budget, so the tick stays there, and the link says not to go by it. That lasts as long as the link that setup made:
-- undoing, unlinking or linking again leaves it behind without anything having to clear it.

create table private.uncounted_ticks (
  source_pot_id uuid not null references private.source_pots (id) on delete cascade,
  setup_id uuid not null references private.account_setups (id) on delete cascade,
  month text not null check (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  step_key text not null check (length(step_key) between 1 and 300),
  primary key (source_pot_id, setup_id, month, step_key)
);
alter table private.uncounted_ticks enable row level security;
revoke all on private.uncounted_ticks from public, anon, authenticated, service_role;

-- Finishing is as it was, with those ticks as well. An app that doesn't send any still works.
alter function public.finish_setup(uuid, uuid, timestamptz, jsonb, jsonb, jsonb, jsonb) set schema private;
revoke all on function private.finish_setup(uuid, uuid, timestamptz, jsonb, jsonb, jsonb, jsonb) from public, anon, authenticated, service_role;

create function public.finish_setup(
  setup_id uuid, expected_membership_id uuid, expected_looked_back_at timestamptz, links jsonb, accepted_payday_moves jsonb, moved_before jsonb, held_at_start jsonb,
  uncounted_ticks jsonb default '[]'
)
returns void language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  setup private.account_setups := private.lock_account_setup($1, $2);
  changed integer;
begin
  if setup.state = 'finished' then
    return;
  end if;
  if jsonb_typeof($8) is distinct from 'array' then
    perform private.refuse_setup('Invalid account setup');
  end if;
  perform private.finish_setup($1, $2, $3, $4, $5, $6, $7);
  -- Only a step into a pot this setup has just linked: its key ends with that pot's ID.
  insert into private.uncounted_ticks (source_pot_id, setup_id, month, step_key)
    select pot.id, setup.id, row.value ->> 'month', row.value ->> 'step_key' from jsonb_array_elements($8) as row(value)
      join private.source_pots as pot on pot.id = (row.value ->> 'source_id')::uuid and pot.linked_by_setup_id = setup.id
        and right(row.value ->> 'step_key', length(pot.north_pot_id) + 1) = ':' || pot.north_pot_id
      where row.value ->> 'month' ~ '^[0-9]{4}-(0[1-9]|1[0-2])$' and length(row.value ->> 'step_key') <= 300;
  get diagnostics changed = row_count;
  if changed <> jsonb_array_length($8) then
    perform private.refuse_setup('Invalid tick');
  end if;
end;
$$;
revoke all on function public.finish_setup(uuid, uuid, timestamptz, jsonb, jsonb, jsonb, jsonb, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.finish_setup(uuid, uuid, timestamptz, jsonb, jsonb, jsonb, jsonb, jsonb) to authenticated;

-- When a connection with no finished setup ends by itself, as private.idle_connections has it. Nothing once one is finished.
create function private.unfinished_ends_at(target_connection uuid)
returns timestamptz language sql stable set search_path = '' as $$
  select greatest(connection.created_at, (select max(setup.finished_at) from private.account_setups as setup where setup.connection_id = connection.id)) + interval '30 days'
    from public.account_connections as connection where connection.id = target_connection and connection.state <> 'ended'
      and not exists (select from private.account_setups as setup where setup.connection_id = connection.id and setup.state = 'finished');
$$;
revoke all on function private.unfinished_ends_at(uuid) from public, anon, authenticated, service_role;

-- As before, with the ticks not to go by on each linked pot, and on each connection when it was made, when it ends if setup
-- isn't finished, and the last finished setup, which can be undone.
create or replace function private.account_rows(target_household uuid, target_membership uuid)
returns jsonb language sql stable set search_path = '' as $$
  with accounts as (
    select account.*, (account.joint or account.owner_membership_id = target_membership) as mine, owner.adult_id as owner_adult_id
      from private.source_accounts as account left join public.household_memberships as owner on owner.id = account.owner_membership_id
      where account.household_id = target_household
  ), pots as (
    select pot.*, account.mine, account.provider, account.owner_adult_id
      from private.source_pots as pot join accounts as account on account.id = pot.source_account_id
      where account.mine or pot.north_pot_id is not null
  ), shown as (
    select * from accounts as account where account.mine or account.north_account_id is not null
  ), sources as (
    select 'account' as kind, shown.id from shown union all select 'pot', pots.id from pots
  )
  select jsonb_build_object(
    'connections', (select coalesce(jsonb_agg(jsonb_build_object('id', connection.id, 'membership_id', connection.membership_id, 'adult_id', membership.adult_id,
        'provider', connection.provider, 'state', connection.state, 'signed_in', held.access_secret_id is not null, 'approval_ends_on', connection.approval_ends_on,
        'reaches_back_to', connection.reaches_back_to, 'last_good_update_at', connection.last_good_update_at,
        'failing', private.is_failing(connection.id), 'connected_at', connection.created_at, 'ends_at', private.unfinished_ends_at(connection.id),
        'finished_setup', (select jsonb_build_object('id', setup.id, 'finished_at', setup.finished_at) from private.account_setups as setup
          where setup.connection_id = connection.id and setup.state = 'finished' order by setup.run desc limit 1)) order by connection.created_at, connection.id), '[]')
      from public.account_connections as connection
      join public.household_memberships as membership on membership.id = connection.membership_id
      left join private.account_connection_secrets as held on held.connection_id = connection.id
      where connection.household_id = target_household),
    'accounts', (select coalesce(jsonb_agg(jsonb_build_object('id', shown.id, 'provider', shown.provider, 'connection_id', shown.fed_by_connection_id,
        'kind', shown.kind, 'currency', shown.currency, 'joint', shown.joint, 'closed', shown.closed, 'owner_adult_id', shown.owner_adult_id,
        'north_account_id', shown.north_account_id, 'counts_from', shown.counts_from, 'moved_before_pence', shown.moved_before_pence,
        'missing_from', shown.missing_from, 'missing_to', shown.missing_to) order by shown.joint, shown.id), '[]') from shown),
    'pots', (select coalesce(jsonb_agg(jsonb_build_object('id', pots.id, 'source_account_id', pots.source_account_id, 'provider', pots.provider,
        'owner_adult_id', pots.owner_adult_id, 'name', case when pots.mine then pots.name end, 'closed', pots.closed,
        'spent_from_directly', pots.spent_from_directly, 'north_pot_id', pots.north_pot_id, 'counts_from', pots.counts_from,
        'moved_before_pence', pots.moved_before_pence, 'held_at_start_pence', pots.held_at_start_pence, 'unexplained_pence', pots.unexplained_pence,
        'uncounted_ticks', (select jsonb_agg(jsonb_build_object('month', tick.month, 'step_key', tick.step_key) order by tick.month, tick.step_key)
          from private.uncounted_ticks as tick where tick.source_pot_id = pots.id and tick.setup_id = pots.linked_by_setup_id))
        order by pots.source_account_id, pots.id), '[]') from pots),
    'readings', (select coalesce(jsonb_agg(private.latest_reading(sources.kind, sources.id) order by sources.kind, sources.id)
        filter (where private.latest_reading(sources.kind, sources.id) is not null), '[]') from sources),
    'moves', (select coalesce(jsonb_agg(private.move_row(move) || jsonb_build_object(
          'accepted', case when accepted.setup_id is not null then coalesce(accepted.answer, 'true'::jsonb) end) order by move.at, move.provider_id), '[]')
      from pots join private.bank_moves as move on move.source_pot_id = pots.id
      left join private.accepted_moves as accepted on accepted.source_account_id = move.source_account_id and accepted.provider_id = move.provider_id
      where pots.north_pot_id is not null and (move.at >= pots.counts_from or accepted.setup_id is not null)),
    'stopped', (select jsonb_build_object('at', stop.stopped_at, 'by_adult_id', membership.adult_id)
      from private.household_sync_stops as stop join public.household_memberships as membership on membership.id = stop.by_membership_id where stop.household_id = target_household)
  );
$$;

-- As before, and a budget with that mark is refused, as the app's decoder refuses it.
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
  -- In memory only: the ticks setup was told not to go by, taken off the budget on screen.
  if document ? 'uncountedTicks' then return 'ticks'; end if;
  if document -> 'ticks' is not null and not private.v3_ticks_valid(document -> 'ticks') then return 'ticks'; end if;
  -- A payday tick is marked only by who made it.
  if exists (
    select from jsonb_each(document -> 'ticks') as month(key, value), jsonb_each(month.value) as tick(key, value)
    where private.is_from_bank(tick.value - 'id')
  ) then return 'ticks'; end if;
  if document -> 'card' is not null
    and not private.v3_card_valid(document -> 'card', accounts, pots, people) then return 'card'; end if;
  if document -> 'card' is not null and private.card_has_bank_records(document -> 'card') then return 'card'; end if;
  if document -> 'bills' is not null and not private.v3_bills_valid(document -> 'bills') then return 'bills'; end if;
  if document -> 'scenarios' is not null and not private.v3_scenarios_valid(document -> 'scenarios') then return 'scenarios'; end if;
  return null;
end;
$$;

