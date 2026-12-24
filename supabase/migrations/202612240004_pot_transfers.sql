-- Moves North makes at a bank between an account's main balance and its pots, when someone asks for them.
-- Each half of a move has one key, saved before the bank is asked and used again on every retry. A half has happened only
-- once the bank's own record shows that key. Browsers see moves through public.read_account_rows. The server's functions act
-- as service_role, which can run the functions granted at the end and can read none of the tables.

-- The limits, in one place.
create function private.transfer_limits(out per_move_pence bigint, out per_day_pence bigint)
language sql immutable as $$ select 1000000::bigint, 5000000::bigint $$;

-- The adults who have turned it on. No row is off, so a new membership starts off.
create table private.transfer_permissions (
  membership_id uuid primary key references public.household_memberships (id) on delete cascade,
  turned_on_at timestamptz not null default clock_timestamp()
);

create table private.pot_transfers (
  id uuid primary key,
  household_id uuid not null references public.household_spaces (id),
  membership_id uuid not null references public.household_memberships (id),
  -- The bank knows a key by who sent it, so a retry goes through the same connection.
  connection_id uuid not null references public.account_connections (id),
  process text not null check (process in ('amex', 'payday')),
  place integer not null,
  -- Kept when what the bank said is deleted, so a day's limit still counts it.
  -- The account whose main balance the money leaves, reaches or passes through.
  source_account_id uuid references private.source_accounts (id) on delete set null,
  from_kind text not null check (from_kind in ('account', 'pot')),
  -- Checked last: deleting an account empties these and its pots in an order Postgres picks.
  from_pot_id uuid references private.source_pots (id) on delete set null deferrable initially deferred,
  to_kind text not null check (to_kind in ('account', 'pot')),
  to_pot_id uuid references private.source_pots (id) on delete set null deferrable initially deferred,
  pence bigint not null check (pence > 0),
  started_at timestamptz not null default clock_timestamp(),
  -- The time its amount counts towards the day's limit from. A retry of one that moved nothing is counted afresh.
  counted_at timestamptz not null default clock_timestamp(),
  -- Nothing may be sent after this. A request that dies leaves it to pass.
  working_until timestamptz not null,
  -- When it was last pressed for.
  pressed_at timestamptz not null default clock_timestamp(),
  reason text,
  ended text check (ended in ('not-moved', 'left')),
  check (from_kind = 'pot' or to_kind = 'pot')
);
create index pot_transfers_household on private.pot_transfers (household_id, started_at);

create table private.transfer_halves (
  transfer_id uuid not null references private.pot_transfers (id) on delete cascade,
  half integer not null check (half in (1, 2)),
  key text not null unique check (key !~ ':'),
  direction text not null check (direction in ('withdraw', 'deposit')),
  -- How many times it has been sent. An answer that comes late says which it is for.
  tries integer not null default 0,
  source_pot_id uuid references private.source_pots (id) on delete set null,
  attempted_at timestamptz,
  answered_at timestamptz,
  answer text check (answer in ('accepted', 'refused', 'no-answer')),
  -- The last earlier try that the bank didn't plainly refuse. A retry keeps it: that one may yet show.
  unclear_at timestamptz,
  -- When the bank's record showed it, and as what.
  seen_at timestamptz,
  bank_move_id text,
  primary key (transfer_id, half)
);

-- The bank's moves on the account's pots that were known when a transfer was pressed for. Any other, made by anyone but North, means the
-- list it came from is out of date.
create table private.transfer_known_moves (
  transfer_id uuid not null references private.pot_transfers (id) on delete cascade,
  source_account_id uuid not null,
  provider_id text not null,
  -- Known at the first press, not only at a later retry.
  at_first boolean not null,
  primary key (transfer_id, source_account_id, provider_id),
  foreign key (source_account_id, provider_id) references private.bank_moves (source_account_id, provider_id) on delete cascade
);

-- North's key, kept on the bank's own row, so what North made is known for as long as that row is, whatever becomes of the
-- connection it was made through.
alter table private.bank_moves add column north_key text;
create index bank_moves_north_key on private.bank_moves (north_key) where north_key is not null;

alter table private.transfer_known_moves enable row level security;
alter table private.transfer_permissions enable row level security;
alter table private.pot_transfers enable row level security;
alter table private.transfer_halves enable row level security;
revoke all on private.transfer_permissions, private.pot_transfers, private.transfer_halves, private.transfer_known_moves from public, anon, authenticated, service_role;

-- What state a move is in ---------------------------------------------------------------------------------------------

-- How long the bank's record is given to show a half, from its last answer. A call with no answer could have been out for half
-- a minute. A yes is believed for longer than anything else.
create function private.half_settles_at(half private.transfer_halves)
returns timestamptz language sql immutable set search_path = '' as $$
  select coalesce(half.answered_at, half.attempted_at + interval '30 seconds') + case when half.answer = 'accepted' then interval '2 minutes' else interval '5 seconds' end;
$$;

-- Whether a record read as far as `read_to` settles it. Past half_settles_at is enough to try again with the same key.
-- Before a new key may be used, every try that could have happened has had ten minutes to show, however later ones were answered.
-- A new key is the one way to move the same money twice, and waiting for it costs little.
create function private.half_is_settled(half private.transfer_halves, for_new_key boolean, read_to timestamptz)
returns boolean language sql immutable set search_path = '' as $$
  select half.seen_at is null and half.attempted_at is not null and coalesce(
    read_to > private.half_settles_at(half) and (not for_new_key or (
      (half.unclear_at is null or read_to > half.unclear_at + interval '10 minutes')
      and (half.answer = 'refused' or read_to > coalesce(half.answered_at, half.attempted_at + interval '30 seconds') + interval '10 minutes'))), false);
