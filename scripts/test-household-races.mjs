import assert from 'node:assert/strict';
import console from 'node:console';
import { randomUUID } from 'node:crypto';
import process from 'node:process';
import pg from 'pg';
import { prepareLocalDatabase } from './test-household-db.mjs';

const leave = 'select public.revoke_household_membership($1)';
const demote = "select public.set_household_member_role($1, 'owner', 'member')";
const promote = "select public.set_household_member_role($1, 'member', 'owner')";

async function authenticate(client, user) {
  await client.query(
    "select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)",
    [user, JSON.stringify({ sub: user, role: 'authenticated' })],
  );
  await client.query('set local role authenticated');
}

async function waitForHouseholdLock(holder, waiter) {
  const deadline = Date.now() + 5000;
  do {
    const { rows: [row] } = await holder.query(
      'select $1::integer = any(pg_blocking_pids($2::integer)) as blocked',
      [holder.processID, waiter.processID],
    );
    if (row.blocked) return;
  } while (Date.now() < deadline);
  throw new Error('The concurrent RPC did not wait on the holder’s household lock.');
}

async function race(holder, waiter, fixture, first, second, expectedError) {
  await holder.query('begin');
  let pending;
  try {
    await holder.query('select id from public.household_spaces where id = $1 for update', [fixture.household]);
    await authenticate(holder, fixture.users[0]);

    await waiter.query('begin');
    await authenticate(waiter, fixture.users[1]);
    pending = waiter.query(second.statement, [second.target])
      .then(() => null, error => error);

    // The first transaction holds only the household row when the second RPC
    // starts. Observe it waiting on that row before allowing the first change.
    await waitForHouseholdLock(holder, waiter);
    await holder.query(first.statement, [first.target]);
    await holder.query('commit');
    const error = await pending;
    assert.equal(error?.code, expectedError.code);
    assert.equal(error?.message, expectedError.message);
  } finally {
    await holder.query('rollback');
    await pending;
    await waiter.query('rollback');
  }
}

async function createFixture(client, fixture) {
  const { household, users, memberships } = fixture;
  await client.query('begin');
  try {
    await client.query('insert into auth.users (id) select unnest($1::uuid[])', [users]);
    await client.query("insert into public.household_spaces (id, timezone) values ($1, 'UTC')", [household]);
    await client.query(
      `insert into public.household_memberships (id, household_id, user_id, role)
       values ($1, $4, $5, 'owner'), ($2, $4, $6, 'owner'), ($3, $4, $7, 'member')`,
      [...memberships, household, ...users],
    );
    await client.query('commit');
  } catch (error) {
    await client.query('rollback');
    throw error;
  }
}

async function activeOwners(client, household) {
  const { rows } = await client.query(
    `select id from public.household_memberships
      where household_id = $1 and revoked_at is null and role = 'owner' order by id`,
    [household],
  );
  return rows.map(row => row.id);
}

async function checkReturningMember(client, fixture) {
  const [original, survivingOwner] = fixture.memberships;
  const [returningUser, ownerUser] = fixture.users;
  const newMembership = randomUUID();
  const originalQuery = 'select * from public.household_memberships where id = $1';
  const { rows: [revoked] } = await client.query(originalQuery, [original]);
  assert.ok(revoked.revoked_at);

  // Privileged fixture for a future invitation acceptance. The public API
  // supplies no operation for creating or reviving a membership.
  const { rows: [rejoined] } = await client.query(
    `insert into public.household_memberships (id, household_id, user_id, role)
     values ($1, $2, $3, 'member') returning id, user_id, revoked_at`,
    [newMembership, fixture.household, returningUser],
  );
  assert.notEqual(original, rejoined.id);
  assert.equal(rejoined.user_id, revoked.user_id);
  assert.equal(rejoined.revoked_at, null);
  await assert.rejects(
    client.query('update public.household_memberships set id = $1 where id = $2', [randomUUID(), original]),
    { code: '23514', message: 'Household membership ID is immutable' },
  );

  await client.query('begin');
  try {
    await authenticate(client, ownerUser);
    await assert.rejects(client.query(demote, [original]), {
      code: '42501', message: 'Household membership unavailable',
    });
  } finally {
    await client.query('rollback');
  }
  assert.deepEqual((await client.query(originalQuery, [original])).rows, [revoked]);
  assert.deepEqual(await activeOwners(client, fixture.household), [survivingOwner]);
  console.log('PASS: returning account receives a new membership while its revoked incarnation remains immutable');
}

async function removeFixture(client, fixture) {
  await client.query('begin');
  try {
    await client.query('delete from private.household_membership_audit where household_id = $1', [fixture.household]);
    await client.query('delete from public.household_memberships where household_id = $1', [fixture.household]);
    await client.query('delete from public.household_spaces where id = $1', [fixture.household]);
    await client.query('delete from auth.users where id = any($1::uuid[])', [fixture.users]);
    await client.query('commit');
  } catch (error) {
    await client.query('rollback');
    throw error;
  }
}

async function runRaces(connection) {
  const holder = new pg.Client({ connectionString: connection, connectionTimeoutMillis: 5000, statement_timeout: 10000 });
  const waiter = new pg.Client({ connectionString: connection, connectionTimeoutMillis: 5000, statement_timeout: 10000 });
  const fixtures = [];
  const failures = [];
  async function addFixture() {
    const fixture = {
      household: randomUUID(),
      users: [randomUUID(), randomUUID(), randomUUID()],
      memberships: [randomUUID(), randomUUID(), randomUUID()],
    };
    await createFixture(holder, fixture);
    fixtures.push(fixture);
    return fixture;
  }

  try {
    await holder.connect();
    await waiter.connect();
    assert.notEqual(holder.processID, waiter.processID);
    for (const [first, second, label] of [
      [leave, demote, 'leave wins and last-owner demotion fails'],
      [demote, leave, 'demotion wins and last-owner leave fails'],
    ]) {
      const fixture = await addFixture();
      const [firstOwner, secondOwner] = fixture.memberships;
      await race(holder, waiter, fixture, { statement: first, target: firstOwner },
        { statement: second, target: secondOwner },
        { code: '23514', message: 'Household requires an active owner' });
      assert.deepEqual(await activeOwners(holder, fixture.household), [secondOwner]);
      console.log(`PASS: ${label}`);
      if (first === leave) await checkReturningMember(holder, fixture);
    }

    const fixture = await addFixture();
    const [firstOwner, secondOwner, member] = fixture.memberships;
    await race(holder, waiter, fixture, { statement: leave, target: secondOwner },
      { statement: promote, target: member },
      { code: '42501', message: 'Household membership unavailable' });
    assert.deepEqual(await activeOwners(holder, fixture.household), [firstOwner]);
    console.log('PASS: owner revoked while waiting cannot promote another member');
  } catch (error) {
    failures.push(error);
  } finally {
    for (const fixture of fixtures.reverse()) {
      try {
        await removeFixture(holder, fixture);
      } catch (error) {
        failures.push(error);
      }
    }
    const results = await Promise.allSettled([holder.end(), waiter.end()]);
    for (const result of results) {
      if (result.status === 'rejected') failures.push(result.reason);
    }
  }
  if (failures.length) throw new AggregateError(failures, 'Household membership races failed.');
}

try {
  const { connection } = prepareLocalDatabase();
  await runRaces(connection);
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
