-- Coming back from a bank has no sign-in, so on its own it proves nothing about who came back. The bank's code is held
-- here for a few minutes, and only the person who started the sign-in, signed in to North in the browser that came back,
-- can have it used.

-- `ticket_hash` is of a random value that only that browser was given.
alter table private.account_connection_secrets
  add column code_secret_id uuid, add column ticket_hash text unique, add column ticket_expires_at timestamptz;

create function private.forget_connection_code(target_connection uuid)
returns void language plpgsql set search_path = '' as $$
begin
  delete from vault.secrets as stored using private.account_connection_secrets as held
    where held.connection_id = target_connection and stored.id = held.code_secret_id;
  update private.account_connection_secrets as held set code_secret_id = null, ticket_hash = null, ticket_expires_at = null
    where held.connection_id = target_connection and held.ticket_hash is not null;
end;
$$;

-- The browser is back. The sign-in is used up whatever comes next. False when nothing is held.
create function private.hold_connection_code(claimed_hash text, new_code text, new_ticket_hash text, new_expires_at timestamptz)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  found_id uuid := (private.claim_connection_state(claimed_hash) ->> 'connection_id')::uuid;
begin
  if found_id is null or coalesce(new_code, '') = '' then
    return false;
  end if;
  perform private.forget_connection_code(found_id);
  update private.account_connection_secrets as held
    set code_secret_id = vault.create_secret(new_code), ticket_hash = new_ticket_hash, ticket_expires_at = new_expires_at
    where held.connection_id = found_id;
  return true;
end;
$$;

-- Asked once, by anyone: the code is thrown away here, and handed over only to the active member whose connection it is.
-- Used, unknown and expired ones, and another person's, all look the same.
create function private.claim_connection_code(target_user uuid, target_membership uuid, claimed_hash text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  found_id uuid;
  expires timestamptz;
  code text;
begin
  select held.connection_id, held.ticket_expires_at into found_id, expires
    from private.account_connection_secrets as held where held.ticket_hash = claimed_hash for update;
  if not found then
    return null;
  end if;
  select stored.decrypted_secret into code from vault.decrypted_secrets as stored
    join private.account_connection_secrets as held on held.code_secret_id = stored.id where held.connection_id = found_id;
  perform private.forget_connection_code(found_id);
  if code is null or expires <= clock_timestamp() or not private.owns_connection(target_user, target_membership, found_id)
    or not private.connection_may_run(found_id) then
    return null;
  end if;
  return jsonb_build_object('connection_id', found_id, 'code', code,
    'provider', (select connection.provider from public.account_connections as connection where connection.id = found_id));
end;
$$;

-- The rest are as they were, and also throw away a code that is being held.

create or replace function private.begin_connection(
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
  perform private.forget_connection_code(found_id);
  update private.account_connection_secrets as held set state_hash = new_state_hash, state_expires_at = new_state_expires_at
    where held.connection_id = found_id;
  return jsonb_build_object('connection_id', found_id);
end;
$$;

create or replace function private.begin_approval_again(target_user uuid, target_membership uuid, target_connection uuid, new_state_hash text, new_state_expires_at timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not private.owns_connection(target_user, target_membership, target_connection) then
    return '{"refused":"unavailable"}';
  end if;
  if not private.connection_may_run(target_connection) then
    return '{"refused":"stopped"}';
  end if;
  perform private.forget_connection_code(target_connection);
  update private.account_connection_secrets as held set state_hash = new_state_hash, state_expires_at = new_state_expires_at
    where held.connection_id = target_connection;
  return jsonb_build_object('connection_id', target_connection,
    'provider', (select connection.provider from public.account_connections as connection where connection.id = target_connection));
end;
$$;

create or replace function private.forget_connection_tokens(target_connection uuid)
returns void language plpgsql set search_path = '' as $$
begin
  perform private.forget_connection_code(target_connection);
  delete from vault.secrets as stored using private.account_connection_secrets as held
    where held.connection_id = target_connection and stored.id in (held.access_secret_id, held.refresh_secret_id);
  update private.account_connection_secrets as held
    set access_secret_id = null, refresh_secret_id = null, access_expires_at = null, state_hash = null, state_expires_at = null,
      tokens_version = held.tokens_version + 1
    where held.connection_id = target_connection;
end;
$$;

create or replace function private.end_idle_connections()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  target record;
  ended integer := 0;
begin
  for target in
    select connection.id from public.account_connections as connection
      where private.idle_connections() ? connection.id::text for update
  loop
    perform private.forget_connection_tokens(target.id);
    update public.account_connections as connection set state = 'ended' where connection.id = target.id;
    ended := ended + 1;
  end loop;
  -- One nobody came back for in time.
  perform private.forget_connection_code(held.connection_id) from private.account_connection_secrets as held where held.ticket_expires_at <= clock_timestamp();
  return ended;
end;
$$;

revoke all on function private.claim_connection_state(text), private.forget_connection_code(uuid), private.hold_connection_code(text, text, text, timestamptz),
  private.claim_connection_code(uuid, uuid, text) from public, anon, authenticated, service_role;
grant execute on function private.hold_connection_code(text, text, text, timestamptz), private.claim_connection_code(uuid, uuid, text) to service_role;
