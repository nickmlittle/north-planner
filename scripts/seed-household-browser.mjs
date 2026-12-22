// A two-account household on the dedicated local stack, for rehearsing the shared budget in a browser.
// Synthetic accounts and fixtures only. The service role key stays in this process.
import console from 'node:console'
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import process from 'node:process'
import { URL, fileURLToPath } from 'node:url'
import pg from 'pg'
import { createClient } from '@supabase/supabase-js'
import { prepareLocalDatabase, root, validateLocalConnection } from './test-household-db.mjs'

const usage = `node scripts/seed-household-browser.mjs <command>
  seed [--source households] [--allow-local-reset]   reset the stack; accounts, legacy rows and backfill
  env                                                 the two variables the app needs (both are public)
  link ada|ben [--app-url http://127.0.0.1:5174]      a one-use sign-in link
  activate [--rollback]                               preflight and switch over (--rollback undoes it)
  status                                              revisions, routing and memberships
  revoke ben                                          Ada removes Ben
  rejoin ben                                          Ben returns under a new membership ID
  reopen                                              hand the budget back to the legacy table
  restore-v3                                          put the shared budget back to version 3, with every edit kept`

const people = { ada: 'ada@example.test', ben: 'ben@example.test' }
const fixture = () => JSON.parse(readFileSync(new URL('../docs/fixtures/plan-transfers-baseline.json', import.meta.url), 'utf8'))

function localStack() {
  const cli = fileURLToPath(new URL('../node_modules/.bin/supabase', import.meta.url))
  const result = spawnSync(cli, ['status', '--output', 'json'], {
    cwd: root, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: process.env.TMPDIR },
  })
  if (result.status !== 0) throw new Error('The local stack is not reachable. Check Docker is running and `docker` is on PATH, then run the seed command.')
  return JSON.parse(result.stdout)
}

function apiUrl(status) {
  const url = new URL(status.API_URL ?? '')
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || url.port !== '55431') {
    throw new Error('Only the dedicated loopback API is allowed.')
  }
  return url.origin
}

function option(args, name) {
  const index = args.indexOf(name)
  return index < 0 ? undefined : args[index + 1]
}

function loopbackApp(value) {
  const url = new URL(value)
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1') throw new Error('The app must be served on http://127.0.0.1.')
  return `${url.origin}/`
}

const admin = status => createClient(apiUrl(status), status.SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })

async function accounts(client) {
  const { rows } = await client.query('select id, email from auth.users where email = any($1::text[])', [Object.values(people)])
  const ids = Object.fromEntries(rows.map(row => [row.email.split('@')[0], row.id]))
  if (!ids.ada || !ids.ben) throw new Error('No seeded accounts. Run the seed command.')
  return ids
}

async function backfilled(client, ids) {
  const { rows: [row] } = await client.query(
    'select household_id, source_table, source_user_id from private.household_backfill_sources where source_user_id = $1', [ids.ada])
  if (!row) throw new Error('No backfilled household. Run the seed command.')
  return row
}

async function transaction(client, work, rollback = false) {
  await client.query('begin')
  try {
    const result = await work()
    await client.query(rollback ? 'rollback' : 'commit')
    return result
  } catch (error) {
    await client.query('rollback')
    throw error
  }
}

async function seed(client, status, args) {
  const source = option(args, '--source') ?? 'budgets'
  if (!['budgets', 'households'].includes(source)) throw new Error('--source is budgets or households.')
  const ids = {}
  for (const [name, email] of Object.entries(people)) {
    const { data, error } = await admin(status).auth.admin.createUser({ email, email_confirm: true })
    if (error) throw new Error(`Could not create ${email}: ${error.message}`)
    ids[name] = data.user.id
  }
  const document = fixture()
  // Ada's row is the budget to move. Ben's old copy is another one the preflight has to be told about.
  await client.query(`insert into public.${source} (user_id, document, revision) values ($1, $2, 3)`, [ids.ada, document])
  await client.query('insert into public.households (user_id, document, revision) values ($1, $2, 1)',
    [ids.ben, { ...document, household: { ...document.household, name: 'Ben’s old copy' } }])
  const { rows: [row] } = await client.query(
    "select private.backfill_household($1, $2, 3, $3, 'Europe/London') as household", [source, ids.ada, document])
  console.log(`Seeded Ada and Ben (${source}, revision 3). Backfilled household ${row.household}. Not switched over yet.`)
}

