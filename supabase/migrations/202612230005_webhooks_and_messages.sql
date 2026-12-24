-- North's own webhooks at a bank, and how often the messages they bring may start a refresh.

-- Looked at by the next good refresh: after signing in, at each daily run, and again after one that failed.
alter table private.account_connection_secrets add column webhooks_due boolean not null default true;

create function private.read_connection_webhooks(target_connection uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('key', held.webhook_key, 'due', held.webhooks_due)
    from private.account_connection_secrets as held where held.connection_id = target_connection;
$$;

create function private.set_webhooks_due(target_connection uuid, new_due boolean)
returns void language sql security definer set search_path = '' as $$
  update private.account_connection_secrets as held set webhooks_due = new_due where held.connection_id = target_connection;
$$;

-- One message at a time waits for each connection. The refresh it starts answers every message that came meanwhile.
create table private.message_waits (
  connection_id uuid primary key references public.account_connections (id) on delete cascade,
  holder uuid,
  -- Past the time it should start, so another can take over from a function that died.
  held_until timestamptz,
  -- When messages started a refresh in the last hour.
  started timestamptz[] not null default '{}'
);
alter table private.message_waits enable row level security;
revoke all on private.message_waits from public, anon, authenticated, service_role;

-- How many milliseconds the caller is to wait before it starts a refresh. Null when it has nothing to do: another is
-- waiting, whose refresh starts after this message, or the connection may not run.
create function private.wait_for_messages(target_connection uuid, new_holder uuid, at_least_ms integer)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  waits private.message_waits;
  this_moment timestamptz;
  starts_at timestamptz;
begin
  -- Most of a burst ends here, with no lock and nothing written.
  if exists (select from private.message_waits as held where held.connection_id = target_connection and held.held_until > clock_timestamp())
    or not private.connection_may_run(target_connection) then
    return null;
  end if;
  insert into private.message_waits (connection_id) values (target_connection) on conflict on constraint message_waits_pkey do nothing;
  select held.* into waits from private.message_waits as held where held.connection_id = target_connection for update;
  this_moment := clock_timestamp();
  if waits.held_until > this_moment then
    return null;
  end if;
  waits.started := array(select one from unnest(waits.started) as one where one > this_moment - interval '1 hour' order by one);
  -- 5 seconds apart, and after 30 in an hour a minute apart. Whoever knows the address can cause no more than that.
  starts_at := greatest(this_moment + at_least_ms * interval '1 millisecond', waits.started[cardinality(waits.started)]
    + case when cardinality(waits.started) < 30 then interval '5 seconds' else interval '1 minute' end);
  update private.message_waits as held set holder = new_holder, held_until = starts_at + interval '30 seconds', started = waits.started
    where held.connection_id = target_connection;
  return ceil(extract(epoch from starts_at - this_moment) * 1000);
end;
$$;

-- Just before the refresh starts, so a message that comes later gets a wait of its own. False when another took over.
create function private.end_message_wait(target_connection uuid, current_holder uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update private.message_waits as held set holder = null, held_until = null, started = held.started || clock_timestamp()
    where held.connection_id = target_connection and held.holder = current_holder;
  return found;
end;
$$;

-- What the daily run is about to end, named first so that the bank can be told while the access still works.
create function private.idle_connections()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(connection.id order by connection.id), '[]')
    from public.account_connections as connection
    join public.household_memberships as membership on membership.id = connection.membership_id
    where connection.state <> 'ended' and (membership.revoked_at is not null or (
      greatest(connection.created_at, (select max(setup.finished_at) from private.account_setups as setup where setup.connection_id = connection.id)) < clock_timestamp() - interval '30 days'
        and not exists (select from private.account_setups as setup where setup.connection_id = connection.id and setup.state = 'finished')));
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
  return ended;
end;
$$;

revoke all on function private.read_connection_webhooks(uuid), private.set_webhooks_due(uuid, boolean), private.wait_for_messages(uuid, uuid, integer),
  private.end_message_wait(uuid, uuid), private.idle_connections() from public, anon, authenticated, service_role;
grant execute on function private.read_connection_webhooks(uuid), private.set_webhooks_due(uuid, boolean), private.wait_for_messages(uuid, uuid, integer),
  private.end_message_wait(uuid, uuid), private.idle_connections() to service_role;