$$;

create function private.half_is_clear(half private.transfer_halves, for_new_key boolean)
returns boolean language sql stable set search_path = '' as $$
  select private.half_is_settled(half, for_new_key, (select account.read_up_to from private.pot_transfers as transfer
    join private.source_accounts as account on account.id = transfer.source_account_id where transfer.id = half.transfer_id));
$$;

create function private.transfer_state(transfer private.pot_transfers)
returns text language plpgsql stable set search_path = '' as $$
declare
  first private.transfer_halves;
  second private.transfer_halves;
  pending private.transfer_halves;
begin
  select held.* into first from private.transfer_halves as held where held.transfer_id = transfer.id and held.half = 1;
  select held.* into second from private.transfer_halves as held where held.transfer_id = transfer.id and held.half = 2;
  if first.seen_at is not null and (second.transfer_id is null or second.seen_at is not null) then
    return 'done';
  elsif transfer.ended is not null then
    return transfer.ended;
  elsif transfer.working_until > clock_timestamp() then
    return 'moving';
  elsif first.attempted_at is null then
    return 'not-moved';
  elsif first.seen_at is not null and second.attempted_at is null then
    return 'half-made';
  end if;
  pending := case when first.seen_at is null then first else second end;
  if private.half_is_clear(pending, false) then
    -- A second half is only ever sent after a first the bank said yes to, so one that arrived finishes the move even if the
    -- first was listed without North's key.
    return case when pending.half = 2 then 'half-made' when second.attempted_at is null then 'failed' when second.seen_at is not null then 'done' else 'unsure' end;
  end if;
  return case when pending.answer = 'accepted' then 'confirming' else 'unsure' end;
end;
$$;

create function private.is_unfinished(transfer private.pot_transfers)
returns boolean language sql stable set search_path = '' as $$
  select private.transfer_state(transfer) not in ('done', 'not-moved', 'left');
$$;

-- What an adult has moved, or may have, since midnight where they live. One that is known to have moved nothing doesn't count.
create function private.moved_today(target_membership uuid)
returns bigint language sql stable set search_path = '' as $$
  select coalesce(sum(transfer.pence), 0)::bigint from private.pot_transfers as transfer
    join public.household_spaces as household on household.id = transfer.household_id
    where transfer.membership_id = target_membership
      and transfer.counted_at >= date_trunc('day', now() at time zone household.timezone) at time zone household.timezone
      and private.transfer_state(transfer) <> 'not-moved'
      and (transfer.ended is distinct from 'left' or exists (
        select from private.transfer_halves as half where half.transfer_id = transfer.id and half.seen_at is not null));
$$;

-- What both adults see --------------------------------------------------------------------------------------------------

-- Stands for every move the bank has shown on linked pots, but for North's own. It isn't a time, because a bank can list a move late.
create function private.bank_record(target_household uuid)
returns text language sql stable set search_path = '' as $$
  select md5(coalesce(string_agg(concat_ws(' ', move.source_account_id, move.provider_id, move.source_pot_id, move.pence), ',' order by move.source_account_id, move.provider_id), ''))
    from private.source_pots as pot join private.source_accounts as account on account.id = pot.source_account_id
    join private.bank_moves as move on move.source_pot_id = pot.id
    where account.household_id = target_household and pot.north_pot_id is not null and move.north_key is null;
$$;

-- Stands for every move North has made or tried, and how far each has got.
create function private.north_record(target_household uuid, but_for uuid[])
returns text language sql stable set search_path = '' as $$
  select md5(coalesce(string_agg(concat_ws(' ', transfer.id, coalesce(transfer.ended, '-'), extract(epoch from transfer.working_until),
      (select string_agg(half.half || (half.seen_at is not null)::text, ' ' order by half.half) from private.transfer_halves as half where half.transfer_id = transfer.id)), ',' order by transfer.id), ''))
    from private.pot_transfers as transfer where transfer.household_id = target_household and transfer.id <> all (but_for);
$$;

-- A press sends back the record its list was drawn from. `but_for`: the moves this press has just added.
create function private.drawn_from_now(target_household uuid, given_record text, given_revision bigint, but_for uuid[])
returns boolean language sql stable set search_path = '' as $$
  select coalesce(given_record = private.bank_record(target_household) || private.north_record(target_household, but_for), false)
    and exists (select from public.household_budgets as budget where budget.household_id = target_household and budget.revision = given_revision);
$$;

-- Whether a person has since made a move like what is left of this one, or put back what it had done: the same amount, on the
-- same pot. What is left may no longer be wanted, so North doesn't try it again. A half that was tried and hasn't shown may still
-- have happened, so the money going either way counts.
create function private.made_by_hand(transfer private.pot_transfers)
returns boolean language sql stable set search_path = '' as $$
  select exists (select from private.transfer_halves as half
    join private.bank_moves as move on move.source_pot_id = half.source_pot_id and (move.pence = case when (half.direction = 'deposit') = (half.seen_at is null) then transfer.pence else -transfer.pence end
      or half.attempted_at is not null and half.seen_at is null and abs(move.pence) = transfer.pence)
    where half.transfer_id = transfer.id and move.north_key is null and move.at > transfer.started_at - interval '1 day'
      and not exists (select from private.transfer_known_moves as known where known.transfer_id = transfer.id and known.at_first
        and known.source_account_id = move.source_account_id and known.provider_id = move.provider_id));
$$;

