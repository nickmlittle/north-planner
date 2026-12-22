import assert from 'node:assert/strict';
import console from 'node:console';
import { randomUUID } from 'node:crypto';
import process from 'node:process';
import pg from 'pg';
import { runCutoverRaces } from './household-cutover-races.mjs';
import { prepareLocalDatabase } from './test-household-db.mjs';

const leave = 'select public.revoke_household_membership($1)';
const demote = "select public.set_household_member_role($1, 'owner', 'member')";
const promote = "select public.set_household_member_role($1, 'member', 'owner')";
const unavailable = { code: '42501', message: 'Household budget unavailable' };
const beginReadCommitted = 'begin isolation level read committed';

const original = {
  version: 3,
  household: { name: 'Original budget', adults: [{ id: 'ada', name: 'Ada' }] },
  workflow: { setupComplete: false },
  budget: { accounts: [], categories: [], pots: [], snapshots: {}, incomeSources: [], incomePolicies: [] },
  ticks: { '2026-12': { 'ada:fund:joint': { amountPence: 4250, at: '2026-12-01T10:00:00Z', by: 'ada' } } },
};
const edited = { ...original, household: { ...original.household, name: 'Edited budget' } };
const other = { ...original, household: { ...original.household, name: 'Other budget' } };

const datedEdit = { ...original, version: 4, household: { ...original.household, name: 'Version 4' }, budget: { ...original.budget, items: [] } };
delete datedEdit.budget.snapshots;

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

async function race(holder, waiter, fixture, first, second, secondUser = fixture.users[1]) {
  let pending;
  try {
    await holder.query(beginReadCommitted);
    await holder.query('select id from public.household_spaces where id = $1 for update', [fixture.household]);
    await authenticate(holder, fixture.users[0]);

    await waiter.query(beginReadCommitted);
    await authenticate(waiter, secondUser);
    pending = second().then(value => ({ value }), error => ({ error }));

    // The first transaction holds only the household row when the second RPC
    // starts. Observe it waiting on that row before allowing the first change.
    await waitForHouseholdLock(holder, waiter);
    const firstResult = await first();
    await holder.query('commit');
    const result = await pending;
    await waiter.query(result.error ? 'rollback' : 'commit');
    return { first: firstResult, ...result };
  } finally {
    try {
      await holder.query('rollback');
    } finally {
      await pending;
      await waiter.query('rollback');
    }
  }
}

