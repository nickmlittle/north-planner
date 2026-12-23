-- Tells the household's open screens when a refresh changed what they show, so they read their rows again.
-- Each member hears it on a channel of their own. Who is sent to is looked up every time, so someone removed from the
-- household is sent nothing more, even on a channel they still have open.

-- What one member may see. public.read_account_rows checks who is asking and hands this on.
create function private.account_rows(target_household uuid, target_membership uuid)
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
        'reaches_back_to', connection.reaches_back_to, 'last_good_update_at', connection.last_good_update_at) order by connection.created_at, connection.id), '[]')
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
        'moved_before_pence', pots.moved_before_pence, 'held_at_start_pence', pots.held_at_start_pence, 'unexplained_pence', pots.unexplained_pence)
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

create or replace function public.read_account_rows(household_id uuid, expected_membership_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_active_membership(auth.uid(), $1, $2) then
    raise exception 'Account connection unavailable' using errcode = '42501';
  end if;
  return private.account_rows($1, $2);
end;
$$;

-- What each member could see when they were last told, as a hash.
create table private.told_members (
  membership_id uuid primary key references public.household_memberships (id) on delete cascade,
  rows_hash text not null
);
alter table private.told_members enable row level security;
revoke all on private.told_members from public, anon, authenticated, service_role;

-- When a balance was last confirmed, and when the bank was last read, move on with every refresh. They aren't news.
create function private.account_rows_hash(target_household uuid, target_membership uuid)
returns text language sql stable set search_path = '' as $$
  select md5(jsonb_build_array(rows - 'connections' - 'readings',
      (select jsonb_agg(row.value - 'last_good_update_at' order by row.place) from jsonb_array_elements(rows -> 'connections') with ordinality as row(value, place)),
      (select jsonb_agg(row.value - 'confirmed_at' order by row.place) from jsonb_array_elements(rows -> 'readings') with ordinality as row(value, place)))::text)
    from private.account_rows(target_household, target_membership) as rows;
$$;

create function private.tell_open_screens(target_connection uuid)
returns void language plpgsql set search_path = '' as $$
declare
  member record;
begin
  for member in
    select membership.id, private.account_rows_hash(membership.household_id, membership.id) as rows_hash
      from public.account_connections as connection
      join public.household_memberships as membership on membership.household_id = connection.household_id
      where connection.id = target_connection and membership.revoked_at is null and membership.adult_id is not null
      order by membership.id
  loop
    insert into private.told_members as told (membership_id, rows_hash) values (member.id, member.rows_hash)
      on conflict on constraint told_members_pkey do update set rows_hash = excluded.rows_hash where told.rows_hash <> excluded.rows_hash;
    if found then
      -- Sent when this transaction commits, so whoever hears it can already read the rows.
      perform realtime.send('{}'::jsonb, 'changed', 'bank:' || member.id, true);
    end if;
  end loop;
end;
$$;

-- As before, and then tells the open screens. If that fails the update stands, and the next one tells them.
create or replace function private.finish_account_update(target_update uuid, new_outcome text, new_reaches timestamptz, was_reread boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  target_connection uuid;
  began timestamptz;
begin
  update public.account_updates as made
    set finished_at = clock_timestamp(), outcome = new_outcome, reaches = new_reaches, reread = was_reread,
      place = case when new_outcome = 'good' then null else made.place end
    where made.id = target_update and made.finished_at is null
    returning made.connection_id, made.started_at into target_connection, began;
  if not found then
    return;
  end if;
  if new_outcome = 'good' then
    update public.account_connections as connection
      set last_good_update_at = began, reaches_back_to = least(connection.reaches_back_to, new_reaches),
        state = case when connection.state in ('catching-up', 'failed') then 'active' else connection.state end
      where connection.id = target_connection and connection.state <> 'ended';
  end if;
  begin
    perform private.tell_open_screens(target_connection);
  exception when others then
    raise warning 'Open screens were not told: %', sqlstate;
  end;
end;
$$;

revoke all on function private.account_rows(uuid, uuid), private.account_rows_hash(uuid, uuid), private.tell_open_screens(uuid)
  from public, anon, authenticated, service_role;

-- Only for listening. With no policy for insert, no browser can send.
create policy "Active members can hear that their bank rows changed"
  on realtime.messages for select to authenticated
  using (extension = 'broadcast' and exists (
    select from public.household_memberships as membership
      where 'bank:' || membership.id = (select realtime.topic()) and membership.user_id = (select auth.uid())
        and membership.revoked_at is null and membership.adult_id is not null
  ));