-- Longer ago than is looked at before a call, so everything older than the press is known.
create function private.note_known_moves(target_transfer uuid, first_press boolean)
returns void language sql set search_path = '' as $$
  insert into private.transfer_known_moves (transfer_id, source_account_id, provider_id, at_first)
    select target_transfer, move.source_account_id, move.provider_id, first_press
      from private.pot_transfers as transfer join private.bank_moves as move on move.source_account_id = transfer.source_account_id
      where transfer.id = target_transfer and move.at > clock_timestamp() - interval '3 days'
    on conflict do nothing;
$$;

create function private.transfer_rows(target_household uuid, target_membership uuid)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'on_adult_ids', (select coalesce(jsonb_agg(membership.adult_id order by membership.adult_id), '[]')
      from private.transfer_permissions as permission join public.household_memberships as membership on membership.id = permission.membership_id
      where membership.household_id = target_household and membership.revoked_at is null),
    'per_move_pence', limits.per_move_pence, 'per_day_pence', limits.per_day_pence, 'used_today_pence', private.moved_today(target_membership),
    'seen', (select count(*) from private.pot_transfers as transfer where transfer.household_id = target_household),
    'record', private.bank_record(target_household) || private.north_record(target_household, '{}'),
    'list', (select coalesce(jsonb_agg(jsonb_build_object('id', transfer.id, 'process', transfer.process, 'adult_id', membership.adult_id,
        'from', jsonb_build_object('kind', transfer.from_kind, 'source_id', coalesce(transfer.from_pot_id, transfer.source_account_id)),
        'to', jsonb_build_object('kind', transfer.to_kind, 'source_id', coalesce(transfer.to_pot_id, transfer.source_account_id)),
        'pence', transfer.pence, 'started_at', transfer.started_at, 'state', shown.state,
        -- Why would tell the other adult about a main balance that is private.
        'reason', case when shown.state in ('not-moved', 'failed', 'half-made', 'unsure') and (account.joint or account.owner_membership_id = target_membership) then transfer.reason end,
        'can_retry', shown.state in ('failed', 'half-made') and transfer.membership_id = target_membership and connection.state <> 'ended' and not private.made_by_hand(transfer),
        -- Leaving it reads the bank first, so only the time matters here.
        'can_leave', shown.state in ('failed', 'half-made', 'unsure') and (account.owner_membership_id = target_membership or account.joint) and not exists (
          select from private.transfer_halves as sent where sent.transfer_id = transfer.id and sent.attempted_at is not null and sent.seen_at is null
            and not private.half_is_settled(sent, true, clock_timestamp())),
        'bank_moves', (select coalesce(jsonb_agg(jsonb_build_object('source_account_id', account.id, 'provider_id', half.bank_move_id) order by half.half), '[]')
          from private.transfer_halves as half where half.transfer_id = transfer.id and half.seen_at is not null))
        order by transfer.started_at, transfer.place, transfer.id), '[]')
      from private.pot_transfers as transfer
      join public.household_memberships as membership on membership.id = transfer.membership_id
      join public.account_connections as connection on connection.id = transfer.connection_id
      join private.source_accounts as account on account.id = transfer.source_account_id
      left join private.source_pots as from_pot on from_pot.id = transfer.from_pot_id
      left join private.source_pots as to_pot on to_pot.id = transfer.to_pot_id
      cross join lateral private.transfer_state(transfer) as shown(state)
      where transfer.household_id = target_household
        and (transfer.from_kind = 'account' or from_pot.id is not null) and (transfer.to_kind = 'account' or to_pot.id is not null)
        -- As with the bank's own moves: someone's own account is theirs alone, but for its linked pots.
        and (account.joint or account.owner_membership_id = target_membership
          or ((from_pot.id is null or from_pot.north_pot_id is not null) and (to_pot.id is null or to_pot.north_pot_id is not null)))
        and (transfer.started_at > now() - interval '35 days' or shown.state not in ('done', 'not-moved', 'left'))))
    from private.transfer_limits() as limits;
$$;

-- As before, with North's own moves beside the bank's, read at the same moment. What open screens are told of includes them.
-- `by_north`: one with a main balance at an end, which is one row at the bank with nothing to pair it with.
-- `north_half`: money North took from one pot for another, which the bank doesn't show arriving. Two that are joined need neither.
create function private.north_marks(target_household uuid)
returns table (source_account_id uuid, provider_id text, mark jsonb) language sql stable set search_path = '' as $$
  select move.source_account_id, move.provider_id, case when 'account' in (transfer.from_kind, transfer.to_kind) then '{"by_north":true}'::jsonb else '{"north_half":true}' end
    from private.pot_transfers as transfer join private.transfer_halves as half on half.transfer_id = transfer.id join private.bank_moves as move on move.north_key = half.key
    where transfer.household_id = target_household and ('account' in (transfer.from_kind, transfer.to_kind)
      or half.half = 1 and not exists (select from private.transfer_halves as other join private.bank_moves as arrived on arrived.north_key = other.key
        where other.transfer_id = transfer.id and other.half = 2 and arrived.source_account_id = move.source_account_id));
$$;

alter function private.account_rows(uuid, uuid) rename to bank_rows;
create function private.account_rows(target_household uuid, target_membership uuid)
returns jsonb language sql stable set search_path = '' as $$
  select rows.given || jsonb_build_object('transfers', private.transfer_rows(target_household, target_membership),
      'moves', case when exists (select from private.north_marks(target_household)) then (
        select coalesce(jsonb_agg(row.value || coalesce(marks.mark, '{}') order by row.place), '[]')
          from jsonb_array_elements(rows.given -> 'moves') with ordinality as row(value, place)
          left join private.north_marks(target_household) as marks on marks.source_account_id = (row.value ->> 'source_account_id')::uuid and marks.provider_id = row.value ->> 'provider_id')
        else rows.given -> 'moves' end)
    from (select private.bank_rows(target_household, target_membership) as given offset 0) as rows;
