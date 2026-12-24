-- A connection in use never ends by itself, and a setup with nothing left to undo doesn't offer to.

-- Whether a connection feeds anything linked in North, whoever linked it. Two adults' connections can both show a joint account.
create function private.feeds_linked(target_connection uuid)
returns boolean language sql stable set search_path = '' as $$
  select exists (
    select from private.source_accounts as account where account.fed_by_connection_id = target_connection
      and (account.north_account_id is not null or exists (select from private.source_pots as pot where pot.source_account_id = account.id and pot.north_pot_id is not null))
  );
$$;
-- Whether anything a setup linked still is.
create function private.links_from_setup(target_setup uuid)
returns boolean language sql stable set search_path = '' as $$
  select exists (select from private.source_accounts as account where account.linked_by_setup_id = target_setup and account.north_account_id is not null)
    or exists (select from private.source_pots as pot where pot.linked_by_setup_id = target_setup and pot.north_pot_id is not null);
$$;
revoke all on function private.feeds_linked(uuid), private.links_from_setup(uuid) from public, anon, authenticated, service_role;

-- When a connection with no finished setup ends by itself. Nothing once one is finished, or while it feeds something linked.
create or replace function private.unfinished_ends_at(target_connection uuid)
returns timestamptz language sql stable set search_path = '' as $$
  select greatest(connection.created_at, (select max(setup.finished_at) from private.account_setups as setup where setup.connection_id = connection.id)) + interval '30 days'
    from public.account_connections as connection where connection.id = target_connection and connection.state <> 'ended' and not private.feeds_linked(connection.id)
      and not exists (select from private.account_setups as setup where setup.connection_id = connection.id and setup.state = 'finished');
$$;

-- What the daily run is about to end, by that same rule, and a removed adult's whatever it feeds. private.end_idle_connections ends exactly these.
create or replace function private.idle_connections()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(connection.id order by connection.id), '[]')
    from public.account_connections as connection
    join public.household_memberships as membership on membership.id = connection.membership_id
    where connection.state <> 'ended' and (membership.revoked_at is not null or private.unfinished_ends_at(connection.id) < clock_timestamp());
$$;

-- As before, but the last finished setup can be undone only while something it linked still is.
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
        'finished_setup', (select jsonb_build_object('id', setup.id, 'finished_at', setup.finished_at, 'can_undo', private.links_from_setup(setup.id) and not private.moved_since_finish(setup.id)) from private.account_setups as setup
          where setup.connection_id = connection.id and setup.state = 'finished' order by setup.run desc limit 1),
        'setup_undone', coalesce((select setup.state = 'undone' from private.account_setups as setup where setup.connection_id = connection.id order by setup.run desc limit 1), false)) order by connection.created_at, connection.id), '[]')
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
