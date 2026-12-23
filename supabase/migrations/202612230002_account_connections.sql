-- Accounts read from a bank or another provider. They sit beside the budget, which nothing here ever writes.
-- A connection belongs to one adult's membership. Browsers read accounts, pots, balances and moves only through
-- public.read_account_rows and public.read_setup. The server's functions act as service_role, which can run the private
-- functions granted at the end and can read none of the tables.
create extension if not exists supabase_vault with schema vault;

create table public.account_connections (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.household_spaces (id),
  membership_id uuid not null references public.household_memberships (id),
  provider text not null check (length(provider) > 0),
  state text not null default 'awaiting-approval'
    check (state in ('awaiting-approval', 'catching-up', 'active', 'needs-approval', 'failed', 'ended')),
  approval_ends_on date,
  reaches_back_to timestamptz,
  last_good_update_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index account_connections_open
  on public.account_connections (membership_id, provider) where state <> 'ended';

create table public.account_updates (
  id uuid primary key default gen_random_uuid(),
  connection_id uuid not null references public.account_connections (id),
  started_at timestamptz not null default clock_timestamp(),
  finished_at timestamptz,
  outcome text check (outcome in ('good', 'limited', 'failed', 'approve-again')),
  reaches timestamptz,
  reread boolean not null default false,
  -- Where a long read stopped, so the next one carries on. Not readable by browsers.
  place jsonb,
  check ((finished_at is null) = (outcome is null))
);
create index account_updates_connection on public.account_updates (connection_id, started_at desc);

create table private.account_connection_secrets (
  connection_id uuid primary key references public.account_connections (id) on delete cascade,
  provider_user_id text,
  access_secret_id uuid,
  refresh_secret_id uuid,
  access_expires_at timestamptz,
  -- Goes up each time the pair is replaced, so a renewal never overwrites a newer sign-in.
  tokens_version integer not null default 0,
  state_hash text unique,
  state_expires_at timestamptz,
  webhook_key text not null unique
    default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
);

create table private.source_accounts (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.household_spaces (id),
  provider text not null,
  kind text not null check (kind in ('current', 'investment')),
  currency text not null,
  joint boolean not null,
  closed boolean not null,
  -- Null for a joint account, which is nobody's alone.
  owner_membership_id uuid references public.household_memberships (id),
  owner_provider_user_ids text[] not null default '{}',
  -- One connection at a time writes an account's rows.
  fed_by_connection_id uuid references public.account_connections (id),
  north_account_id text,
  counts_from timestamptz,
  moved_before_pence bigint,
  linked_by_setup_id uuid,
  missing_from timestamptz,
  missing_to timestamptz,
  -- Every transaction up to here has been read. A bank can leave one account out for a while, so each keeps its own.
  read_up_to timestamptz,
  check (joint = (owner_membership_id is null)),
  check ((north_account_id is null) = (counts_from is null))
);
create unique index source_accounts_north_account
  on private.source_accounts (household_id, north_account_id) where north_account_id is not null;

create table private.source_account_connections (
  connection_id uuid not null references public.account_connections (id) on delete cascade,
  provider_account_id text not null,
  source_account_id uuid references private.source_accounts (id) on delete cascade,
  primary key (connection_id, provider_account_id)
);

create table private.source_pots (
  id uuid primary key default gen_random_uuid(),
  source_account_id uuid not null references private.source_accounts (id) on delete cascade,
  name text not null,
  closed boolean not null,
  spent_from_directly boolean not null,
  north_pot_id text,
  counts_from timestamptz,
  moved_before_pence bigint,
  held_at_start_pence bigint,
  linked_by_setup_id uuid,
  -- What the pot held before the first stored move. From then on this plus every move must equal the reading.
  opening_pence bigint,
  unexplained_pence bigint not null default 0,
  check ((north_pot_id is null) = (counts_from is null))
);
create index source_pots_account on private.source_pots (source_account_id);

create table private.source_pot_connections (
  connection_id uuid not null references public.account_connections (id) on delete cascade,
  provider_pot_id text not null,
  -- The pot's own list of transactions, once a transfer has shown it.
  provider_list_id text,
  source_pot_id uuid references private.source_pots (id) on delete cascade,
  primary key (connection_id, provider_pot_id)
);

create table private.balance_readings (
  source_kind text not null check (source_kind in ('account', 'pot')),
  source_id uuid not null,
  true_at timestamptz not null,
  pence bigint not null,
  currency text not null,
  confirmed_at timestamptz not null,
  received_at timestamptz not null default clock_timestamp(),
  primary key (source_kind, source_id, true_at)
);

create table private.bank_transactions (
  source_account_id uuid not null references private.source_accounts (id) on delete cascade,
  provider_id text not null,
  list_provider_id text not null,
  at timestamptz not null,
  pence bigint not null,
  currency text not null,
  settled_at timestamptz,
  declined boolean not null,
  description text not null,
  merchant_name text,
  provider_kind text not null,
  by_provider_user_id text,
  source_pot_id uuid references private.source_pots (id) on delete cascade,
  primary key (source_account_id, provider_id)
);
create index bank_transactions_at on private.bank_transactions (source_account_id, at);

create table private.bank_moves (
  source_account_id uuid not null references private.source_accounts (id) on delete cascade,
  provider_id text not null,
  source_pot_id uuid not null references private.source_pots (id) on delete cascade,
  -- The change to the pot: positive into it.
  pence bigint not null,
  at timestamptz not null,
  label text not null check (label in ('person', 'round-up', 'bill', 'salary-sorter', 'other')),
  pair_id text,
  from_other_account boolean not null,
  by_provider_user_id text,
  -- The payment of the same amount that came into the main balance in the ten minutes before, if there was one.
  after_payment_in text,
  primary key (source_account_id, provider_id)
);
create index bank_moves_pot on private.bank_moves (source_pot_id, at);

create table private.account_setups (
  id uuid primary key default gen_random_uuid(),
  connection_id uuid not null references public.account_connections (id) on delete cascade,
  run integer not null,
  state text not null default 'started' check (state in ('started', 'finished', 'undone')),
  draft jsonb not null default '{}' check (jsonb_typeof(draft) = 'object'),
  looked_back_at timestamptz,
  finished_at timestamptz,
  unique (connection_id, run)
);
create unique index account_setups_started on private.account_setups (connection_id) where state = 'started';
alter table private.source_accounts add foreign key (linked_by_setup_id) references private.account_setups (id) on delete set null;
alter table private.source_pots add foreign key (linked_by_setup_id) references private.account_setups (id) on delete set null;

create table private.accepted_moves (
  source_account_id uuid not null,
  provider_id text not null,
  setup_id uuid not null references private.account_setups (id) on delete cascade,
  answer jsonb,
  primary key (source_account_id, provider_id),
  foreign key (source_account_id, provider_id) references private.bank_moves (source_account_id, provider_id) on delete cascade
);

create table private.connection_refresh_locks (
  connection_id uuid primary key references public.account_connections (id) on delete cascade,
  locked_until timestamptz not null,
  holder uuid,
  refresh_wanted boolean not null default false
);

create table private.household_sync_stops (
  household_id uuid primary key references public.household_spaces (id),
  stopped_at timestamptz not null default clock_timestamp(),
  by_membership_id uuid not null references public.household_memberships (id)
);

do $$
declare name text;
begin
  foreach name in array array['public.account_connections', 'public.account_updates', 'private.account_connection_secrets', 'private.source_accounts',
    'private.source_account_connections', 'private.source_pots', 'private.source_pot_connections', 'private.balance_readings', 'private.bank_transactions',
    'private.bank_moves', 'private.account_setups', 'private.accepted_moves', 'private.connection_refresh_locks', 'private.household_sync_stops'] loop
    execute format('alter table %s enable row level security', name);
    execute format('revoke all on %s from public, anon, authenticated, service_role', name);
  end loop;
end;
$$;

grant select on public.account_connections to authenticated;
grant select (id, connection_id, started_at, finished_at, outcome, reaches, reread) on public.account_updates to authenticated;
create policy "Active members can read their household connections"
  on public.account_connections for select to authenticated
  using (private.is_household_member(household_id));
create policy "Active members can read their household updates"
  on public.account_updates for select to authenticated
  using (exists (
    select from public.account_connections as connection
      where connection.id = connection_id and private.is_household_member(connection.household_id)
  ));

-- Who is asking -------------------------------------------------------------------------------------------------

create function private.is_active_membership(target_user uuid, target_household uuid, target_membership uuid)
returns boolean language sql stable set search_path = '' as $$
  select exists (
    select from public.household_memberships as membership
      where membership.id = target_membership and membership.household_id = target_household and membership.user_id = target_user
        and membership.revoked_at is null and membership.adult_id is not null
  );
$$;

-- Whether this person, in this membership, made the connection.
-- Removed, and not back under another membership.
create function private.has_left_household(target_membership uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select from public.household_memberships as former
      where former.id = target_membership and former.revoked_at is not null and not exists (
        select from public.household_memberships as current_one
          where current_one.household_id = former.household_id and current_one.user_id = former.user_id and current_one.revoked_at is null)
  );
$$;

create function private.owns_connection(target_user uuid, target_membership uuid, target_connection uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select from public.account_connections as connection
      where connection.id = target_connection and connection.membership_id = target_membership
        and private.is_active_membership(target_user, connection.household_id, target_membership)
  );
$$;

create function private.require_connection_owner(target_connection uuid, target_membership uuid)
returns void language plpgsql set search_path = '' as $$
begin
  if private.owns_connection(auth.uid(), target_membership, target_connection) is not true then
    raise exception 'Account connection unavailable' using errcode = '42501';
  end if;
end;
$$;

-- The one check before any call to a provider: the person is still in the household and nobody has stopped syncing.
create function private.connection_may_run(target_connection uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select from public.account_connections as connection
      join public.household_memberships as membership on membership.id = connection.membership_id
      where connection.id = target_connection and connection.state <> 'ended' and membership.revoked_at is null
        and not exists (select from private.household_sync_stops as stop where stop.household_id = connection.household_id)
  );
$$;

-- The adult a person at the provider is, worked out from the accounts they own. Their own account says who they are.
-- The other holder of a two-person joint account is the household's other adult.
create function private.provider_adult(target_household uuid, target_provider text, provider_user text)
returns text language sql stable set search_path = '' as $$
  with known as (
    select distinct account.owner_provider_user_ids[1] as provider_user_id, membership.adult_id
      from private.source_accounts as account
      join public.household_memberships as membership on membership.id = account.owner_membership_id
      where account.household_id = target_household and account.provider = target_provider
        and cardinality(account.owner_provider_user_ids) = 1 and membership.adult_id is not null
  ), adults as (
    select membership.adult_id from public.household_memberships as membership
      where membership.household_id = target_household and membership.revoked_at is null and membership.adult_id is not null
  )
  select coalesce(
    (select min(known.adult_id) from known where known.provider_user_id = provider_user having count(*) = 1),
    (select min(adults.adult_id) from adults
      where not exists (select from known where known.provider_user_id = provider_user)
        and adults.adult_id not in (select known.adult_id from known)
        and exists (
          select from private.source_accounts as account
            where account.household_id = target_household and account.provider = target_provider and account.joint
              and cardinality(account.owner_provider_user_ids) = 2 and provider_user = any(account.owner_provider_user_ids)
              and exists (select from known where known.provider_user_id = any(account.owner_provider_user_ids))
        )
      having count(*) = 1 and (select count(*) from adults) = 2)
  );
$$;

-- Connecting ----------------------------------------------------------------------------------------------------

create function private.begin_connection(
  target_user uuid, target_household uuid, target_membership uuid, target_provider text, new_state_hash text, new_state_expires_at timestamptz
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  found_id uuid;
  found_state text;
begin
  if not private.is_active_membership(target_user, target_household, target_membership)
    or not exists (select from private.household_persistence_activation as activation where activation.household_id = target_household) then
    return '{"refused":"unavailable"}';
  end if;
  perform private.lock_household_memberships(target_household);
  if not private.is_active_membership(target_user, target_household, target_membership) then
    return '{"refused":"unavailable"}';
  end if;
  if exists (select from private.household_sync_stops as stop where stop.household_id = target_household) then
    return '{"refused":"stopped"}';
  end if;
  select connection.id, connection.state into found_id, found_state from public.account_connections as connection
    where connection.membership_id = target_membership and connection.provider = target_provider and connection.state <> 'ended';
  if found_id is null then
    insert into public.account_connections (household_id, membership_id, provider)
      values (target_household, target_membership, target_provider) returning id into found_id;
    insert into private.account_connection_secrets (connection_id) values (found_id);
  elsif found_state <> 'awaiting-approval' then
    return '{"refused":"already-connected"}';
  end if;
  update private.account_connection_secrets as held set state_hash = new_state_hash, state_expires_at = new_state_expires_at
    where held.connection_id = found_id;
  return jsonb_build_object('connection_id', found_id);
end;
$$;

create function private.begin_approval_again(target_user uuid, target_membership uuid, target_connection uuid, new_state_hash text, new_state_expires_at timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not private.owns_connection(target_user, target_membership, target_connection) then
    return '{"refused":"unavailable"}';
  end if;
  if not private.connection_may_run(target_connection) then
    return '{"refused":"stopped"}';
  end if;
  update private.account_connection_secrets as held set state_hash = new_state_hash, state_expires_at = new_state_expires_at
    where held.connection_id = target_connection;
  return jsonb_build_object('connection_id', target_connection,
    'provider', (select connection.provider from public.account_connections as connection where connection.id = target_connection));
end;
$$;

-- A sign-in works once. Used, unknown and expired ones all look the same.
create function private.claim_connection_state(claimed_hash text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  found_id uuid;
  expires timestamptz;
begin
  select held.connection_id, held.state_expires_at into found_id, expires
    from private.account_connection_secrets as held where held.state_hash = claimed_hash for update;
  if not found then
    return null;
  end if;
  update private.account_connection_secrets as held set state_hash = null, state_expires_at = null where held.connection_id = found_id;
  if expires <= clock_timestamp() or not private.connection_may_run(found_id) then
    return null;
  end if;
  return jsonb_build_object('connection_id', found_id,
    'provider', (select connection.provider from public.account_connections as connection where connection.id = found_id));
end;
$$;

create function private.write_connection_tokens(target_connection uuid, new_access text, new_refresh text, new_expires_at timestamptz)
returns void language plpgsql set search_path = '' as $$
declare
  held private.account_connection_secrets;
begin
  select secrets.* into held from private.account_connection_secrets as secrets where secrets.connection_id = target_connection for update;
  if held.access_secret_id is null then
    held.access_secret_id := vault.create_secret(new_access);
  else
    perform vault.update_secret(held.access_secret_id, new_access);
  end if;
  if new_refresh is null then
    delete from vault.secrets as stored where stored.id = held.refresh_secret_id;
    held.refresh_secret_id := null;
  elsif held.refresh_secret_id is null then
    held.refresh_secret_id := vault.create_secret(new_refresh);
  else
    perform vault.update_secret(held.refresh_secret_id, new_refresh);
  end if;
  update private.account_connection_secrets as secrets
    set access_secret_id = held.access_secret_id, refresh_secret_id = held.refresh_secret_id,
      access_expires_at = new_expires_at, tokens_version = secrets.tokens_version + 1
    where secrets.connection_id = target_connection;
end;
$$;

-- After signing in. False, and nothing stored, when it is another person than the connection has, or it can't run.
create function private.save_connection_tokens(target_connection uuid, new_provider_user_id text, new_access text, new_refresh text, new_expires_at timestamptz)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  known_user text;
begin
  perform 1 from public.account_connections as connection where connection.id = target_connection for update;
  select held.provider_user_id into known_user from private.account_connection_secrets as held where held.connection_id = target_connection for update;
  if not found or not private.connection_may_run(target_connection) or coalesce(new_provider_user_id, '') = '' or known_user <> new_provider_user_id then
    return false;
  end if;
  -- One person's bank belongs to one adult. Otherwise someone sent a sign-in address could be attached to whoever sent it.
  perform pg_advisory_xact_lock(hashtextextended('provider person ' || new_provider_user_id, 0));
  if exists (select from public.account_connections as mine join public.account_connections as other on other.provider = mine.provider
      join private.account_connection_secrets as held on held.connection_id = other.id
      where mine.id = target_connection and other.membership_id <> mine.membership_id and other.state <> 'ended' and held.provider_user_id = new_provider_user_id) then
    return false;
  end if;
  perform private.write_connection_tokens(target_connection, new_access, new_refresh, new_expires_at);
  update private.account_connection_secrets as held set provider_user_id = new_provider_user_id where held.connection_id = target_connection;
  update public.account_connections as connection set state = 'awaiting-approval' where connection.id = target_connection;
  return true;
end;
$$;

-- Deliberately needs no lock: a new pair must never be lost because a refresh ran long. The version guards it instead.
create function private.renew_connection_tokens(target_connection uuid, expected_version integer, new_access text, new_refresh text, new_expires_at timestamptz)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.account_connections as connection where connection.id = target_connection and connection.state <> 'ended' for update;
  if not found then
    return false;
  end if;
  perform 1 from private.account_connection_secrets as held
    where held.connection_id = target_connection and held.tokens_version = expected_version and held.access_secret_id is not null for update;
  if not found then
    return false;
  end if;
  perform private.write_connection_tokens(target_connection, new_access, new_refresh, new_expires_at);
  return true;
end;
$$;

-- Everything a refresh needs to start. The tokens are left out when the connection may not run.
create function private.read_connection(target_connection uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'connection_id', connection.id, 'provider', connection.provider, 'state', connection.state,
    'may_run', private.connection_may_run(connection.id), 'last_good_update_at', connection.last_good_update_at,
    'tokens', case when held.access_secret_id is not null and private.connection_may_run(connection.id) then jsonb_build_object(
      'version', held.tokens_version, 'expires_at', held.access_expires_at,
      'access', (select stored.decrypted_secret from vault.decrypted_secrets as stored where stored.id = held.access_secret_id),
      'refresh', (select stored.decrypted_secret from vault.decrypted_secrets as stored where stored.id = held.refresh_secret_id)) end,
    'latest', (select jsonb_build_object('id', latest.id, 'outcome', latest.outcome, 'finished_at', latest.finished_at, 'place', latest.place)
      from public.account_updates as latest where latest.connection_id = connection.id order by latest.started_at desc limit 1))
  from public.account_connections as connection
  join private.account_connection_secrets as held on held.connection_id = connection.id
  where connection.id = target_connection;
$$;

-- With only_from, nothing changes unless that is still its state: the person may have signed in again meanwhile.
create function private.set_connection_state(target_connection uuid, new_state text, new_approval_ends_on date default null, only_from text default null)
returns void language sql security definer set search_path = '' as $$
  update public.account_connections as connection
    set state = new_state, approval_ends_on = coalesce(new_approval_ends_on, connection.approval_ends_on)
    where connection.id = target_connection and connection.state <> 'ended' and new_state <> 'ended' and (only_from is null or connection.state = only_from);
$$;

-- One refresh at a time -------------------------------------------------------------------------------------------

-- A caller that finds the lock held leaves a note, and whoever releases it runs one more refresh.
create function private.take_refresh_lock(target_connection uuid, new_holder uuid, seconds integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  taken boolean;
begin
  insert into private.connection_refresh_locks as held (connection_id, locked_until, holder)
    values (target_connection, clock_timestamp() + seconds * interval '1 second', new_holder)
    on conflict on constraint connection_refresh_locks_pkey do update set
      refresh_wanted = held.locked_until > clock_timestamp(),
      holder = case when held.locked_until > clock_timestamp() then held.holder else excluded.holder end,
      locked_until = case when held.locked_until > clock_timestamp() then held.locked_until else excluded.locked_until end
    returning held.holder = new_holder and not held.refresh_wanted into taken;
  return taken;
end;
$$;

create function private.renew_refresh_lock(target_connection uuid, current_holder uuid, seconds integer)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update private.connection_refresh_locks as held set locked_until = clock_timestamp() + seconds * interval '1 second'
    where held.connection_id = target_connection and held.holder = current_holder and held.locked_until > clock_timestamp();
  return found;
end;
$$;

-- True when another refresh was asked for meanwhile.
create function private.release_refresh_lock(target_connection uuid, current_holder uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  wanted boolean;
begin
  select held.refresh_wanted into wanted from private.connection_refresh_locks as held
    where held.connection_id = target_connection and held.holder = current_holder for update;
  if not found then
    return false;
  end if;
  update private.connection_refresh_locks as held set locked_until = clock_timestamp(), holder = null, refresh_wanted = false
    where held.connection_id = target_connection;
  return wanted;
end;
$$;

-- Every write a refresh makes starts here, so one that lost its lock, or was stopped or removed half-way, writes nothing.
create function private.require_refresh_holder(target_connection uuid, current_holder uuid)
returns void language plpgsql set search_path = '' as $$
begin
  perform 1 from private.connection_refresh_locks as held
    where held.connection_id = target_connection and held.holder = current_holder and held.locked_until > clock_timestamp() for update;
  if not found or not private.connection_may_run(target_connection) then
    raise exception 'The refresh no longer holds this connection' using errcode = '55000';
  end if;
end;
$$;

create function private.start_account_update(target_connection uuid, current_holder uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  made uuid;
begin
  perform private.require_refresh_holder(target_connection, current_holder);
  insert into public.account_updates (connection_id) values (target_connection) returning id into made;
  return made;
end;
$$;

create function private.save_update_place(target_update uuid, new_place jsonb)
returns void language sql security definer set search_path = '' as $$
  update public.account_updates as made set place = new_place where made.id = target_update;
$$;

-- A good update dates the connection from its start, so whatever arrived while it ran is read again next time.
create function private.finish_account_update(target_update uuid, new_outcome text, new_reaches timestamptz, was_reread boolean)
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
  if found and new_outcome = 'good' then
    update public.account_connections as connection
      set last_good_update_at = began, reaches_back_to = least(connection.reaches_back_to, new_reaches),
        state = case when connection.state in ('catching-up', 'failed') then 'active' else connection.state end
      where connection.id = target_connection and connection.state <> 'ended';
  end if;
end;
$$;

-- What a refresh stores -------------------------------------------------------------------------------------------

-- Matches what the provider listed to North's own rows, adds what is new and flags what has gone.
-- Returns the accounts this connection feeds.
create function private.save_source_accounts(target_connection uuid, current_holder uuid, accounts jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  connection public.account_connections;
  listed record;
  pot record;
  matched uuid;
  matched_pot uuid;
begin
  perform private.require_refresh_holder(target_connection, current_holder);
  select made.* into connection from public.account_connections as made where made.id = target_connection;
  if exists (select from private.source_account_connections as map where map.connection_id = target_connection) and not exists (
    select from private.source_account_connections as map
      join jsonb_array_elements(accounts) as given(value) on given.value ->> 'provider_id' = map.provider_account_id
      where map.connection_id = target_connection
  ) then
    return '{"refused":"other-accounts"}';
  end if;

  for listed in
    select given.value ->> 'provider_id' as provider_id, given.value ->> 'kind' as kind, given.value ->> 'currency' as currency,
        (given.value ->> 'joint')::boolean as joint, (given.value ->> 'closed')::boolean as closed,
        array(select jsonb_array_elements_text(given.value -> 'owner_ids')) as owner_ids, given.value -> 'pots' as pots
      from jsonb_array_elements(accounts) as given(value)
  loop
    select map.source_account_id into matched from private.source_account_connections as map
      where map.connection_id = target_connection and map.provider_account_id = listed.provider_id;
    if matched is null then
      -- The same account, from a connection its owner has since ended, or a joint one the other adult already feeds.
      select account.id into matched from private.source_accounts as account
        join private.source_account_connections as map on map.source_account_id = account.id
        left join public.household_memberships as owner on owner.id = account.owner_membership_id
        where account.household_id = connection.household_id and account.provider = connection.provider and account.joint = listed.joint
          and map.provider_account_id = listed.provider_id
          and (listed.joint or owner.user_id = (select mine.user_id from public.household_memberships as mine where mine.id = connection.membership_id))
        limit 1;
      -- A joint account the other adult feeds may have another ID there. It waits, unmatched, and never becomes a second account.
      if matched is null and not (listed.joint and exists (
        select from private.source_accounts as account
          join public.account_connections as feeder on feeder.id = account.fed_by_connection_id
          where account.household_id = connection.household_id and account.provider = connection.provider and account.joint
            and feeder.id <> target_connection and feeder.state <> 'ended'
      )) then
        insert into private.source_accounts (household_id, provider, kind, currency, joint, closed, owner_membership_id, owner_provider_user_ids, fed_by_connection_id)
          values (connection.household_id, connection.provider, listed.kind, listed.currency, listed.joint, listed.closed,
            case when listed.joint then null else connection.membership_id end, listed.owner_ids, target_connection)
          returning id into matched;
      end if;
      insert into private.source_account_connections (connection_id, provider_account_id, source_account_id)
        values (target_connection, listed.provider_id, matched)
        on conflict on constraint source_account_connections_pkey do update set source_account_id = excluded.source_account_id;
    end if;
    -- Taking over from a connection that has ended. Where each pot started is worked out afresh.
    update private.source_accounts as account
      set fed_by_connection_id = target_connection, owner_membership_id = case when account.joint then null else connection.membership_id end
      where account.id = matched and account.fed_by_connection_id <> target_connection
        and exists (select from public.account_connections as feeder where feeder.id = account.fed_by_connection_id and feeder.state = 'ended');
    if found then
      update private.source_pots as held set opening_pence = null, unexplained_pence = 0 where held.source_account_id = matched;
    end if;

    update private.source_accounts as account set currency = listed.currency, closed = listed.closed, owner_provider_user_ids = listed.owner_ids
      where account.id = matched and account.fed_by_connection_id = target_connection;
    if not found or jsonb_typeof(listed.pots) is distinct from 'array' then
      continue;
    end if;
    for pot in
      select given.value ->> 'provider_id' as provider_id, given.value ->> 'name' as name, (given.value ->> 'closed')::boolean as closed,
          (given.value ->> 'spent_from_directly')::boolean as spent_from_directly
        from jsonb_array_elements(listed.pots) as given(value)
    loop
      matched_pot := private.match_source_pot(target_connection, matched, pot.provider_id);
      update private.source_pots as held
        set name = pot.name, closed = pot.closed, spent_from_directly = pot.spent_from_directly,
          -- A pot that could be spent from had money leave unseen, so its start has to be worked out again.
          opening_pence = case when held.spent_from_directly and not pot.spent_from_directly then null else held.opening_pence end,
          unexplained_pence = case when pot.spent_from_directly then 0 else held.unexplained_pence end
        where held.id = matched_pot;
    end loop;
    update private.source_pots as held set closed = true
      where held.source_account_id = matched and not held.closed and not exists (
        select from private.source_pot_connections as map
          join jsonb_array_elements(listed.pots) as given(value) on given.value ->> 'provider_id' = map.provider_pot_id
          where map.connection_id = target_connection and map.source_pot_id = held.id
      );
  end loop;

  -- Only what this connection feeds and no longer reaches, and the pots inside it.
  update private.source_accounts as account set closed = true
    where account.fed_by_connection_id = target_connection and not account.closed and not exists (
      select from private.source_account_connections as map
        join jsonb_array_elements(accounts) as given(value) on given.value ->> 'provider_id' = map.provider_account_id
        where map.connection_id = target_connection and map.source_account_id = account.id
    );
  update private.source_pots as held set closed = true
    from private.source_accounts as account
    where account.id = held.source_account_id and account.fed_by_connection_id = target_connection and account.closed and not held.closed;

  return jsonb_build_object('accounts', private.fed_accounts(target_connection));
end;
$$;

-- North's row for a pot at the provider. One that was never listed, such as a pot since deleted, is kept as closed.
create function private.match_source_pot(target_connection uuid, target_account uuid, target_provider_pot text)
returns uuid language plpgsql set search_path = '' as $$
declare
  matched uuid;
begin
  select map.source_pot_id into matched from private.source_pot_connections as map
    join private.source_pots as pot on pot.id = map.source_pot_id
    where map.provider_pot_id = target_provider_pot and pot.source_account_id = target_account
    order by (map.connection_id = target_connection) desc limit 1;
  if matched is null then
    insert into private.source_pots (source_account_id, name, closed, spent_from_directly) values (target_account, '', true, false) returning id into matched;
  end if;
  insert into private.source_pot_connections (connection_id, provider_pot_id, source_pot_id) values (target_connection, target_provider_pot, matched)
    on conflict on constraint source_pot_connections_pkey do nothing;
  return matched;
end;
$$;

create function private.fed_accounts(target_connection uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'source_account_id', account.id, 'provider_id', map.provider_account_id, 'kind', account.kind, 'currency', account.currency,
      'joint', account.joint, 'closed', account.closed, 'missing_from', account.missing_from, 'missing_to', account.missing_to, 'read_up_to', account.read_up_to,
      'pots', (select coalesce(jsonb_agg(jsonb_build_object('source_pot_id', pot.id, 'provider_id', pot_map.provider_pot_id, 'list_id', pot_map.provider_list_id,
          'closed', pot.closed, 'spent_from_directly', pot.spent_from_directly) order by pot_map.provider_pot_id), '[]')
        from private.source_pots as pot join private.source_pot_connections as pot_map on pot_map.source_pot_id = pot.id and pot_map.connection_id = target_connection
        where pot.source_account_id = account.id)
    ) order by map.provider_account_id), '[]')
  from private.source_accounts as account
  join private.source_account_connections as map on map.source_account_id = account.id and map.connection_id = target_connection
  where account.fed_by_connection_id = target_connection;
$$;

-- One account's transactions, moves and readings, together or not at all. The same rows again change nothing.
create function private.save_account_rows(target_connection uuid, current_holder uuid, target_account uuid, given jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  own_list text;
  reading record;
  latest private.balance_readings;
begin
  perform private.require_refresh_holder(target_connection, current_holder);
  select map.provider_account_id into own_list from private.source_accounts as account
    join private.source_account_connections as map on map.source_account_id = account.id and map.connection_id = target_connection
    where account.id = target_account and account.fed_by_connection_id = target_connection;
  if not found then
    raise exception 'This connection does not feed that account' using errcode = '55000';
  end if;

  -- Every pot a move names has a row before the move does, so no move is ever left out.
  perform private.match_source_pot(target_connection, target_account, named.pot)
    from (select distinct row.value ->> 'pot_provider_id' as pot from jsonb_array_elements(given -> 'moves') as row(value)) as named;
  update private.source_pot_connections as map set provider_list_id = row.value ->> 'list_id'
    from jsonb_array_elements(given -> 'pot_lists') as row(value)
    where map.connection_id = target_connection and map.provider_pot_id = row.value ->> 'pot_provider_id';

  insert into private.bank_transactions as held (source_account_id, provider_id, list_provider_id, at, pence, currency, settled_at, declined,
      description, merchant_name, provider_kind, by_provider_user_id, source_pot_id)
    select distinct on (row.value ->> 'provider_id') target_account, row.value ->> 'provider_id', row.value ->> 'list_provider_id', (row.value ->> 'at')::timestamptz,
        (row.value ->> 'pence')::bigint, row.value ->> 'currency', (row.value ->> 'settled_at')::timestamptz, (row.value ->> 'declined')::boolean,
        row.value ->> 'description', row.value ->> 'merchant_name', row.value ->> 'provider_kind', row.value ->> 'by_provider_user_id', map.source_pot_id
      from jsonb_array_elements(given -> 'transactions') as row(value)
      left join private.source_pot_connections as map on map.connection_id = target_connection and map.provider_pot_id = row.value ->> 'pot_provider_id'
    on conflict on constraint bank_transactions_pkey do update set
      list_provider_id = excluded.list_provider_id, at = excluded.at, pence = excluded.pence, currency = excluded.currency, settled_at = excluded.settled_at,
      declined = excluded.declined, description = excluded.description, merchant_name = excluded.merchant_name, provider_kind = excluded.provider_kind,
      by_provider_user_id = excluded.by_provider_user_id, source_pot_id = excluded.source_pot_id;

  insert into private.bank_moves as held (source_account_id, provider_id, source_pot_id, pence, at, label, pair_id, from_other_account, by_provider_user_id)
    select distinct on (row.value ->> 'provider_id') target_account, row.value ->> 'provider_id', map.source_pot_id, (row.value ->> 'pence')::bigint, (row.value ->> 'at')::timestamptz,
        row.value ->> 'label', row.value ->> 'pair_id', (row.value ->> 'from_other_account')::boolean, row.value ->> 'by_provider_user_id'
      from jsonb_array_elements(given -> 'moves') as row(value)
      join private.source_pot_connections as map on map.connection_id = target_connection and map.provider_pot_id = row.value ->> 'pot_provider_id'
    on conflict on constraint bank_moves_pkey do update set
      source_pot_id = excluded.source_pot_id, pence = excluded.pence, at = excluded.at, label = excluded.label, pair_id = excluded.pair_id,
      from_other_account = excluded.from_other_account, by_provider_user_id = excluded.by_provider_user_id;
  -- A transfer the bank later declined moved nothing.
  delete from private.bank_moves as held using jsonb_array_elements(given -> 'transactions') as row(value)
    where held.source_account_id = target_account and held.provider_id = row.value ->> 'provider_id' and (row.value ->> 'declined')::boolean;

  update private.bank_moves as held set after_payment_in = (
      select payment.provider_id from private.bank_transactions as payment
        where payment.source_account_id = target_account and payment.list_provider_id = own_list and not payment.declined
          and payment.pence = held.pence and payment.source_pot_id is null and payment.merchant_name is null
          and payment.at between held.at - interval '10 minutes' and held.at
        order by payment.at desc, payment.provider_id limit 1)
    where held.source_account_id = target_account and held.pence > 0 and held.pair_id is null and not held.from_other_account
      and held.provider_id in (select row.value ->> 'provider_id' from jsonb_array_elements(given -> 'moves') as row(value));

  for reading in
    select row.value ->> 'kind' as kind, case when row.value ->> 'kind' = 'account' then target_account else map.source_pot_id end as source_id,
        (row.value ->> 'pence')::bigint as pence, row.value ->> 'currency' as currency, (row.value ->> 'true_at')::timestamptz as true_at
      from jsonb_array_elements(given -> 'readings') as row(value)
      left join private.source_pot_connections as map on map.connection_id = target_connection and map.provider_pot_id = row.value ->> 'provider_id'
  loop
    if reading.source_id is null then
      continue;
    end if;
    select held.* into latest from private.balance_readings as held
      where held.source_kind = reading.kind and held.source_id = reading.source_id order by held.true_at desc limit 1;
    if latest.source_id is not null and latest.pence = reading.pence and latest.currency = reading.currency then
      update private.balance_readings as held set confirmed_at = greatest(held.confirmed_at, reading.true_at)
        where held.source_kind = latest.source_kind and held.source_id = latest.source_id and held.true_at = latest.true_at;
    elsif latest.source_id is null or reading.true_at >= latest.confirmed_at then
      insert into private.balance_readings as held (source_kind, source_id, true_at, pence, currency, confirmed_at)
        values (reading.kind, reading.source_id, reading.true_at, reading.pence, reading.currency, reading.true_at)
        on conflict on constraint balance_readings_pkey do update set pence = excluded.pence, currency = excluded.currency, confirmed_at = excluded.confirmed_at;
    end if;
  end loop;

  if given ? 'missing' then
    update private.source_accounts as account
      set missing_from = (given #>> '{missing,from}')::timestamptz, missing_to = (given #>> '{missing,to}')::timestamptz
      where account.id = target_account;
  end if;
  if given ? 'read_up_to' then
    update private.source_accounts as account set read_up_to = greatest(account.read_up_to, (given ->> 'read_up_to')::timestamptz) where account.id = target_account;
  end if;
end;
$$;

-- For each open pot that can only be moved into and out of: how far its reading is from where it started plus every move.
-- The first time, that is where it started.
create function private.pot_differences(target_connection uuid, target_account uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  update private.source_pots as pot set opening_pence = private.pot_reading(pot.id) - private.pot_moved(pot.id)
    from private.source_accounts as account
    where account.id = target_account and account.fed_by_connection_id = target_connection and pot.source_account_id = account.id
      and pot.opening_pence is null and not pot.closed and not pot.spent_from_directly;
  return (select coalesce(jsonb_agg(jsonb_build_object('source_pot_id', pot.id,
        'difference_pence', private.pot_reading(pot.id) - private.pot_moved(pot.id) - pot.opening_pence, 'recorded_pence', pot.unexplained_pence) order by pot.id), '[]')
      from private.source_pots as pot join private.source_accounts as account on account.id = pot.source_account_id
      where account.id = target_account and account.fed_by_connection_id = target_connection
        and pot.opening_pence is not null and not pot.closed and not pot.spent_from_directly);
end;
$$;

create function private.pot_reading(target_pot uuid)
returns bigint language sql stable set search_path = '' as $$
  select reading.pence from private.balance_readings as reading
    where reading.source_kind = 'pot' and reading.source_id = target_pot order by reading.true_at desc limit 1;
$$;

create function private.pot_moved(target_pot uuid)
returns bigint language sql stable set search_path = '' as $$
  select coalesce(sum(move.pence), 0)::bigint from private.bank_moves as move where move.source_pot_id = target_pot;
$$;

create function private.record_unexplained(target_connection uuid, current_holder uuid, target_pot uuid, difference bigint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_refresh_holder(target_connection, current_holder);
  update private.source_pots as pot set unexplained_pence = difference
    from private.source_accounts as account
    where pot.id = target_pot and account.id = pot.source_account_id and account.fed_by_connection_id = target_connection;
end;
$$;

-- Asking, stopping and leaving --------------------------------------------------------------------------------------

-- Any member may prompt a connection that feeds a joint account. A personal one is its owner's to ask for.
create function private.connections_to_refresh(target_user uuid, target_household uuid, target_membership uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when private.is_active_membership(target_user, target_household, target_membership) then (
    select coalesce(jsonb_agg(connection.id order by connection.created_at, connection.id), '[]')
      from public.account_connections as connection
      where connection.household_id = target_household and private.connection_may_run(connection.id)
        and (connection.membership_id = target_membership or exists (
          select from private.source_accounts as account where account.fed_by_connection_id = connection.id and account.joint
        ))
  ) end;
$$;

create function private.connections_due()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(connection.id order by connection.last_good_update_at nulls first, connection.id), '[]')
    from public.account_connections as connection where private.connection_may_run(connection.id);
$$;

create function private.connection_for_webhook(key text)
returns uuid language sql stable security definer set search_path = '' as $$
  select held.connection_id from private.account_connection_secrets as held where held.webhook_key = key;
$$;

create function private.stop_household_sync(target_user uuid, target_household uuid, target_membership uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_active_membership(target_user, target_household, target_membership) then
    return false;
  end if;
  insert into private.household_sync_stops (household_id, by_membership_id) values (target_household, target_membership)
    on conflict on constraint household_sync_stops_pkey do nothing;
  return true;
end;
$$;

create function private.resume_household_sync(target_user uuid, target_household uuid, target_membership uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_active_membership(target_user, target_household, target_membership) then
    return false;
  end if;
  delete from private.household_sync_stops as stop where stop.household_id = target_household;
  return true;
end;
$$;

create function private.forget_connection_tokens(target_connection uuid)
returns void language plpgsql set search_path = '' as $$
begin
  delete from vault.secrets as stored using private.account_connection_secrets as held
    where held.connection_id = target_connection and stored.id in (held.access_secret_id, held.refresh_secret_id);
  update private.account_connection_secrets as held
    set access_secret_id = null, refresh_secret_id = null, access_expires_at = null, state_hash = null, state_expires_at = null,
      tokens_version = held.tokens_version + 1
    where held.connection_id = target_connection;
end;
$$;

-- Ends the connection and deletes its tokens at once. Returns the access, for the server to end at the provider, even
-- while everything is stopped: left alone, it would go on working there until it lapsed.
create function private.end_connection(target_user uuid, target_membership uuid, target_connection uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  ended jsonb;
begin
  if not private.owns_connection(target_user, target_membership, target_connection) then
    return null;
  end if;
  perform 1 from public.account_connections as connection where connection.id = target_connection for update;
  select jsonb_build_object('provider', connection.provider,
      'access', (select stored.decrypted_secret from vault.decrypted_secrets as stored where stored.id = held.access_secret_id))
    into ended from public.account_connections as connection
    join private.account_connection_secrets as held on held.connection_id = connection.id
    where connection.id = target_connection;
  perform private.forget_connection_tokens(target_connection);
  update public.account_connections as connection set state = 'ended' where connection.id = target_connection;
  return ended;
end;
$$;

-- Deletes what an ended connection fetched, with its links and setups. The record that it existed stays.
create function private.delete_connection_data(target_user uuid, target_membership uuid, target_connection uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not private.owns_connection(target_user, target_membership, target_connection)
    or not exists (select from public.account_connections as connection where connection.id = target_connection and connection.state = 'ended') then
    return false;
  end if;
  delete from private.balance_readings as reading using private.source_accounts as account
    where account.fed_by_connection_id = target_connection and (
      (reading.source_kind = 'account' and reading.source_id = account.id)
      or (reading.source_kind = 'pot' and reading.source_id in (select pot.id from private.source_pots as pot where pot.source_account_id = account.id)));
  delete from private.source_accounts as account where account.fed_by_connection_id = target_connection;
  delete from private.account_setups as setup where setup.connection_id = target_connection;
  delete from private.account_connection_secrets as held where held.connection_id = target_connection;
  delete from private.source_account_connections as map where map.connection_id = target_connection;
  delete from private.source_pot_connections as map where map.connection_id = target_connection;
  return true;
end;
$$;

-- Ends connections whose owner has left the household, and those started 30 days ago with no setup finished.
-- Someone removed from the household is no longer asked for anything: their tokens go at once, and what they fed can be
-- fed by someone else.
create function private.end_removed_member_connections()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  target uuid;
begin
  for target in select connection.id from public.account_connections as connection
    where connection.membership_id = new.id and connection.state <> 'ended' for update
  loop
    perform private.forget_connection_tokens(target);
    update public.account_connections as connection set state = 'ended' where connection.id = target;
  end loop;
  return null;
end;
$$;
create trigger end_removed_member_connections after update of revoked_at on public.household_memberships
  for each row when (old.revoked_at is null and new.revoked_at is not null) execute function private.end_removed_member_connections();

create function private.end_idle_connections()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  target record;
  ended integer := 0;
begin
  for target in
    select connection.id from public.account_connections as connection
      join public.household_memberships as membership on membership.id = connection.membership_id
      where connection.state <> 'ended' and (membership.revoked_at is not null or (
        greatest(connection.created_at, (select max(setup.finished_at) from private.account_setups as setup where setup.connection_id = connection.id)) < clock_timestamp() - interval '30 days'
          and not exists (select from private.account_setups as setup where setup.connection_id = connection.id and setup.state = 'finished')))
      for update of connection
  loop
    perform private.forget_connection_tokens(target.id);
    update public.account_connections as connection set state = 'ended' where connection.id = target.id;
    ended := ended + 1;
  end loop;
  return ended;
end;
$$;

-- What a browser reads ----------------------------------------------------------------------------------------------

-- Both adults get every joint account and pot. A personal one is its owner's alone until it is linked, and then the
-- other adult gets its balance and moves, never its name.
create function public.read_account_rows(household_id uuid, expected_membership_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  rows jsonb;
begin
  if not private.is_active_membership(auth.uid(), $1, $2) then
    raise exception 'Account connection unavailable' using errcode = '42501';
  end if;
  with accounts as (
    select account.*, (account.joint or account.owner_membership_id = $2) as mine, owner.adult_id as owner_adult_id
      from private.source_accounts as account left join public.household_memberships as owner on owner.id = account.owner_membership_id
      where account.household_id = $1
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
      where connection.household_id = $1),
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
      from private.household_sync_stops as stop join public.household_memberships as membership on membership.id = stop.by_membership_id where stop.household_id = $1)
  ) into rows;
  return rows;
end;
$$;

create function private.latest_reading(target_kind text, target_source uuid)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('source_kind', reading.source_kind, 'source_id', reading.source_id, 'pence', reading.pence, 'currency', reading.currency,
      'true_at', reading.true_at, 'confirmed_at', reading.confirmed_at)
    from private.balance_readings as reading where reading.source_kind = target_kind and reading.source_id = target_source
    order by reading.true_at desc limit 1;
$$;

-- People are named by their ID in the budget, never the provider's.
create function private.move_row(move private.bank_moves)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('source_account_id', move.source_account_id, 'provider_id', move.provider_id, 'source_pot_id', move.source_pot_id,
      'pence', move.pence, 'at', move.at, 'label', move.label, 'pair_id', move.pair_id, 'from_other_account', move.from_other_account,
      'sent_by', private.provider_adult(account.household_id, account.provider, move.by_provider_user_id),
      'after_payment_in', move.after_payment_in is not null,
      'payment_in_by', (select private.provider_adult(account.household_id, account.provider, payment.by_provider_user_id)
        from private.bank_transactions as payment where payment.source_account_id = move.source_account_id and payment.provider_id = move.after_payment_in))
    from private.source_accounts as account where account.id = move.source_account_id;
$$;

-- Setting up: only the connection's owner ---------------------------------------------------------------------------

-- Everything a setup is decided from, and the start of the update it came from. That is kept with the setup, and is
-- where its links count from: a move is either before it, and shown here, or after it, and counted by itself.
create function public.read_setup(connection_id uuid, expected_membership_id uuid, since timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  connection public.account_connections;
  setup private.account_setups;
  from_time timestamptz := greatest($3, now() - interval '89 days');
begin
  perform private.require_connection_owner($1, $2);
  select made.* into connection from public.account_connections as made where made.id = $1 for update;
  if connection.state <> 'active' or connection.last_good_update_at is null then
    raise exception 'The connection is not ready to set up' using errcode = '22023';
  end if;
  select made.* into setup from private.account_setups as made where made.connection_id = $1 and made.state = 'started';
  if not found then
    insert into private.account_setups (connection_id, run)
      values ($1, 1 + coalesce((select max(made.run) from private.account_setups as made where made.connection_id = $1), 0)) returning * into setup;
  end if;
  update private.account_setups as made set looked_back_at = connection.last_good_update_at where made.id = setup.id;
  return jsonb_build_object(
    'setup', jsonb_build_object('id', setup.id, 'run', setup.run, 'draft', setup.draft, 'looked_back_at', connection.last_good_update_at),
    'finished', (select jsonb_build_object('id', made.id, 'finished_at', made.finished_at) from private.account_setups as made
      where made.connection_id = $1 and made.state = 'finished' order by made.run desc limit 1),
    'accounts', (select coalesce(jsonb_agg(jsonb_build_object('id', account.id, 'provider', account.provider, 'kind', account.kind, 'currency', account.currency,
        'joint', account.joint, 'closed', account.closed, 'north_account_id', account.north_account_id) order by account.joint, account.id), '[]')
      from private.source_accounts as account where account.fed_by_connection_id = $1),
    'pots', (select coalesce(jsonb_agg(jsonb_build_object('id', pot.id, 'source_account_id', pot.source_account_id, 'name', pot.name, 'closed', pot.closed,
        'spent_from_directly', pot.spent_from_directly, 'north_pot_id', pot.north_pot_id, 'unexplained_pence', pot.unexplained_pence)
        order by pot.source_account_id, pot.name, pot.id), '[]')
      from private.source_pots as pot join private.source_accounts as account on account.id = pot.source_account_id where account.fed_by_connection_id = $1),
    'readings', (select coalesce(jsonb_agg(private.latest_reading(source.kind, source.id) order by source.kind, source.id)
        filter (where private.latest_reading(source.kind, source.id) is not null), '[]')
      from (select 'account' as kind, account.id from private.source_accounts as account where account.fed_by_connection_id = $1
        union all select 'pot', pot.id from private.source_pots as pot join private.source_accounts as account on account.id = pot.source_account_id
          where account.fed_by_connection_id = $1) as source),
    'moves', (select coalesce(jsonb_agg(private.move_row(move) order by move.at, move.provider_id), '[]')
      from private.bank_moves as move join private.source_accounts as account on account.id = move.source_account_id
      where account.fed_by_connection_id = $1 and move.at >= from_time));
end;
$$;

-- The caller's own setup, with the household and the setup locked.
create function private.lock_account_setup(target_setup uuid, target_membership uuid)
returns private.account_setups language plpgsql set search_path = '' as $$
declare
  setup private.account_setups;
begin
  select made.* into setup from private.account_setups as made where made.id = target_setup;
  if not found then
    raise exception 'Account connection unavailable' using errcode = '42501';
  end if;
  perform private.require_connection_owner(setup.connection_id, target_membership);
  perform private.lock_household_memberships((select connection.household_id from public.account_connections as connection where connection.id = setup.connection_id));
  perform private.require_connection_owner(setup.connection_id, target_membership);
  select made.* into setup from private.account_setups as made where made.id = target_setup for update;
  return setup;
end;
$$;

create function private.refuse_setup(reason text)
returns void language plpgsql set search_path = '' as $$
begin
  raise exception '%', reason using errcode = '22023';
end;
$$;

create function public.save_setup_draft(setup_id uuid, expected_membership_id uuid, draft jsonb)
returns void language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  setup private.account_setups := private.lock_account_setup($1, $2);
begin
  if setup.state <> 'started' or jsonb_typeof($3) is distinct from 'object' or length($3::text) > 200000 then
    perform private.refuse_setup('Invalid account setup');
  end if;
  update private.account_setups as made set draft = $3 where made.id = setup.id;
end;
$$;

-- Makes every link, or none. Nothing here writes to the budget.
create function public.finish_setup(
  setup_id uuid, expected_membership_id uuid, expected_looked_back_at timestamptz, links jsonb, accepted_payday_moves jsonb, moved_before jsonb, held_at_start jsonb
)
returns void language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  setup private.account_setups := private.lock_account_setup($1, $2);
  target_household uuid;
  budget jsonb;
  link record;
  changed integer;
begin
  if setup.state = 'finished' then
    return;
  end if;
  if jsonb_typeof($4) is distinct from 'array' or jsonb_typeof($5) is distinct from 'array' or jsonb_typeof($6) is distinct from 'array'
    or jsonb_typeof($7) is distinct from 'array' then
    perform private.refuse_setup('Invalid account setup');
  end if;
  -- Another device may have read a newer update since this one did. What that brought has to be seen before it is left behind.
  if setup.state <> 'started' or setup.looked_back_at is null or setup.looked_back_at is distinct from $3 then
    perform private.refuse_setup('The account setup has moved on');
  end if;
  select connection.household_id into target_household from public.account_connections as connection
    where connection.id = setup.connection_id and connection.state = 'active';
  if not found then
    perform private.refuse_setup('The connection is not ready to set up');
  end if;
  select held.document -> 'budget' into budget from public.household_budgets as held where held.household_id = target_household;

  for link in select row.value ->> 'source_kind' as kind, (row.value ->> 'source_id')::uuid as source_id, row.value ->> 'north_id' as north_id from jsonb_array_elements($4) as row(value) loop
    if link.kind = 'account' then
      -- An account stands for its main balance, so North needs a pot that is one.
      if not exists (select from jsonb_array_elements(budget -> 'accounts') as held(value) where held.value ->> 'id' = link.north_id)
        or not exists (select from jsonb_array_elements(budget -> 'pots') as held(value) where held.value ->> 'accountId' = link.north_id and held.value -> 'main' = 'true'::jsonb)
        or exists (select from private.source_accounts as account where account.household_id = target_household and account.north_account_id = link.north_id) then
        perform private.refuse_setup('Invalid account link');
      end if;
      update private.source_accounts as account set north_account_id = link.north_id, counts_from = setup.looked_back_at, moved_before_pence = 0, linked_by_setup_id = setup.id
        where account.id = link.source_id and account.fed_by_connection_id = setup.connection_id and account.north_account_id is null;
    elsif link.kind = 'pot' then
      if not exists (select from jsonb_array_elements(budget -> 'pots') as held(value) where held.value ->> 'id' = link.north_id and held.value -> 'main' is distinct from 'true'::jsonb)
        or exists (select from private.source_pots as pot join private.source_accounts as account on account.id = pot.source_account_id
          where account.household_id = target_household and pot.north_pot_id = link.north_id) then
        perform private.refuse_setup('Invalid account link');
      end if;
      update private.source_pots as pot set north_pot_id = link.north_id, counts_from = setup.looked_back_at, moved_before_pence = 0, held_at_start_pence = 0, linked_by_setup_id = setup.id
        from private.source_accounts as account
        where pot.id = link.source_id and account.id = pot.source_account_id and account.fed_by_connection_id = setup.connection_id and pot.north_pot_id is null;
    end if;
    get diagnostics changed = row_count;
    if changed <> 1 or link.kind not in ('account', 'pot') or link.kind is null then
      perform private.refuse_setup('Invalid account link');
    end if;
  end loop;

  -- Money and moves are only taken for a source this setup has just linked.
  update private.source_accounts as account set moved_before_pence = (row.value ->> 'pence')::bigint from jsonb_array_elements($6) as row(value)
    where row.value ->> 'source_kind' = 'account' and account.id = (row.value ->> 'source_id')::uuid and account.linked_by_setup_id = setup.id;
  update private.source_pots as pot set moved_before_pence = (row.value ->> 'pence')::bigint from jsonb_array_elements($6) as row(value)
    where row.value ->> 'source_kind' = 'pot' and pot.id = (row.value ->> 'source_id')::uuid and pot.linked_by_setup_id = setup.id;
  update private.source_pots as pot set held_at_start_pence = (row.value ->> 'pence')::bigint from jsonb_array_elements($7) as row(value)
    where pot.id = (row.value ->> 'source_id')::uuid and pot.linked_by_setup_id = setup.id;
  insert into private.accepted_moves (source_account_id, provider_id, setup_id, answer)
    select move.source_account_id, move.provider_id, setup.id, nullif(row.value -> 'answer', 'null'::jsonb) from jsonb_array_elements($5) as row(value)
      join private.bank_moves as move on move.source_account_id = (row.value ->> 'source_account_id')::uuid and move.provider_id = row.value ->> 'provider_id'
      join private.source_pots as pot on pot.id = move.source_pot_id and pot.linked_by_setup_id = setup.id;
  get diagnostics changed = row_count;
  if changed <> jsonb_array_length($5) then
    perform private.refuse_setup('Invalid accepted move');
  end if;
  update private.account_setups as made set state = 'finished', finished_at = clock_timestamp() where made.id = setup.id;
end;
$$;

-- Takes a finished setup back exactly, until the bank has shown something later on one of its sources.
create function public.undo_setup(setup_id uuid, expected_membership_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  setup private.account_setups := private.lock_account_setup($1, $2);
begin
  if setup.state = 'undone' then
    return;
  end if;
  if setup.state <> 'finished' or exists (
    select from private.bank_moves as move
      join private.source_pots as pot on pot.id = move.source_pot_id
      join private.source_accounts as account on account.id = move.source_account_id
      where (pot.linked_by_setup_id = setup.id or account.linked_by_setup_id = setup.id) and move.at > setup.finished_at
  ) then
    perform private.refuse_setup('The account setup can no longer be undone');
  end if;
  update private.source_accounts as account set north_account_id = null, counts_from = null, moved_before_pence = null, linked_by_setup_id = null where account.linked_by_setup_id = setup.id;
  update private.source_pots as pot set north_pot_id = null, counts_from = null, moved_before_pence = null, held_at_start_pence = null, linked_by_setup_id = null where pot.linked_by_setup_id = setup.id;
  delete from private.accepted_moves as accepted where accepted.setup_id = setup.id;
  update private.account_setups as made set state = 'undone' where made.id = setup.id;
end;
$$;

-- A personal source is its owner's to unlink. A joint one is either adult's. Once someone has left the household, a
-- household owner can unlink what was theirs. There is always one: the last can't leave before naming another.
create function public.end_links(household_id uuid, expected_membership_id uuid, links jsonb)
returns void language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  link record;
begin
  if not private.is_active_membership(auth.uid(), $1, $2) then
    raise exception 'Account connection unavailable' using errcode = '42501';
  end if;
  perform private.lock_household_memberships($1);
  if jsonb_typeof($3) is distinct from 'array' then
    perform private.refuse_setup('Invalid account links');
  end if;
  for link in select row.value ->> 'source_kind' as kind, (row.value ->> 'source_id')::uuid as source_id from jsonb_array_elements($3) as row(value) loop
    if not private.is_active_membership(auth.uid(), $1, $2) or not exists (
      select from private.source_accounts as account left join private.source_pots as pot on pot.source_account_id = account.id and pot.id = link.source_id
        where account.household_id = $1 and (account.joint or account.owner_membership_id = $2 or (private.is_household_owner($1) and private.has_left_household(account.owner_membership_id)))
          and ((link.kind = 'account' and account.id = link.source_id) or (link.kind = 'pot' and pot.id is not null))
    ) then
      raise exception 'Account connection unavailable' using errcode = '42501';
    end if;
    if link.kind = 'account' then
      update private.source_accounts as account set north_account_id = null, counts_from = null, moved_before_pence = null, linked_by_setup_id = null where account.id = link.source_id;
    else
      update private.source_pots as pot set north_pot_id = null, counts_from = null, moved_before_pence = null, held_at_start_pence = null, linked_by_setup_id = null where pot.id = link.source_id;
      delete from private.accepted_moves as accepted using private.bank_moves as move
        where move.source_pot_id = link.source_id and accepted.source_account_id = move.source_account_id and accepted.provider_id = move.provider_id;
    end if;
  end loop;
end;
$$;

-- Who may run what --------------------------------------------------------------------------------------------------

do $$
declare
  made regprocedure;
begin
  -- A function nobody has granted or revoked is open to everyone, and signed-in people can use this schema.
  for made in select pg_proc.oid::regprocedure from pg_catalog.pg_proc
    where pg_proc.pronamespace = 'private'::regnamespace and pg_proc.proacl is null
  loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', made);
  end loop;
end;
$$;

grant usage on schema private to service_role;
grant execute on function private.owns_connection(uuid, uuid, uuid), private.connection_may_run(uuid),
  private.begin_connection(uuid, uuid, uuid, text, text, timestamptz), private.begin_approval_again(uuid, uuid, uuid, text, timestamptz),
  private.claim_connection_state(text), private.save_connection_tokens(uuid, text, text, text, timestamptz),
  private.renew_connection_tokens(uuid, integer, text, text, timestamptz), private.read_connection(uuid), private.set_connection_state(uuid, text, date, text),
  private.take_refresh_lock(uuid, uuid, integer), private.renew_refresh_lock(uuid, uuid, integer), private.release_refresh_lock(uuid, uuid),
  private.start_account_update(uuid, uuid), private.save_update_place(uuid, jsonb), private.finish_account_update(uuid, text, timestamptz, boolean),
  private.save_source_accounts(uuid, uuid, jsonb), private.fed_accounts(uuid), private.save_account_rows(uuid, uuid, uuid, jsonb),
  private.pot_differences(uuid, uuid), private.record_unexplained(uuid, uuid, uuid, bigint),
  private.connections_to_refresh(uuid, uuid, uuid), private.connections_due(), private.connection_for_webhook(text),
  private.stop_household_sync(uuid, uuid, uuid), private.resume_household_sync(uuid, uuid, uuid),
  private.end_connection(uuid, uuid, uuid), private.delete_connection_data(uuid, uuid, uuid), private.end_idle_connections()
  to service_role;

revoke all on function public.read_account_rows(uuid, uuid), public.read_setup(uuid, uuid, timestamptz), public.save_setup_draft(uuid, uuid, jsonb),
  public.finish_setup(uuid, uuid, timestamptz, jsonb, jsonb, jsonb, jsonb), public.undo_setup(uuid, uuid), public.end_links(uuid, uuid, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.read_account_rows(uuid, uuid), public.read_setup(uuid, uuid, timestamptz), public.save_setup_draft(uuid, uuid, jsonb),
  public.finish_setup(uuid, uuid, timestamptz, jsonb, jsonb, jsonb, jsonb), public.undo_setup(uuid, uuid), public.end_links(uuid, uuid, jsonb)
  to authenticated;