$$;

create function private.tell_household(target_household uuid)
returns void language plpgsql set search_path = '' as $$
begin
  -- Something has changed for certain, so nothing is worked out first, as a refresh has to.
  perform realtime.send('{}'::jsonb, 'changed', 'bank:' || membership.id, true) from public.household_memberships as membership
    where membership.household_id = target_household and membership.revoked_at is null and membership.adult_id is not null;
exception when others then
  raise warning 'Open screens were not told: %', sqlstate;
end;
$$;

-- Turning it on and off -------------------------------------------------------------------------------------------------

-- The server has checked that they have just signed in.
-- Holds the household and the connection, so it never lands on top of a stop or a disconnect made at the same moment.
create function private.turn_on_transfers(target_user uuid, target_household uuid, target_membership uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_active_membership(target_user, target_household, target_membership) then
    return '{"refused":"unavailable"}';
  end if;
  perform private.lock_household_memberships(target_household);
  if not private.is_active_membership(target_user, target_household, target_membership) then
    return '{"refused":"unavailable"}';
  elsif exists (select from private.household_sync_stops as stop where stop.household_id = target_household) then
    return '{"refused":"stopped"}';
  end if;
  perform 1 from public.account_connections as connection where connection.membership_id = target_membership and connection.state <> 'ended' for share;
  if not found then
    return '{"refused":"not-connected"}';
  end if;
  insert into private.transfer_permissions (membership_id) values (target_membership) on conflict on constraint transfer_permissions_pkey do nothing;
  perform private.tell_household(target_household);
  return '{"on":true}';
end;
$$;

-- Stop everything turns it off for both, and disconnecting for that adult, so neither comes back on without a new sign-in.
create function private.turn_off_stopped_transfers()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from private.transfer_permissions as permission using public.household_memberships as membership
    where membership.id = permission.membership_id and membership.household_id = new.household_id;
  return null;
end;
$$;
create trigger turn_off_stopped_transfers after insert on private.household_sync_stops
  for each row execute function private.turn_off_stopped_transfers();

create function private.turn_off_disconnected_transfers()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from private.transfer_permissions as permission where permission.membership_id = new.membership_id;
  return null;
end;
$$;
create trigger turn_off_disconnected_transfers after update of state on public.account_connections
  for each row when (old.state <> 'ended' and new.state = 'ended') execute function private.turn_off_disconnected_transfers();

-- For one adult, or for both. Waits for no lock but that of a half being claimed, and the next one finds it off.
create function private.turn_off_transfers(target_user uuid, target_household uuid, target_membership uuid, for_everyone boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_active_membership(target_user, target_household, target_membership) then
    return false;
  end if;
  delete from private.transfer_permissions as permission using public.household_memberships as membership
    where membership.id = permission.membership_id and membership.household_id = target_household and (for_everyone or membership.id = target_membership);
  perform private.tell_household(target_household);
  return true;
end;
$$;

-- Starting ----------------------------------------------------------------------------------------------------------------

-- Whether both ends are still what a move may be between: linked open pots of one open account, and its main balance.
create function private.ends_are_linked(transfer private.pot_transfers)
returns boolean language sql stable set search_path = '' as $$
  select exists (select from private.source_accounts as account
      where account.id = transfer.source_account_id and not account.closed and account.kind = 'current' and account.currency = 'GBP')
    and not exists (
      select from (values (transfer.from_kind, transfer.from_pot_id), (transfer.to_kind, transfer.to_pot_id)) as given(kind, pot_id)
        where given.kind = 'pot' and not exists (
          select from private.source_pots as pot
            where pot.id = given.pot_id and pot.source_account_id = transfer.source_account_id and not pot.closed and pot.north_pot_id is not null));
$$;

-- What the server needs to do the halves that are left, in the order they were listed.
create function private.transfer_work(targets uuid[])
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', transfer.id, 'connection_id', transfer.connection_id, 'feeder_id', account.fed_by_connection_id, 'pence', transfer.pence,
      'account_provider_id', (select map.provider_account_id from private.source_account_connections as map
        where map.connection_id = transfer.connection_id and map.source_account_id = account.id),
      'halves', (select jsonb_agg(jsonb_build_object('half', half.half, 'direction', half.direction, 'pot_provider_id', (
            -- A joint account the other adult's connection feeds has its pots listed only there.
            select map.provider_pot_id from private.source_pot_connections as map where map.source_pot_id = half.source_pot_id
              order by (map.connection_id = transfer.connection_id) desc, (map.connection_id = account.fed_by_connection_id) desc limit 1)) order by half.half)
        from private.transfer_halves as half where half.transfer_id = transfer.id and half.seen_at is null)) order by transfer.place, transfer.id), '[]')
    from private.pot_transfers as transfer join private.source_accounts as account on account.id = transfer.source_account_id
    where transfer.id = any (targets);
$$;

-- Nothing is sent on a reading as old as this. It has to be well inside the day looked at before each call, so that nothing falls between.
create function private.is_out_of_date(account private.source_accounts)
returns boolean language sql stable set search_path = '' as $$
  select account.read_up_to is null or account.read_up_to < clock_timestamp() - interval '1 hour';
$$;

