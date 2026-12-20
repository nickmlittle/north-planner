// The cutover against live legacy writers: separate database sessions for the lock
// ordering, and supabase-js through the local API for what an older build sends.
import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import console from 'node:console'
import { createHmac, randomUUID } from 'node:crypto'
import { URL } from 'node:url'
import pg from 'pg'
import { createClient } from '@supabase/supabase-js'

const moved = { code: 'PT426', message: 'This budget has moved to a shared household. Update North to continue.' }
const document = name => ({
  version: 3,
  household: { name, adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] },
  workflow: { setupComplete: true },
  budget: { accounts: [], categories: [], pots: [], snapshots: {}, incomeSources: [], incomePolicies: [] },
})
const original = document('Original')
const edited = document('Saved as the switch started')

function apiConfig(status) {
  const url = new URL(status.API_URL ?? '')
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || url.port !== '55431') {
    throw new Error('Only the dedicated loopback API is allowed.')
  }
  return { url: url.href, anonKey: status.ANON_KEY, secret: status.JWT_SECRET }
}

/** A client signed in as a synthetic account, holding a token the local stack accepts. */
function oldClient(api, user) {
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url')
  const unsigned = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({
    sub: user, role: 'authenticated', aud: 'authenticated', exp: Math.floor(Date.now() / 1000) + 600,
  })}`
  const token = `${unsigned}.${createHmac('sha256', api.secret).update(unsigned).digest('base64url')}`
  return createClient(api.url, api.anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  })
}

// The query chains of src/state/useCloudBudget.ts, plus the older build's table.
const load = (client, user, table = 'budgets') => client.from(table).select('document, revision').eq('user_id', user).maybeSingle()
const saveDraft = (client, user, revision, draft) => client.from('budgets').update({ document: draft, revision: revision + 1 })
  .eq('user_id', user).eq('revision', revision).select('revision').maybeSingle()
const createDraft = (client, user, draft) => client.from('budgets').insert({ user_id: user, document: draft, revision: 1 })
  .select('revision').single()

function assertMoved(response, label) {
  assert.equal(response.status, 426, `${label}: ${JSON.stringify(response.error)}`)
  assert.equal(response.error?.code, moved.code, label)
  assert.equal(response.error?.message, moved.message, label)
  assert.equal(response.data, null, label)
}

async function until(check, failure) {
  const deadline = Date.now() + 5000
  do {
    if (await check()) return
  } while (Date.now() < deadline)
  throw new Error(failure)
}

/** Waits until this many other sessions are queued behind the holder. */
async function waitForBlocked(observer, holder, count) {
  await until(async () => {
    const { rows: [row] } = await observer.query(
      'select count(*)::integer as blocked from pg_stat_activity where $1::integer = any(pg_blocking_pids(pid))', [holder.processID])
    return row.blocked >= count
  }, `Expected ${count} writers to wait for the cutover.`)
}

async function authenticate(client, user) {
  await client.query(
    "select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)",
    [user, JSON.stringify({ sub: user, role: 'authenticated' })],
  )
  await client.query('set local role authenticated')
}

/** Ada has the budget to move, Ben joins with no legacy row, Cy is unrelated. */
async function createFixture(client, fixture) {
  const [ada, ben, cy] = fixture.users
  for (const user of fixture.users) {
    await client.query('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())',
      [user, `${user}@example.test`])
  }
  await client.query('insert into public.budgets (user_id, document, revision) values ($1, $2, 7), ($3, $2, 1)', [ada, original, cy])
  const { rows: [row] } = await client.query(
    "select private.backfill_household('budgets', $1, 7, $2, 'Europe/London') as household", [ada, original])
  fixture.household = row.household
  fixture.links = JSON.stringify([{ user_id: ada, adult_id: 'ada' }, { user_id: ben, adult_id: 'ben' }])
}

const activate = (client, fixture, revision, source) => client.query(
  "select private.activate_household_budget($1, 'budgets', $2, $3, $4, $5, '[]') as result",
  [fixture.household, fixture.users[0], revision, source, fixture.links])

async function switched(client, fixture) {
  const { rows: [row] } = await client.query(
    `select (select document from public.household_budgets where household_id = $1) as candidate,
            (select count(*)::integer from private.household_budget_assignments where household_id = $1 and active) as assigned,
            (select count(*)::integer from private.household_persistence_activation where household_id = $1) as activated,
            (select jsonb_agg(jsonb_build_object('revision', revision, 'document', document))
               from public.budgets where user_id = $2) as legacy`, [fixture.household, fixture.users[0]])
  return row
}

async function removeFixture(client, fixture) {
  await client.query('begin')
  try {
    if (fixture.household) {
      const household = [fixture.household]
      for (const table of ['private.household_budget_save_receipts', 'private.household_prior_budgets',
        'private.household_persistence_activation', 'private.household_budget_assignments', 'private.household_cutover_sources',
        'private.household_cutovers', 'private.household_backfill_sources', 'public.household_budgets',
        'private.household_membership_audit', 'public.household_memberships']) {
        await client.query(`delete from ${table} where household_id = $1`, household)
      }
      await client.query('delete from public.household_spaces where id = $1', household)
    }
    // Legacy rows go with their accounts.
    await client.query('delete from auth.users where id = any($1::uuid[])', [fixture.users])
    await client.query('commit')
  } catch (error) {
    await client.query('rollback')
    throw error
  }
}

async function checkWriteBeforeCutover(sessions, fixture, stale) {
  const { holder, writer } = sessions
  const [ada] = fixture.users
  await writer.query('begin')
  await authenticate(writer, ada)
  await writer.query('update public.budgets set document = $2, revision = 8 where user_id = $1', [ada, edited])

  await holder.query('begin')
  const pending = activate(holder, fixture, stale ? 7 : 8, stale ? original : edited)
    .then(value => ({ value }), error => ({ error }))
  await until(async () => {
    const { rows: [row] } = await writer.query('select $1::integer = any(pg_blocking_pids($2::integer)) as blocked',
      [writer.processID, holder.processID])
    return row.blocked
  }, 'The cutover did not wait for the open legacy write.')
  await writer.query('commit')
  const result = await pending
  await holder.query(result.error ? 'rollback' : 'commit')

  const state = await switched(writer, fixture)
  if (stale) {
    assert.equal(result.error?.message, 'Household cutover source changed')
    assert.deepEqual(state, { candidate: original, assigned: 0, activated: 0, legacy: [{ revision: 8, document: edited }] })
    console.log('PASS: a legacy write that commits first stops a cutover that did not expect it')
  } else {
    assert.ifError(result.error)
    assert.deepEqual(state, { candidate: edited, assigned: 2, activated: 1, legacy: [{ revision: 8, document: edited }] })
    console.log('PASS: a legacy write that commits first is included in the switch')
  }
}

async function checkWritersBehindCutover(sessions, api, fixture, abort) {
  const { holder, writer, unrelated, observer } = sessions
  const [ada, ben, cy] = fixture.users
  const clients = fixture.users.map(user => oldClient(api, user))
  // The older build has loaded before the switch, and keeps what it loaded.
  const cached = await load(clients[0], ada)
  assert.deepEqual(cached.data, { revision: 7, document: original })

  await holder.query('begin')
  await activate(holder, fixture, 7, original)
  // Reads are not held up, and see the state before the uncommitted switch.
  assert.deepEqual((await load(clients[0], ada)).data, cached.data)
  assert.deepEqual((await load(clients[2], cy)).data, { revision: 1, document: original })

  const outcome = promise => promise.then(value => ({ value }), error => ({ error }))
  await writer.query('begin')
  await authenticate(writer, ada)
  const sqlWrite = outcome(writer.query('update public.budgets set document = $2, revision = 8 where user_id = $1', [ada, edited]))
  await unrelated.query('begin')
  await authenticate(unrelated, cy)
  const otherWrite = outcome(unrelated.query('update public.budgets set revision = 2 where user_id = $1', [cy]))
  // Ben has nothing in either table yet. These requests are already in flight when the switch commits.
  const inFlight = [
    ['cached draft', saveDraft(clients[0], ada, 7, edited).then(response => response)],
    ['first legacy save', createDraft(clients[1], ben, edited).then(response => response)],
    ['older table insert', clients[1].from('households').insert({ user_id: ben, document: edited }).then(response => response)],
  ]
  await waitForBlocked(observer, holder, 5)
  await holder.query(abort ? 'rollback' : 'commit')

  const [sqlResult, otherResult] = await Promise.all([sqlWrite, otherWrite])
  await writer.query(sqlResult.error ? 'rollback' : 'commit')
  assert.ifError(otherResult.error)
  assert.equal(otherResult.value.rowCount, 1)
  await unrelated.query('commit')
  const responses = await Promise.all(inFlight.map(([, request]) => request))

  if (abort) {
    assert.ifError(sqlResult.error)
    assert.equal(sqlResult.value.rowCount, 1)
    for (const [index, [label]] of inFlight.entries()) {
      assert.equal(responses[index].error, null, `${label}: ${responses[index].error?.message}`)
    }
    const state = await switched(observer, fixture)
    assert.equal(state.candidate.household.name, 'Original')
    assert.equal(state.assigned, 0)
    assert.equal(state.activated, 0)
    assert.equal((await load(clients[0], ada)).data.revision, 8)
    console.log('PASS: an aborted cutover leaves waiting writers and the legacy path working')
    return
  }

  assert.equal(sqlResult.error?.code, moved.code)
  inFlight.forEach(([label], index) => assertMoved(responses[index], `in-flight ${label}`))
  const state = await switched(observer, fixture)
  assert.deepEqual(state, { candidate: original, assigned: 2, activated: 1, legacy: [{ revision: 7, document: original }] })
  console.log('PASS: writes racing the cutover fail and unrelated writes succeed')

  for (const [client, user, who] of [[clients[0], ada, 'source account'], [clients[1], ben, 'account with no legacy row']]) {
    for (const table of ['budgets', 'households']) assertMoved(await load(client, user, table), `${who} loads ${table}`)
    assertMoved(await saveDraft(client, user, 7, edited), `${who} saves a late draft`)
    assertMoved(await saveDraft(client, user, 99, edited), `${who} saves a draft matching no row`)
    assertMoved(await createDraft(client, user, edited), `${who} creates a budget`)
    assertMoved(await client.from('budgets').upsert({ user_id: user, document: edited, revision: 9 }).select('revision'), `${who} upserts`)
    assertMoved(await client.from('households').delete().eq('user_id', user).select(), `${who} deletes`)
  }
  assert.deepEqual(await switched(observer, fixture), state)
  const route = await clients[1].rpc('get_household_budget_route')
  assert.equal(route.data?.kind, 'shared')
  console.log('PASS: cached and reloaded older clients get the upgrade error through the API')

  const unrelatedLoad = await load(clients[2], cy)
  assert.deepEqual(unrelatedLoad.data, { revision: 2, document: original })
  assert.equal((await saveDraft(clients[2], cy, 2, edited)).data?.revision, 3)
  console.log('PASS: an unrelated account keeps its legacy budget through the API')
}

export async function runCutoverRaces(connection, status) {
  const api = apiConfig(status)
  const options = { connectionString: connection, connectionTimeoutMillis: 5000, statement_timeout: 10000 }
  const sessions = Object.fromEntries(['holder', 'writer', 'unrelated', 'observer'].map(name => [name, new pg.Client(options)]))
  const fixtures = []
  const failures = []
  try {
    for (const client of Object.values(sessions)) {
      client.on('error', error => failures.push(error))
      await client.connect()
    }
    for (const check of [
      fixture => checkWriteBeforeCutover(sessions, fixture, true),
      fixture => checkWriteBeforeCutover(sessions, fixture, false),
      fixture => checkWritersBehindCutover(sessions, api, fixture, true),
      fixture => checkWritersBehindCutover(sessions, api, fixture, false),
    ]) {
      const fixture = { users: [randomUUID(), randomUUID(), randomUUID()] }
      fixtures.push(fixture)
      await createFixture(sessions.observer, fixture)
      await check(fixture)
      await removeFixture(sessions.observer, fixture)
      fixtures.pop()
    }
  } catch (error) {
    failures.push(error)
  } finally {
    await Promise.allSettled(['holder', 'writer', 'unrelated'].map(name => sessions[name].query('rollback')))
    for (const fixture of fixtures) {
      try { await removeFixture(sessions.observer, fixture) } catch (error) { failures.push(error) }
    }
    await Promise.allSettled(Object.values(sessions).map(client => client.end()))
  }
  if (failures.length) throw new AggregateError(failures, 'Household cutover races failed.')
}
