import assert from 'node:assert/strict'
import console from 'node:console'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
import process from 'node:process'
import { URL } from 'node:url'
import pg from 'pg'
import { runnerImport } from 'vite'
import { allNamedCases, largeDocument, mutations, richDocument } from './household-validation-corpus.mjs'
import { prepareLocalDatabase, root } from './test-household-db.mjs'

async function loadDecoder() {
  const { module } = await runnerImport('/src/domain/budgetDocument.ts', { configFile: false, root, logLevel: 'error' })
  return text => {
    try { return module.decodeBudgetDocument(JSON.parse(text)) !== null } catch { return false }
  }
}

async function databaseVerdicts(client, texts) {
  const { rows } = await client.query(
    'select pg_temp.accepts(body::jsonb) as accepted from unnest($1::text[]) with ordinality as input(body, position) order by position',
    [texts],
  )
  return rows.map(row => row.accepted)
}

async function checkParity(client, accepts) {
  const fixture = name => readFileSync(new URL(`../docs/fixtures/${name}.json`, import.meta.url), 'utf8')
  const corpus = [['version 3 fixture', fixture('plan-transfers-baseline'), true], ['version 4 fixture', fixture('plan-dated-items'), true]]
  for (const [name, document, expected] of allNamedCases()) corpus.push([name, JSON.stringify(document), expected])
  for (const [name, text, expected] of corpus) assert.equal(accepts(text), expected, `The decoder's verdict on "${name}" changed.`)
  let mutated = 0
  for (const version of [3, 4]) for (const [name, document] of mutations(version)) {
    corpus.push([`version ${version}: ${name}`, JSON.stringify(document)])
    mutated++
  }

  const differences = []
  for (let start = 0; start < corpus.length; start += 500) {
    const batch = corpus.slice(start, start + 500)
    const verdicts = await databaseVerdicts(client, batch.map(row => row[1]))
    batch.forEach(([name, text], index) => {
      const expected = accepts(text)
      if (verdicts[index] !== expected) differences.push(`${name}: decoder ${expected ? 'accepts' : 'rejects'}, database disagrees`)
    })
  }
  assert.equal(differences.length, 0, `${differences.length} differences:\n${differences.slice(0, 60).join('\n')}`)
  console.log(`PASS: decoder and database agree on ${corpus.length - mutated} named and ${mutated} mutated documents`)
}

async function checkLargeDocument(client, accepts) {
  for (const [version, size] of [[3, '6,000 card rows'], [4, '6,000 card rows and 7,200 plan changes']]) {
    const text = JSON.stringify(largeDocument(version))
    assert.equal(accepts(text), true)
    const started = performance.now()
    assert.deepEqual(await databaseVerdicts(client, [text]), [true])
    const elapsed = performance.now() - started
    // A save validates the stored and the replacement documents inside the API role's 8 second limit.
    assert.ok(elapsed < 4000, `Validating ${size} took ${Math.round(elapsed)}ms.`)
    console.log(`PASS: ${size} validate in ${Math.round(elapsed)}ms`)
  }
}

async function checkRejectedSaves(client) {
  const household = randomUUID(), user = randomUUID(), membership = randomUUID()
  const original = richDocument()
  const edited = { ...original, household: { ...original.household, name: 'Edited' } }
  await client.query('begin')
  try {
    await client.query('insert into auth.users (id) values ($1)', [user])
    await client.query("insert into public.household_spaces (id, timezone) values ($1, 'UTC')", [household])
    await client.query("insert into public.household_memberships (id, household_id, user_id, role, adult_id) values ($1, $2, $3, 'owner', 'ada')",
      [membership, household, user])
    await client.query('insert into public.household_budgets (household_id, revision, document) values ($1, 7, $2)', [household, original])
    await client.query('insert into private.household_persistence_activation (household_id, activated_at) values ($1, now())', [household])

    const stored = async () => {
      await client.query('reset role')
      const { rows: [row] } = await client.query(
        `select (select to_jsonb(b) from public.household_budgets as b where household_id = $1) as current,
                (select to_jsonb(p) from private.household_prior_budgets as p where household_id = $1) as previous,
                (select jsonb_agg(to_jsonb(r) order by committed_revision) from private.household_budget_save_receipts as r
                  where household_id = $1) as receipts`, [household])
      return row
    }
    const save = async (revision, document) => {
      await client.query("select set_config('request.jwt.claim.sub', $1, true)", [user])
      await client.query('set local role authenticated')
      await client.query('savepoint attempt')
      try {
        const { rows: [row] } = await client.query('select public.save_household_budget($1, $2, $3, $4, $5) as result',
          [household, membership, revision, randomUUID(), JSON.stringify(document)])
        return row.result
      } catch (error) {
        await client.query('rollback to savepoint attempt')
        return { code: error.code, message: error.message }
      }
    }

    assert.deepEqual(await save(7, edited), { status: 'saved', revision: 8 })
    const before = await stored()
    const invalid = { code: '22023', message: 'Invalid household budget document' }
    let rejected = 0
    for (const [name, document, expected] of allNamedCases()) {
      if (expected) continue
      assert.deepEqual(await save(8, document), invalid, name)
      rejected++
    }
    assert.deepEqual(await stored(), before)
    console.log(`PASS: ${rejected} rejected saves changed no current version, prior version or receipt`)
  } finally {
    await client.query('rollback')
  }
}

try {
  const accepts = await loadDecoder()
  const { connection } = prepareLocalDatabase()
  const client = new pg.Client({ connectionString: connection, connectionTimeoutMillis: 5000, statement_timeout: 60000 })
  await client.connect()
  try {
    await client.query(`create function pg_temp.accepts(document jsonb) returns boolean language plpgsql as $$
      begin
        perform private.validate_household_budget_document(document);
        return true;
      exception when sqlstate '22023' then
        return false;
      end $$`)
    await checkParity(client, accepts)
    await checkLargeDocument(client, accepts)
    await checkRejectedSaves(client)
  } finally {
    await client.end()
  }
} catch (error) {
  console.error(error)
  process.exitCode = 1
}