-- Saves every move someone pressed for, or none. The same press again starts nothing more.
create function private.begin_transfers(target_user uuid, target_household uuid, target_membership uuid, new_process text, seen_count bigint, given_record text, given_revision bigint, moves jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  ids uuid[] := array(select (row.value ->> 'id')::uuid from jsonb_array_elements(moves) as row(value));
  limits record;
  given record;
  known integer;
  account private.source_accounts;
  made private.pot_transfers;
  feeder text;
  total bigint := 0;
begin
  if not private.is_active_membership(target_user, target_household, target_membership) then
    return '{"refused":"unavailable"}';
  end if;
  perform private.lock_household_memberships(target_household);
  if not private.is_active_membership(target_user, target_household, target_membership) then
    return '{"refused":"unavailable"}';
  end if;
  if cardinality(ids) = 0 or cardinality(ids) <> (select count(distinct id) from unnest(ids) as id) then
    return '{"refused":"invalid"}';
  end if;

  select count(*) into known from private.pot_transfers as transfer where transfer.id = any (ids);
  if known > 0 then
    if known = cardinality(ids) and not exists (
      select from jsonb_array_elements(moves) as row(value) join private.pot_transfers as transfer on transfer.id = (row.value ->> 'id')::uuid
        where transfer.membership_id <> target_membership or transfer.process <> new_process or transfer.pence <> (row.value ->> 'pence')::bigint
          or transfer.from_kind <> row.value #>> '{from,kind}' or coalesce(transfer.from_pot_id, transfer.source_account_id) is distinct from (row.value #>> '{from,source_id}')::uuid
          or transfer.to_kind <> row.value #>> '{to,kind}' or coalesce(transfer.to_pot_id, transfer.source_account_id) is distinct from (row.value #>> '{to,source_id}')::uuid) then
      return '{"again":true}';
    end if;
    return '{"refused":"invalid"}';
  end if;

  if exists (select from private.household_sync_stops as stop where stop.household_id = target_household) then
    return '{"refused":"stopped"}';
  elsif not exists (select from private.transfer_permissions as permission where permission.membership_id = target_membership) then
    return '{"refused":"off"}';
  end if;
  -- A half being claimed holds its move, so none of these can start between being looked at here and being saved.
  perform 1 from private.pot_transfers as transfer where transfer.household_id = target_household and transfer.ended is null order by transfer.id for update;
  -- Someone may have pressed since this list was drawn, and then what is due has changed.
  if seen_count is distinct from (select count(*) from private.pot_transfers as transfer where transfer.household_id = target_household)
    or not private.drawn_from_now(target_household, given_record, given_revision, '{}') then
    return '{"refused":"changed"}';
  end if;

  -- Deleting what the bank said leaves nothing to say which pots an unsettled move was between, and the wait still holds.
  if exists (select from private.pot_transfers as transfer join private.transfer_halves as sent on sent.transfer_id = transfer.id
    where transfer.household_id = target_household and transfer.source_account_id is null and transfer.ended is null
      and sent.attempted_at is not null and sent.seen_at is null and not private.half_is_settled(sent, true, clock_timestamp())) then
    return '{"refused":"already-moving"}';
  end if;

  select * into limits from private.transfer_limits();
  total := private.moved_today(target_membership);
  for given in
    select (row.value ->> 'id')::uuid as id, row.value #>> '{from,kind}' as from_kind, (row.value #>> '{from,source_id}')::uuid as from_id,
        row.value #>> '{to,kind}' as to_kind, (row.value #>> '{to,source_id}')::uuid as to_id, (row.value ->> 'pence')::bigint as pence, row.place::integer as place
      from jsonb_array_elements(moves) with ordinality as row(value, place) order by row.place
  loop
    -- Refusing undoes the moves already saved in this block.
    begin
      made := null;
      if given.pence is null or given.pence <= 0 or given.from_id is null or given.to_id is null or given.from_id = given.to_id
        or given.from_kind is null or given.to_kind is null or 'pot' not in (given.from_kind, given.to_kind) then
        raise exception 'invalid' using errcode = 'NT001';
      elsif given.pence > limits.per_move_pence then
        raise exception 'over-move-limit' using errcode = 'NT001';
      end if;
      total := total + given.pence;
      if total > limits.per_day_pence then
        raise exception 'over-day-limit' using errcode = 'NT001';
      end if;

      select held.* into account from private.source_accounts as held
        where held.household_id = target_household and held.id in (
          case when given.from_kind = 'account' then given.from_id else (select pot.source_account_id from private.source_pots as pot where pot.id = given.from_id) end);
      if not found then
        raise exception 'not-linked' using errcode = 'NT001';
      elsif not account.joint and account.owner_membership_id is distinct from target_membership then
        raise exception 'not-yours' using errcode = 'NT001';
      elsif private.is_out_of_date(account) then
        raise exception 'out-of-date' using errcode = 'NT001', detail = account.fed_by_connection_id;
      end if;
      made.connection_id := (select connection.id from public.account_connections as connection
        join private.source_account_connections as map on map.connection_id = connection.id and map.source_account_id = account.id
        where connection.membership_id = target_membership and connection.state = 'active' and private.connection_may_run(connection.id) limit 1);
      if made.connection_id is null then
        raise exception 'not-yours' using errcode = 'NT001';
      end if;
      -- One account's pots and its main balance. A bank may not take a pot of another account, joint or not, and a second half
      -- it refused would leave the money in the main balance.
      if account.id is distinct from (case when given.to_kind = 'account' then given.to_id else (select pot.source_account_id from private.source_pots as pot where pot.id = given.to_id) end) then
        raise exception 'across-accounts' using errcode = 'NT001';
      end if;
      made.source_account_id := account.id;
      made.from_kind := given.from_kind;
      made.from_pot_id := case when given.from_kind = 'pot' then given.from_id end;
      made.to_kind := given.to_kind;
      made.to_pot_id := case when given.to_kind = 'pot' then given.to_id end;
      if not private.ends_are_linked(made) then
        raise exception 'not-linked' using errcode = 'NT001';
      elsif exists (select from private.pot_transfers as other where other.household_id = target_household and other.source_account_id = account.id
          and (other.from_pot_id is not distinct from made.from_pot_id and other.to_pot_id is not distinct from made.to_pot_id
            -- The same amount out of, or into, the same pot may be the same money another way round.
            or other.id <> all (ids) and other.pence = given.pence and (other.from_pot_id = made.from_pot_id or other.to_pot_id = made.to_pot_id))
          and private.is_unfinished(other)) then
        raise exception 'already-moving' using errcode = 'NT001';
      end if;

      insert into private.pot_transfers (id, household_id, membership_id, connection_id, process, place, source_account_id, from_kind, from_pot_id, to_kind, to_pot_id, pence, working_until)
        values (given.id, target_household, target_membership, made.connection_id, new_process, given.place, account.id, made.from_kind, made.from_pot_id, made.to_kind, made.to_pot_id,
          given.pence, clock_timestamp() + interval '150 seconds');
      insert into private.transfer_halves (transfer_id, half, key, direction, source_pot_id)
        select given.id, row_number() over (order by side.place), 'north-' || given.id || '-' || row_number() over (order by side.place), side.direction, side.pot_id
          from (values (1, 'withdraw', made.from_pot_id), (2, 'deposit', made.to_pot_id)) as side(place, direction, pot_id) where side.pot_id is not null;
      perform private.note_known_moves(given.id, true);
    exception when sqlstate 'NT001' then
      delete from private.pot_transfers as transfer where transfer.id = any (ids);
      get stacked diagnostics feeder = pg_exception_detail;
      return jsonb_strip_nulls(jsonb_build_object('refused', sqlerrm, 'id', given.id, 'feeder_id', nullif(feeder, '')));
    end;
  end loop;
  -- A refresh may have saved a move since the look above, which would then count as known. One saved after this doesn't.
  if not private.drawn_from_now(target_household, given_record, given_revision, ids) then
    delete from private.pot_transfers as transfer where transfer.id = any (ids);
    return '{"refused":"changed"}';
  end if;
  perform private.tell_household(target_household);
  return jsonb_build_object('work', private.transfer_work(ids));
end;
$$;

-- Tries again, or finishes the second half, with the same keys. Only for whoever started it, and only once the bank's record
-- has shown that what is left didn't happen.
create function private.begin_transfer_again(target_user uuid, target_household uuid, target_membership uuid, target_transfer uuid, given_record text, given_revision bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  transfer private.pot_transfers;
begin
  if not private.is_active_membership(target_user, target_household, target_membership) then
    return '{"refused":"unavailable"}';
  end if;
  perform private.lock_household_memberships(target_household);
  select held.* into transfer from private.pot_transfers as held
    where held.id = target_transfer and held.household_id = target_household and held.membership_id = target_membership for update;
  if not found or not private.is_active_membership(target_user, target_household, target_membership) then
    return '{"refused":"unavailable"}';
  elsif exists (select from private.household_sync_stops as stop where stop.household_id = target_household) then
    return '{"refused":"stopped"}';
  elsif not exists (select from private.transfer_permissions as permission where permission.membership_id = target_membership) then
    return '{"refused":"off"}';
  elsif private.transfer_state(transfer) not in ('failed', 'half-made') then
    return jsonb_build_object('refused', 'not-yet', 'feeder_id', (select account.fed_by_connection_id from private.source_accounts as account where account.id = transfer.source_account_id));
  elsif not private.ends_are_linked(transfer)
    -- Another sign-in may be to the bank as someone else, who the key means nothing for. What is left can only be left.
    or exists (select from public.account_connections as connection where connection.id = transfer.connection_id and connection.state = 'ended') then
    return '{"refused":"not-linked"}';
  end if;
  if exists (select from private.source_accounts as account where account.id = transfer.source_account_id and private.is_out_of_date(account)) then
    return jsonb_build_object('refused', 'out-of-date', 'feeder_id', (select account.fed_by_connection_id from private.source_accounts as account where account.id = transfer.source_account_id));
  end if;
  -- Noted before the record is compared, as at the first press, and undone if that finds it has changed.
  begin
    perform private.note_known_moves(transfer.id, false);
    if not private.drawn_from_now(target_household, given_record, given_revision, '{}') or private.made_by_hand(transfer) then
      raise exception 'changed' using errcode = 'NT001';
    end if;
  exception when sqlstate 'NT001' then
    return '{"refused":"changed"}';
  end;
  -- Money that has left its pot was counted on the day it did.
  if not exists (select from private.transfer_halves as half where half.transfer_id = transfer.id and half.seen_at is not null) then
    update private.pot_transfers as held set counted_at = clock_timestamp() where held.id = transfer.id;
    if private.moved_today(target_membership) > (select limits.per_day_pence from private.transfer_limits() as limits) then
      update private.pot_transfers as held set counted_at = transfer.counted_at where held.id = transfer.id;
      return '{"refused":"over-day-limit"}';
    end if;
  end if;
  update private.pot_transfers as held set working_until = clock_timestamp() + interval '150 seconds', pressed_at = clock_timestamp(), reason = null where held.id = transfer.id;
  perform private.tell_household(target_household);
  return jsonb_build_object('work', private.transfer_work(array[transfer.id]));
end;
$$;

-- Leaves the money where it is, so another move between the same two may start. That one has a new key, so this waits longer
-- to be sure than a retry does.
create function private.leave_transfer(target_user uuid, target_household uuid, target_membership uuid, target_transfer uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  transfer private.pot_transfers;
begin
  if not private.is_active_membership(target_user, target_household, target_membership) then
    return '{"refused":"unavailable"}';
  end if;
  select held.* into transfer from private.pot_transfers as held where held.id = target_transfer and held.household_id = target_household for update;
  perform 1 from private.source_accounts as account
    -- Whose account it is now: someone who left and came back has a new membership, and what they sent still has to end.
    where account.id = transfer.source_account_id and (account.joint or account.owner_membership_id = target_membership);
  if not found then
    return '{"refused":"unavailable"}';
  elsif transfer.ended = 'left' then
    return '{"left":true}';
  elsif private.transfer_state(transfer) not in ('failed', 'half-made', 'unsure') or exists (
    select from private.transfer_halves as held where held.transfer_id = transfer.id and held.attempted_at is not null and held.seen_at is null
      and not private.half_is_clear(held, true)
  ) then
    return jsonb_build_object('refused', 'not-yet', 'feeder_id', (select account.fed_by_connection_id from private.source_accounts as account where account.id = transfer.source_account_id));
  end if;
  update private.pot_transfers as held set ended = 'left' where held.id = transfer.id;
  perform private.tell_household(target_household);
  return '{"left":true}';
end;
$$;

-- Lets the move being made finish, both halves of it, and starts no more of the lists running for one process. It stays turned
-- on. Either adult may.
create function private.pause_transfers(target_user uuid, target_household uuid, target_membership uuid, target_process text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_active_membership(target_user, target_household, target_membership) then
    return false;
  end if;
  -- One being claimed is waited for, and has then been attempted.
  perform 1 from private.pot_transfers as transfer where transfer.household_id = target_household and transfer.ended is null order by transfer.id for update;
  update private.pot_transfers as transfer set ended = 'not-moved', reason = 'paused', working_until = clock_timestamp()
    where transfer.household_id = target_household and transfer.process = target_process and transfer.ended is null and transfer.working_until > clock_timestamp()
      and not exists (select from private.transfer_halves as half where half.transfer_id = transfer.id and half.attempted_at is not null);
  perform private.tell_household(target_household);
  return true;
end;
$$;

-- Sending ------------------------------------------------------------------------------------------------------------------

-- As private.take_refresh_lock, but leaves no note when someone else has it: a refresh that found one would run again, and keep
-- whoever is waiting out.
create function private.try_refresh_lock(target_connection uuid, new_holder uuid, seconds integer)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  insert into private.connection_refresh_locks as held (connection_id, locked_until, holder)
    values (target_connection, clock_timestamp() + seconds * interval '1 second', new_holder)
    on conflict on constraint connection_refresh_locks_pkey do update set refresh_wanted = false, holder = excluded.holder, locked_until = excluded.locked_until
      where held.locked_until <= clock_timestamp();
  return found;
end;
$$;

-- The last check, and the record that a call is about to go out. Everything that could stop it is looked at again here.
-- `shown`: the moves the bank has just listed that could bear on it.
create function private.claim_transfer_half(target_connection uuid, current_holder uuid, target_transfer uuid, target_half integer, shown jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  transfer private.pot_transfers;
  claimed private.transfer_halves;
begin
  if not private.connection_may_run(target_connection) then
    return '{"refused":"turned-off"}';
  end if;
  perform private.require_refresh_holder(target_connection, current_holder);
  select held.* into transfer from private.pot_transfers as held where held.id = target_transfer and held.connection_id = target_connection for update;
  if not found or transfer.ended is not null or transfer.working_until <= clock_timestamp() then
    return jsonb_build_object('refused', case when transfer.reason = 'paused' then 'paused' else 'not-reached' end);
  end if;
  -- Turning it off waits for this, or this finds it off. On again since the press is a new permission, and doesn't restart it.
  perform 1 from private.transfer_permissions as permission join public.household_memberships as membership on membership.id = permission.membership_id
    where permission.membership_id = transfer.membership_id and membership.revoked_at is null and permission.turned_on_at <= transfer.pressed_at for share of permission;
  if not found then
    return '{"refused":"turned-off"}';
  elsif not private.ends_are_linked(transfer) then
    return '{"refused":"not-linked"}';
  end if;
  -- North's own count as known only if they were tried since this press. One tried before it, perhaps this very half, that has
  -- shown since makes the list it came from out of date.
  if shown is null or exists (select from jsonb_array_elements(shown) as row(value)
    where not exists (select from private.transfer_known_moves as known where known.transfer_id = transfer.id and known.source_account_id = transfer.source_account_id and known.provider_id = row.value ->> 'provider_id')
      and not exists (select from private.transfer_halves as half join private.pot_transfers as own on own.id = half.transfer_id
        where half.key = row.value ->> 'key' and own.household_id = transfer.household_id and half.attempted_at >= transfer.pressed_at)) then
    return '{"refused":"changed"}';
  end if;
  select held.* into claimed from private.transfer_halves as held where held.transfer_id = transfer.id and held.half = target_half;
  if not found or claimed.seen_at is not null
    or claimed.attempted_at is not null and not private.half_is_clear(claimed, false)
    or target_half = 2 and not exists (select from private.transfer_halves as held where held.transfer_id = transfer.id and held.half = 1 and (held.seen_at is not null or held.answer = 'accepted')) then
    return '{"refused":"not-reached"}';
  end if;
  update private.transfer_halves as held set attempted_at = clock_timestamp(), answered_at = null, answer = null, tries = claimed.tries + 1,
      unclear_at = case when claimed.attempted_at is not null and claimed.answer is distinct from 'refused'
        then coalesce(claimed.answered_at, claimed.attempted_at + interval '30 seconds') else claimed.unclear_at end
    where held.transfer_id = transfer.id and held.half = target_half;
  return jsonb_build_object('key', claimed.key, 'try', claimed.tries + 1);
end;
$$;

create function private.note_transfer_answer(target_transfer uuid, target_half integer, target_try integer, new_answer text)
returns void language sql security definer set search_path = '' as $$
  update private.transfer_halves as held set answered_at = clock_timestamp(), answer = new_answer
    where held.transfer_id = target_transfer and held.half = target_half and held.tries = target_try;
$$;

-- Nothing more will be sent for this press. One never sent is over with.
create function private.end_transfer_work(target_transfer uuid, new_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  target_household uuid;
begin
  update private.pot_transfers as transfer set working_until = least(transfer.working_until, clock_timestamp()),
      reason = case when transfer.ended is null then new_reason else transfer.reason end,
      ended = coalesce(transfer.ended, case when not exists (
        select from private.transfer_halves as half where half.transfer_id = transfer.id and half.attempted_at is not null) then 'not-moved' end)
    where transfer.id = target_transfer returning transfer.household_id into target_household;
  perform private.tell_household(target_household);
end;
$$;

-- Whether the bank's record still has something to say about any of these.
create function private.transfers_waiting(targets uuid[])
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select from private.pot_transfers as transfer where transfer.id = any (targets) and private.transfer_state(transfer) in ('confirming', 'unsure'));
$$;

-- Finding them in the bank's record ---------------------------------------------------------------------------------------

-- A move is North's by its key. The pot, the direction and the amount must agree as well.
create function private.note_own_moves(target_account uuid, given jsonb)
returns void language plpgsql set search_path = '' as $$
begin
  update private.transfer_halves as half set seen_at = coalesce(half.seen_at, clock_timestamp()), bank_move_id = move.provider_id
    from jsonb_array_elements(given -> 'moves') as row(value), private.bank_moves as move, private.pot_transfers as transfer
    where half.key = row.value ->> 'key' and move.source_account_id = target_account and move.provider_id = row.value ->> 'provider_id'
      and transfer.id = half.transfer_id and transfer.source_account_id = target_account and half.attempted_at is not null
      and move.source_pot_id = half.source_pot_id and move.pence = case when half.direction = 'deposit' then transfer.pence else -transfer.pence end;
  -- By household, so it is found again in an account that was disconnected, deleted and read afresh.
  update private.bank_moves as move set north_key = half.key
    from jsonb_array_elements(given -> 'moves') as row(value), private.transfer_halves as half, private.pot_transfers as transfer, private.source_accounts as account
    where half.key = row.value ->> 'key' and move.source_account_id = target_account and move.provider_id = row.value ->> 'provider_id' and move.north_key is distinct from half.key
      and transfer.id = half.transfer_id and account.id = target_account and account.household_id = transfer.household_id;
  -- One the bank later declined moved nothing.
  update private.transfer_halves as half set seen_at = null, bank_move_id = null
    from jsonb_array_elements(given -> 'transactions') as row(value), private.pot_transfers as transfer
    where transfer.id = half.transfer_id and transfer.source_account_id = target_account and half.bank_move_id = row.value ->> 'provider_id' and (row.value ->> 'declined')::boolean;
  -- The bank shows a pot-to-pot move of North's as two with nothing in common. They are joined as its own are, once both are
  -- there, and parted if one then goes.
  update private.bank_moves as move set pair_id = joined.pair_id, after_payment_in = case when joined.pair_id is null then move.after_payment_in end
    from (select made.provider_id, case when count(*) over (partition by transfer.id) = 2 then 'north-' || transfer.id end as pair_id
      from private.bank_moves as made join private.transfer_halves as half on half.key = made.north_key join private.pot_transfers as transfer on transfer.id = half.transfer_id
      where made.source_account_id = target_account and transfer.from_kind = 'pot' and transfer.to_kind = 'pot') as joined
    where move.source_account_id = target_account and move.provider_id = joined.provider_id and move.pair_id is distinct from joined.pair_id;
end;
$$;

-- As before, and in the same step notes which of the moves were North's.
alter function private.save_account_rows(uuid, uuid, uuid, jsonb) rename to save_bank_rows;
create function private.save_account_rows(target_connection uuid, current_holder uuid, target_account uuid, given jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.save_bank_rows(target_connection, current_holder, target_account, given);
  perform private.note_own_moves(target_account, given);
end;
$$;

-- Who may run what --------------------------------------------------------------------------------------------------------

do $$
declare
  made regprocedure;
begin
  for made in select pg_proc.oid::regprocedure from pg_catalog.pg_proc
    where pg_proc.pronamespace = 'private'::regnamespace and pg_proc.proacl is null
  loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', made);
  end loop;
end;
$$;
revoke all on function private.save_bank_rows(uuid, uuid, uuid, jsonb) from service_role;
grant execute on function private.save_account_rows(uuid, uuid, uuid, jsonb),
  private.turn_on_transfers(uuid, uuid, uuid), private.turn_off_transfers(uuid, uuid, uuid, boolean),
  private.begin_transfers(uuid, uuid, uuid, text, bigint, text, bigint, jsonb), private.begin_transfer_again(uuid, uuid, uuid, uuid, text, bigint), private.leave_transfer(uuid, uuid, uuid, uuid), private.pause_transfers(uuid, uuid, uuid, text),
  private.claim_transfer_half(uuid, uuid, uuid, integer, jsonb), private.note_transfer_answer(uuid, integer, integer, text), private.end_transfer_work(uuid, text),
  private.transfers_waiting(uuid[]), private.try_refresh_lock(uuid, uuid, integer)
  to service_role;