async function activate(client, args) {
  const ids = await accounts(client)
  const mapping = await backfilled(client, ids)
  const table = mapping.source_table
  const rollback = args.includes('--rollback')
  const links = JSON.stringify([{ user_id: ids.ada, adult_id: 'ada' }, { user_id: ids.ben, adult_id: 'ben' }])
  await transaction(client, async () => {
    const { rows: [source] } = await client.query(`select revision, document from public.${table} where user_id = $1`, [ids.ada])
    const { rows: copies } = await client.query(
      `select source_table, user_id, revision from (
         select 'budgets' as source_table, user_id, revision from public.budgets
         union all select 'households', user_id, revision from public.households) as copies
       where user_id = any($1::uuid[]) and not (source_table = $2 and user_id = $3)`,
      [Object.values(ids), table, ids.ada])
    const inputs = [mapping.household_id, table, ids.ada, source.revision, source.document, links, JSON.stringify(copies)]
    const call = async name => (await client.query(`select private.${name}($1, $2, $3, $4, $5, $6, $7) as result`, inputs)).rows[0].result
    const { rows: [candidate] } = await client.query('select revision from public.household_budgets where household_id = $1', [mapping.household_id])
    console.log(`Final source: ${table} revision ${source.revision}. Candidate revision ${candidate.revision}. Other copies: ${JSON.stringify(copies.map(copy => `${copy.source_table} r${copy.revision}`))}`)
    const preflight = await call('preflight_household_cutover')
    console.log(`Preflight links: ${preflight.links.map(link => `${link.email} → ${link.adult_id}`).join(', ')}`)
    await call('activate_household_budget')
  }, rollback)
  console.log(rollback ? 'Rolled back: the legacy path is still authoritative.' : 'Switched over.')
}

async function status_(client) {
  const ids = await accounts(client)
  const mapping = await backfilled(client, ids)
  const name = id => Object.keys(ids).find(key => ids[key] === id) ?? id
  const query = async (text, values = []) => (await client.query(text, values)).rows
  const household = [mapping.household_id]
  console.log(JSON.stringify({
    household: mapping.household_id,
    shared: await query('select revision from public.household_budgets where household_id = $1', household),
    activated: (await query('select 1 from private.household_persistence_activation where household_id = $1', household)).length === 1,
    assigned: (await query('select user_id from private.household_budget_assignments where household_id = $1 and active', household)).map(row => name(row.user_id)),
    memberships: (await query('select id, user_id, role, adult_id, revoked_at from public.household_memberships where household_id = $1 order by user_id, adult_id, id', household))
      .map(row => `${name(row.user_id)} ${row.role} ${row.adult_id ?? '-'} ${row.id}${row.revoked_at ? ' revoked' : ''}`),
    legacy: (await query(`select 'budgets' as t, user_id, revision from public.budgets union all select 'households', user_id, revision from public.households`))
      .map(row => `${name(row.user_id)} ${row.t} r${row.revision}`),
  }, null, 2))
}

async function revoke(client, person) {
  if (person !== 'ben') throw new Error('Only Ben can be revoked: Ada owns the household.')
  const ids = await accounts(client)
  const mapping = await backfilled(client, ids)
  const { rows: [membership] } = await client.query(
    'select id from public.household_memberships where household_id = $1 and user_id = $2 and revoked_at is null', [mapping.household_id, ids.ben])
  if (!membership) throw new Error('Ben has no active membership.')
  await transaction(client, async () => {
    await client.query("select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)",
      [ids.ada, JSON.stringify({ sub: ids.ada, role: 'authenticated' })])
    await client.query('set local role authenticated')
    await client.query('select public.revoke_household_membership($1)', [membership.id])
  })
  console.log(`Ben's membership ${membership.id} is revoked.`)
}