async function createFixture(client, fixture, withBudget) {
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
    if (withBudget) {
      await client.query('insert into public.household_budgets (household_id, revision, document) values ($1, 7, $2)',
        [household, original]);
      await client.query('insert into private.household_persistence_activation (household_id, activated_at) values ($1, now())',
        [household]);
    }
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

async function save(client, fixture, membership, revision, requestId, document) {
  const { rows: [{ result }] } = await client.query(
    'select public.save_household_budget($1, $2, $3, $4, $5) as result',
    [fixture.household, membership, revision, requestId, document],
  );
  return result;
}

async function readSnapshot(client, fixture, membership) {
  const { rows: [{ snapshot }] } = await client.query(
    'select public.read_household_budget_snapshot($1, $2) as snapshot', [fixture.household, membership],
  );
  return snapshot;
}

async function asUser(client, user, action) {
  try {
    await client.query(beginReadCommitted);
    await authenticate(client, user);
    const result = await action();
    await client.query('commit');
    return result;
  } finally {
    await client.query('rollback');
  }
}

async function readReceipts(client, fixture) {
  const { rows } = await client.query(
    `select membership_id, request_id, expected_revision, committed_revision, document_hash
       from private.household_budget_save_receipts where household_id = $1 order by committed_revision`,
    [fixture.household],
  );
  return rows;
}

async function expectedReceipt(client, membership, requestId, base, document) {
  const { rows: [{ document_hash }] } = await client.query(
    "select sha256(convert_to($1::jsonb::text, 'UTF8')) as document_hash", [document],
  );
  return { membership_id: membership, request_id: requestId, expected_revision: base, committed_revision: base + 1, document_hash };
}

async function checkCompetingSaves(holder, waiter, fixture, replay) {
  const key = randomUUID();
  const waiterKey = replay ? key : randomUUID();
  const result = await race(holder, waiter, fixture,
    () => save(holder, fixture, fixture.memberships[0], 7, key, edited),
    () => save(waiter, fixture, fixture.memberships[replay ? 0 : 2], 7, waiterKey, replay ? edited : other),
    fixture.users[replay ? 0 : 2]);
  assert.ifError(result.error);
  const saved = { status: 'saved', revision: 8 };
  assert.deepEqual(result.first, saved);
  assert.deepEqual(result.value, replay ? saved : { status: 'conflict', revision: 8 });
  const savedReceipt = await expectedReceipt(holder, fixture.memberships[0], key, 7, edited);
  assert.deepEqual(await readReceipts(holder, fixture), [savedReceipt]);
  assert.deepEqual(await asUser(waiter, fixture.users[2], () => readSnapshot(waiter, fixture, fixture.memberships[2])), {
    revision: 8, document: edited, previous: { revision: 7, document: original },
  });
  console.log(`PASS: ${replay ? 'same_key_same_payload' : 'same_revision_distinct_keys'}`);
}

/** An older North and this one save from the same revision: one lands, whichever it is, and the other is told. */
async function checkCompetingFormats(holder, waiter, fixture, dated) {
  const copied = { ...edited, household: { ...edited.household, name: 'Version 3' } };
  const first = dated ? datedEdit : copied, second = dated ? copied : datedEdit;
  const result = await race(holder, waiter, fixture,
    () => save(holder, fixture, fixture.memberships[0], 7, randomUUID(), first),
    () => save(waiter, fixture, fixture.memberships[2], 7, randomUUID(), second), fixture.users[2]);
  assert.ifError(result.error);
  assert.deepEqual(result.first, { status: 'saved', revision: 8 });
  assert.deepEqual(result.value, { status: 'conflict', revision: 8 });
  assert.deepEqual(await asUser(waiter, fixture.users[2], () => readSnapshot(waiter, fixture, fixture.memberships[2])), {
    revision: 8, document: first, previous: { revision: 7, document: original },
  });
  const { rows } = await holder.query('select revision, document from private.budget_format_originals where household_id = $1', [fixture.household]);
  assert.deepEqual(rows, dated ? [{ revision: 7, document: original }] : []);
  console.log(`PASS: version_${dated ? '4_beats_3' : '3_beats_4'}_from_the_same_revision`);
}

async function checkSaveBehindRevocation(holder, waiter, fixture, replay, rejoin) {
  const member = fixture.users[2];
  const membership = fixture.memberships[2];
  const oldKey = randomUUID();
  const firstSave = () => save(waiter, fixture, membership, 7, oldKey, edited);
  assert.deepEqual(await asUser(waiter, member, firstSave), { status: 'saved', revision: 8 });
  const expectedSnapshot = { revision: 8, document: edited, previous: { revision: 7, document: original } };
  const receiptsBefore = await readReceipts(holder, fixture);
  assert.deepEqual(receiptsBefore, [await expectedReceipt(holder, membership, oldKey, 7, edited)]);

  // Even an exact receipt replay must wait for the household lock.
  const newKey = randomUUID();
  const newMembership = randomUUID();
  const queuedSave = replay ? firstSave : () => save(waiter, fixture, membership, 8, newKey, other);
  const result = await race(holder, waiter, fixture, async () => {
    await holder.query(leave, [membership]);
    if (rejoin) {
      await holder.query('reset role');
      // Privileged fixture for a renewed membership, before releasing the household lock.
      await holder.query(
        `insert into public.household_memberships (id, household_id, user_id, role)
         values ($1, $2, $3, 'member')`,
        [newMembership, fixture.household, member],
      );
    }
  }, queuedSave, member);
  assert.equal(result.error?.code, unavailable.code);
  assert.equal(result.error?.message, unavailable.message);
  await assert.rejects(asUser(waiter, member, firstSave), unavailable);
  await assert.rejects(asUser(waiter, member, () => readSnapshot(waiter, fixture, membership)), unavailable);
  assert.deepEqual(await asUser(holder, fixture.users[0], () => readSnapshot(holder, fixture, fixture.memberships[0])),
    expectedSnapshot);
  assert.deepEqual(await readReceipts(holder, fixture), receiptsBefore);
  console.log(`PASS: ${replay ? 'receipt_replay' : 'save'}_waiting_behind_revocation${rejoin ? '_and_rejoin' : ''}`);
  if (!rejoin) return;

  const readAfterRejoin = () => readSnapshot(waiter, fixture, newMembership);
  assert.deepEqual(await asUser(waiter, member, readAfterRejoin), expectedSnapshot);
  const saveAfterRejoin = () => save(waiter, fixture, newMembership, 8, oldKey, other);
  assert.deepEqual(await asUser(waiter, member, saveAfterRejoin), { status: 'saved', revision: 9 });
  assert.deepEqual(await asUser(waiter, member, saveAfterRejoin), { status: 'saved', revision: 9 });
  assert.deepEqual(await asUser(waiter, member, readAfterRejoin), {
    revision: 9, document: other, previous: { revision: 8, document: edited },
  });
  const rejoinedReceipt = await expectedReceipt(holder, newMembership, oldKey, 8, other);
  assert.deepEqual(await readReceipts(holder, fixture), [...receiptsBefore, rejoinedReceipt]);
  if (replay) console.log('PASS: rejoined membership starts with its own receipt scope');
}

async function checkSnapshotDuringSave(holder, waiter, fixture) {
  const [owner, , member] = fixture.users;
  const firstKey = randomUUID();
  assert.deepEqual(await asUser(holder, owner, () => save(holder, fixture, fixture.memberships[0], 7, firstKey, edited)),
    { status: 'saved', revision: 8 });

  try {
    await holder.query(beginReadCommitted);
    await authenticate(holder, owner);
    assert.deepEqual(await save(holder, fixture, fixture.memberships[0], 8, randomUUID(), other), { status: 'saved', revision: 9 });

    await waiter.query(beginReadCommitted);
    await authenticate(waiter, member);
    // The writer has changed both rows but cannot commit until this read completes.
    // A read that waits on either row fails via the session's statement timeout.
    assert.deepEqual(await readSnapshot(waiter, fixture, fixture.memberships[2]), {
      revision: 8, document: edited, previous: { revision: 7, document: original },
    });
    await holder.query('commit');
    assert.deepEqual(await readSnapshot(waiter, fixture, fixture.memberships[2]), {
      revision: 9, document: other, previous: { revision: 8, document: edited },
    });
    await waiter.query('commit');
  } finally {
    await Promise.all([holder.query('rollback'), waiter.query('rollback')]);
  }
  console.log('PASS: snapshot_during_save');
}

async function removeFixture(client, fixture) {
  await client.query('begin');
  try {
    await client.query('delete from private.household_budget_save_receipts where household_id = $1', [fixture.household]);
    await client.query('delete from private.household_prior_budgets where household_id = $1', [fixture.household]);
    await client.query('delete from private.household_persistence_activation where household_id = $1', [fixture.household]);
    await client.query('delete from public.household_budgets where household_id = $1', [fixture.household]);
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
  const connectionOptions = { connectionString: connection, connectionTimeoutMillis: 5000, statement_timeout: 10000 };
  const fixtures = [];
  const failures = [];
  function openSession() {
    const client = new pg.Client(connectionOptions);
    client.on('error', error => failures.push(error));
    return client;
  }
  const holder = openSession();
  const waiter = openSession();
  async function addFixture(withBudget = false) {
    const fixture = {
      household: randomUUID(),
      users: [randomUUID(), randomUUID(), randomUUID()],
      memberships: [randomUUID(), randomUUID(), randomUUID()],
    };
    fixtures.push(fixture);
    await createFixture(holder, fixture, withBudget);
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
      const { error } = await race(holder, waiter, fixture,
        () => holder.query(first, [firstOwner]), () => waiter.query(second, [secondOwner]));
      assert.equal(error?.code, '23514');
      assert.equal(error?.message, 'Household requires an active owner');
      assert.deepEqual(await activeOwners(holder, fixture.household), [secondOwner]);
      console.log(`PASS: ${label}`);
      if (first === leave) await checkReturningMember(holder, fixture);
    }

    const fixture = await addFixture();
    const [firstOwner, secondOwner, member] = fixture.memberships;
    const { error } = await race(holder, waiter, fixture,
      () => holder.query(leave, [secondOwner]), () => waiter.query(promote, [member]));
    assert.equal(error?.code, '42501');
    assert.equal(error?.message, 'Household membership unavailable');
    assert.deepEqual(await activeOwners(holder, fixture.household), [firstOwner]);
    console.log('PASS: owner revoked while waiting cannot promote another member');

    await checkCompetingSaves(holder, waiter, await addFixture(true), false);
    await checkCompetingSaves(holder, waiter, await addFixture(true), true);
    await checkCompetingFormats(holder, waiter, await addFixture(true), false);
    await checkCompetingFormats(holder, waiter, await addFixture(true), true);
    for (const rejoin of [false, true]) {
      for (const replay of [false, true]) {
        await checkSaveBehindRevocation(holder, waiter, await addFixture(true), replay, rejoin);
      }
    }
    await checkSnapshotDuringSave(holder, waiter, await addFixture(true));
  } catch (error) {
    failures.push(error);
  } finally {
    const results = await Promise.allSettled([holder.end(), waiter.end()]);
    for (const result of results) {
      if (result.status === 'rejected') failures.push(result.reason);
    }
    if (fixtures.length) {
      // Use a fresh privileged session so fixture cleanup can still run if a race session failed.
      const cleanup = openSession();
      try {
        await cleanup.connect();
        for (const fixture of fixtures.reverse()) {
          try {
            await removeFixture(cleanup, fixture);
          } catch (error) {
            failures.push(error);
          }
        }
      } catch (error) {
        failures.push(error);
      } finally {
        await cleanup.end();
      }
    }
  }
  if (failures.length) throw new AggregateError(failures, 'Household database races failed.');
}

try {
  const { connection, status } = prepareLocalDatabase();
  await runRaces(connection);
  await runCutoverRaces(connection, status);
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
