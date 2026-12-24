-- What Settings needs to know about undoing a setup: whether it still can be, and that the last one was.

-- Money has moved in or out of a pot or account this setup linked since it was finished. One rule, for the button and for undo itself.
create function private.moved_since_finish(target_setup uuid)
returns boolean language sql stable set search_path = '' as $$
  select exists (
    select from private.account_setups as setup
      join private.bank_moves as move on move.at > setup.finished_at
      join private.source_pots as pot on pot.id = move.source_pot_id
      join private.source_accounts as account on account.id = move.source_account_id
      where setup.id = target_setup and (pot.linked_by_setup_id = setup.id or account.linked_by_setup_id = setup.id)
  );
$$;
revoke all on function private.moved_since_finish(uuid) from public, anon, authenticated, service_role;

-- As before, with that rule in one place.
create or replace function public.undo_setup(setup_id uuid, expected_membership_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  setup private.account_setups := private.lock_account_setup($1, $2);
begin
  if setup.state = 'undone' then
    return;
  end if;
  if setup.state <> 'finished' or private.moved_since_finish(setup.id) then
    perform private.refuse_setup('The account setup can no longer be undone');
  end if;
  update private.source_accounts as account set north_account_id = null, counts_from = null, moved_before_pence = null, linked_by_setup_id = null where account.linked_by_setup_id = setup.id;
  update private.source_pots as pot set north_pot_id = null, counts_from = null, moved_before_pence = null, held_at_start_pence = null, linked_by_setup_id = null where pot.linked_by_setup_id = setup.id;
  delete from private.accepted_moves as accepted where accepted.setup_id = setup.id;
  update private.account_setups as made set state = 'undone' where made.id = setup.id;
end;
$$;

-- As before, with whether the last finished setup can still be undone, and whether the last one was.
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
        'finished_setup', (select jsonb_build_object('id', setup.id, 'finished_at', setup.finished_at, 'can_undo', not private.moved_since_finish(setup.id)) from private.account_setups as setup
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