/** Stands in for a future invitation: there is no public way to add or revive a membership. */
async function rejoin(client, person) {
  if (person !== 'ben') throw new Error('Only Ben can rejoin.')
  const ids = await accounts(client)
  const mapping = await backfilled(client, ids)
  const id = randomUUID()
  await client.query(
    "insert into public.household_memberships (id, household_id, user_id, role, adult_id) values ($1, $2, $3, 'member', 'ben')",
    [id, mapping.household_id, ids.ben])
  console.log(`Ben rejoined as membership ${id}.`)
}

async function reopen(client) {
  const ids = await accounts(client)
  const mapping = await backfilled(client, ids)
  const { rows: [shared] } = await client.query('select revision from public.household_budgets where household_id = $1', [mapping.household_id])
  const { rows: [row] } = await client.query('select private.reopen_legacy_budget($1, $2) as result', [mapping.household_id, shared.revision])
  console.log(`Reopened the legacy budget at revision ${row.result.revision}.`)
}

/** The steps the README gives for production: read, convert, restore at the revision read. */
async function restoreV3(client) {
  const mapping = await backfilled(client, await accounts(client))
  const { rows: [shared] } = await client.query('select revision, document from public.household_budgets where household_id = $1', [mapping.household_id])
  const converted = spawnSync(process.execPath, [fileURLToPath(new URL('./budget-to-v3.mjs', import.meta.url))], { input: JSON.stringify(shared.document), encoding: 'utf8', maxBuffer: 1 << 28 })
  if (converted.status !== 0) throw new Error('The shared budget could not be written as version 3.')
  const { rows: [row] } = await client.query('select private.restore_v3_budget($1, null, $2, $3) as revision', [mapping.household_id, shared.revision, converted.stdout])
  console.log(`Restored version 3 at revision ${row.revision}.`)
}

async function main([command, ...args]) {
  const commands = ['seed', 'env', 'link', 'activate', 'status', 'revoke', 'rejoin', 'reopen', 'restore-v3']
  if (!commands.includes(command)) throw new Error(usage)
  if (command === 'seed') {
    const runnerArgs = args.filter(arg => arg === '--allow-local-reset')
    const { connection, status } = prepareLocalDatabase(runnerArgs)
    return withDatabase(connection, client => seed(client, status, args))
  }
  const status = localStack()
  const connection = validateLocalConnection(status.DB_URL ?? '')
  if (command === 'env') {
    console.log(`VITE_SUPABASE_URL=${apiUrl(status)} VITE_SUPABASE_ANON_KEY=${status.ANON_KEY}`)
    return
  }
  if (command === 'link') {
    const email = people[args[0]]
    if (!email) throw new Error('link takes ada or ben.')
    const redirectTo = loopbackApp(option(args, '--app-url') ?? 'http://127.0.0.1:5174')
    const { data, error } = await admin(status).auth.admin.generateLink({ type: 'magiclink', email, options: { redirectTo } })
    if (error) throw new Error(`Could not make a link: ${error.message}`)
    console.log(data.properties.action_link)
    return
  }
  const run = { activate: client => activate(client, args), status: status_, revoke: client => revoke(client, args[0]), rejoin: client => rejoin(client, args[0]), reopen, 'restore-v3': restoreV3 }
  return withDatabase(connection, run[command])
}

async function withDatabase(connection, work) {
  const client = new pg.Client({ connectionString: connection, connectionTimeoutMillis: 5000, statement_timeout: 10000 })
  await client.connect()
  try { await work(client) } finally { await client.end() }
}

main(process.argv.slice(2)).catch(error => { console.error(error.message); process.exitCode = 1 })
