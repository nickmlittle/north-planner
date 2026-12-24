// The functions' own code against the real database, with a made-up Monzo. Each story is rolled back, except the last,
// which listens on real lines and so has to be saved. The next suite resets the stack.
import assert from 'node:assert/strict';
import console from 'node:console';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import process from 'node:process';
import { setTimeout as wait } from 'node:timers/promises';
import { URL } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import pg from 'pg';
import { carryOn, prompt } from '../supabase/functions/_shared/catchUp.ts';
import { asServer } from '../supabase/functions/_shared/database.ts';
import { approveAgain, connect, disconnect, finishSignIn, holdReturn } from '../supabase/functions/_shared/connect.ts';
import { messageArrived, takeStep } from '../supabase/functions/_shared/messages.ts';
import { PERSONAL, answer, busyMonzo, moveToPot, pay } from '../supabase/functions/_shared/providers/monzo/fixtures.ts';
import { monzoProvider } from '../supabase/functions/_shared/providers/monzo/provider.ts';
import { databaseStore } from '../supabase/functions/_shared/store.ts';
import { prepareLocalDatabase } from './test-household-db.mjs';
import { runSequences } from './transfer-sequences.mjs';
import { atOnce, stories as transferStories } from './transfer-stories.mjs';

const DAY = 86_400_000;
const daysAgo = days => new Date(Date.now() - days * DAY).toISOString();

async function story(connection, name, tell, { users = { ada: randomUUID(), ben: randomUUID() }, saved = false } = {}) {
  const db = new pg.Client({ connectionString: connection });
  await db.connect();
  await db.query('begin');
  const commit = async () => { await db.query('commit'); await db.query('begin'); };
  try {
    const rows = async (text, values) => (await db.query(text, values)).rows;
    const household = randomUUID();
    const join = async who => {
      const membershipId = randomUUID();
      await db.query('insert into public.household_memberships (id, household_id, user_id, role, adult_id) values ($1, $2, $3, $4, $5)', [membershipId, household, users[who], who === 'ben' ? 'member' : 'owner', who]);
      return { userId: users[who], householdId: household, membershipId };
    };
    if (!saved) await db.query('insert into auth.users (id) values ($1), ($2)', [users.ada, users.ben]);
    await db.query("insert into public.household_spaces (id, timezone) values ($1, 'Europe/London')", [household]);
    await db.query('insert into public.household_budgets (household_id, document, revision) values ($1, $2, 1)', [household, { version: 4, budget: { accounts: [], pots: [] } }]);
    await db.query('insert into private.household_persistence_activation (household_id, activated_at) values ($1, now())', [household]);

    const database = { async query(text, values) {
      await db.query('set local role service_role');
      const answered = await db.query(text, values);
      await db.query('reset role');
      return answered;
    } };
    const store = databaseStore(database);
    const bank = busyMonzo();
    const shift = Date.now() - Date.parse(bank.now);
    const older = by => { for (const list of Object.values(bank.lists)) for (const row of list) { row.created = new Date(Date.parse(row.created) + by).toISOString(); if (row.settled) row.settled = row.created; } };
    older(shift);
    const now = () => new Date();
    const callWith = access => { const ask = answer(bank, () => access ?? ''); return (...sent) => { bank.now = now().toISOString(); return ask(...sent); }; };
    const provider = monzoProvider({ clientId: 'client-north', returnAddress: 'https://functions.example/return', now, callWith });
    const chained = [];
    const logged = [];
    const deps = { store, now, provider: () => provider, random: () => randomUUID(), sleep: async () => {}, webhookAddress: key => `https://functions.example/accounts-open/webhook/${key}`, log: (event, outcome) => { logged.push(`${event} ${outcome}`); }, startNext: async step => { chained.push(step); } };
    const comeBack = ({ address }, code) => holdReturn(deps, { state: new URL(address).searchParams.get('state'), code });
    const signIn = async (member, { code = 'code-ada', again } = {}) => {
      bank.approvedAt = now().toISOString();
      const asked = again ? await approveAgain(deps, member, again) : await connect(deps, member, 'monzo');
      assert.ok('address' in asked, `sign-in refused: ${asked.refused}`);
      const { connectionId } = await finishSignIn(deps, member, await comeBack(asked, code));
      assert.ok(connectionId, 'the return was refused');
      await carryOn(deps, { connectionId });
      for (let step = 0; chained.length && step < 50; step += 1) await takeStep(deps, chained.shift());
      assert.equal((await store.readConnection(connectionId)).state, 'active', logged.join(', '));
      return connectionId;
    };
    const stored = async id => (await rows('select 1 from private.bank_transactions where provider_id = $1', [id])).length === 1;
    const fed = async id => (await store.fedAccounts(id)).length;
    const leave = member => db.query('update public.household_memberships set revoked_at = clock_timestamp() where id = $1', [member.membershipId]);
    await tell({ commit, rows, db, database, bank, deps, store, join, leave, signIn, comeBack, stored, fed, older, logged });
    console.log(`PASS: ${name}`);
  } finally {
    await db.query('rollback');
    await db.end();
  }
}

const { connection, status } = prepareLocalDatabase(process.argv.slice(2));

await story(connection, 'a first connection stores every account, and a second refresh adds nothing', async ({ rows, bank, deps, join, signIn, fed }) => {
  const id = await signIn(await join('ada'));
  assert.equal(await fed(id), 2);
  const counted = () => rows('select (select count(*) from private.bank_transactions) as transactions, (select count(*) from private.bank_moves) as moves, (select sum(unexplained_pence) from private.source_pots) as unexplained');
  const before = await counted();
  assert.equal(before[0].unexplained, '0');
  assert.ok(bank.calls.length);
  assert.equal(await prompt(deps, id), 'good');
  assert.deepEqual(await counted(), before);
});

await story(connection, 'an adult who leaves and comes back feeds their accounts again at once', async ({ bank, deps, join, leave, signIn, stored, fed, store }) => {
  const first = await join('ada');
  const old = await signIn(first);
  await leave(first);
  assert.equal((await store.readConnection(old)).state, 'ended');
  const id = await signIn(await join('ada'));
  assert.equal(await fed(id), 2);
  const move = moveToPot(bank, 'pot_bills', 1_111, daysAgo(0.001));
  assert.equal(await prompt(deps, id), 'good');
  assert.ok(await stored(move.id));
});

await story(connection, 'the other adult’s connection takes over a joint account when its feeder leaves', async ({ rows, bank, deps, join, leave, signIn, stored, fed }) => {
  const ada = await join('ada');
  const ben = await join('ben');
  await signIn(ada);
  const all = bank.accounts;
  bank.accounts = all.filter(row => row.type === 'uk_retail_joint');
  // While Ada's connection feeds it, Ben's leaves it alone.
  const id = await signIn(ben, { code: 'code-ben' });
  assert.equal(await fed(id), 0);
  await leave(ada);
  const move = moveToPot(bank, 'pot_bills', 1_111, daysAgo(0.001));
  assert.equal(await prompt(deps, id), 'good');
  assert.equal(await fed(id), 1);
  assert.ok(await stored(move.id));
  assert.equal((await rows('select 1 from private.source_accounts where joint')).length, 1);
});

await story(connection, 'connecting again after 200 days reads the whole gap while the window is open', async ({ db, bank, deps, join, signIn, stored, older }) => {
  const ada = await join('ada');
  const old = await signIn(ada);
  await db.query("update private.source_accounts set read_up_to = read_up_to - interval '200 days'");
  await db.query("update private.bank_transactions set at = at - interval '200 days'");
  await db.query("update private.bank_moves set at = at - interval '200 days'");
  older(-200 * DAY);
  await disconnect(deps, ada, old, false);
  const missed = pay(bank, PERSONAL, -3_210, daysAgo(150));
  await signIn(ada);
  assert.ok(await stored(missed.id));
});

await story(connection, 'a sign-in is finished only by the adult who started it, once', async ({ rows, bank, deps, join, comeBack }) => {
  const ada = await join('ada');
  const ben = await join('ben');
  const kept = async () => (await rows('select (select count(*) from private.account_connection_secrets where access_secret_id is not null or code_secret_id is not null) as held, (select count(*) from vault.secrets) as secrets'))[0];
  const none = await kept();
  assert.equal(none.held, '0');
  const taken = await comeBack(await connect(deps, ada, 'monzo'), 'code-ada');
  assert.equal((await kept()).held, '1');
  assert.deepEqual(await finishSignIn(deps, ben, taken), { refused: 'unavailable' });
  assert.deepEqual(await finishSignIn(deps, ada, taken), { refused: 'unavailable' });
  assert.deepEqual(await kept(), none);
  assert.equal(bank.tokensIssued, 0);
  const ticket = await comeBack(await connect(deps, ada, 'monzo'), 'code-ada');
  assert.ok('connectionId' in await finishSignIn(deps, ada, ticket));
  assert.deepEqual(await finishSignIn(deps, ada, ticket), { refused: 'unavailable' });
  assert.equal(bank.tokensIssued, 1);
});

await story(connection, 'one adult’s bank is never attached to the other', async ({ rows, deps, join, signIn, comeBack }) => {
  await signIn(await join('ada'));
  const ben = await join('ben');
  assert.deepEqual(await finishSignIn(deps, ben, await comeBack(await connect(deps, ben, 'monzo'), 'code-ada')), { refused: 'other-sign-in' });
  assert.equal((await rows('select 1 from private.account_connection_secrets where access_secret_id is not null')).length, 1);
});

await story(connection, 'North’s webhooks are registered once, repaired, and gone after disconnecting', async ({ bank, deps, store, join, signIn }) => {
  const ada = await join('ada');
  const id = await signIn(ada);
  const { key, due } = await store.readWebhooks(id);
  assert.equal(due, false);
  const accounts = () => bank.webhooks.filter(row => row.url.endsWith(`/${key}`)).map(row => row.account_id).sort();
  assert.deepEqual(accounts(), ['acc_ada', 'acc_joint']);
  await signIn(ada, { again: id });
  assert.equal(bank.webhooks.length, 2, 'signing in again added more');
  bank.webhooks.pop();
  await store.setWebhooksDue(id, true);
  assert.equal(await prompt(deps, id), 'good');
  assert.equal(bank.webhooks.length, 2);
  await disconnect(deps, ada, id, true);
  assert.deepEqual(bank.webhooks, []);
});

for (const [name, tell] of transferStories) await story(connection, name, tell);

// The same few each time, which between them meet the ways a move was once sent twice. A longer run takes a new seed.
const { NORTH_SEED: seed = '2000', NORTH_SEQUENCES: count = '20' } = process.env;
await story(connection, `random orders of events, ${count} from seed ${seed}, move no step twice and leave nothing stuck`, async made => {
  const { tally } = await runSequences(made, { seed: Number(seed), count: Number(count) });
  if (Number(count) >= 20) for (const met of ['bank no-answer', 'bank accepted listed late', 'bank without key', 'by hand', 'transfer changed', 'send changed', 'retry ok', 'leave ok', 'stop ok', 'transfer turned-off']) assert.ok(tally[met], `never met: ${met}`);
});

const people = {};
const line = settings => createClient(status.API_URL, settings.key, { auth: { persistSession: false, autoRefreshToken: false } });
const admin = line({ key: status.SERVICE_ROLE_KEY });
for (const name of ['ada', 'ben', 'cal', 'dot', 'eve']) {
  const account = { email: `${name}@example.test`, password: randomUUID() };
  const { data, error } = await admin.auth.admin.createUser({ ...account, email_confirm: true });
  if (error) throw new Error(`Could not create ${name}: ${error.message}`);
  const client = line({ key: status.ANON_KEY });
  await client.auth.signInWithPassword(account);
  people[name] = { id: data.user.id, client };
}
const until = async (what, done) => {
  for (let tries = 0; tries < 600; tries += 1) { if (done()) return; await wait(50); }
  assert.fail(`waited too long for ${what}`);
};
/** Joins a member's line and notes what is heard there. */
const listen = async (client, membershipId) => {
  const heard = { messages: [], status: '', ready: false };
  await client.realtime.setAuth();
  client.channel(`bank:${membershipId}`, { config: { private: true, broadcast: { replication_ready: true } } })
    .on('broadcast', { event: 'changed' }, ({ payload }) => { heard.messages.push({ payload, at: performance.now() }); })
    .on('system', {}, ({ status: said }) => { heard.ready = said === 'ok'; })
    .subscribe((said, error) => {
      if (said === 'SUBSCRIBED') heard.status = 'joined';
      // Anything else, such as the stack still starting, is tried again by the library.
      else if (error?.message.startsWith('Unauthorized')) heard.status = 'refused';
    });
  await until('an answer about the line', () => heard.status);
  if (heard.status === 'joined') await until('the line to be ready', () => heard.ready);
  return heard;
};

try {
  await story(connection, 'a refresh reaches the household’s open lines at once, and nobody else’s', async ({ commit, rows, bank, deps, join, leave, signIn }) => {
    const ada = await join('ada');
    const ben = await join('ben');
    const id = await signIn(ada);
    await commit();
    assert.equal((await listen(line({ key: status.ANON_KEY }), ada.membershipId)).status, 'refused', 'someone signed out was let in');
    assert.equal((await listen(people.cal.client, ada.membershipId)).status, 'refused', 'an outsider was let in');
    const adaHeard = await listen(people.ada.client, ada.membershipId);
    const benHeard = await listen(people.ben.client, ben.membershipId);
    assert.deepEqual([adaHeard.status, benHeard.status], ['joined', 'joined']);

    moveToPot(bank, 'pot_bills', 1_111, daysAgo(0.001));
    const began = performance.now();
    assert.equal(await prompt(deps, id), 'good');
    await commit();
    await until('both adults to hear', () => adaHeard.messages.length && benHeard.messages.length);
    console.log(`  heard ${Math.round(Math.max(adaHeard.messages[0].at, benHeard.messages[0].at) - began)} ms after the refresh began`);
    assert.deepEqual(Object.keys(adaHeard.messages[0].payload), ['id']);

    // A burst on lines of their own, as separate requests are: one of them waits, and one refresh answers them all.
    const { key } = await deps.store.readWebhooks(id);
    await commit();
    const pool = new pg.Pool({ connectionString: connection, max: 10 });
    try {
      const made = async () => Number((await rows('select count(*) from public.account_updates where connection_id = $1', [id]))[0].count);
      const before = await made();
      const waits = [];
      const each = { ...deps, store: databaseStore(asServer(pool)), sleep: async ms => { waits.push(ms); await wait(ms); } };
      await Promise.all(Array.from({ length: 10 }, () => messageArrived(each, key)));
      assert.equal(waits.length, 1);
      assert.equal(await made(), before + 1);
    } finally {
      await pool.end();
    }

    // Ben is removed with his line still open. The same again tells nobody; a new move tells Ada alone.
    await leave(ben);
    await commit();
    assert.equal(await prompt(deps, id), 'good');
    await commit();
    await wait(1_000);
    assert.equal(adaHeard.messages.length, 1);
    moveToPot(bank, 'pot_bills', 2_222, daysAgo(0.0005));
    assert.equal(await prompt(deps, id), 'good');
    await commit();
    await until('Ada to hear again', () => adaHeard.messages.length === 2);
    await wait(1_000);
    assert.equal(benHeard.messages.length, 1, 'a removed adult heard something');
    await people.ben.client.removeAllChannels();
    assert.equal((await listen(people.ben.client, ben.membershipId)).status, 'refused', 'a removed adult was let in again');
  }, { users: { ada: people.ada.id, ben: people.ben.id }, saved: true });

  // The next story runs beside the rows this one saved. A vacuum, which would otherwise run when it likes, puts its own
  // rows ahead of them, so a lookup that reads another household's by mistake fails every time.
  const tidy = new pg.Client({ connectionString: connection });
  await tidy.connect();
  try { await tidy.query('vacuum'); } finally { await tidy.end(); }

  const [name, tell] = atOnce;
  await story(connection, name, async made => {
    const server = new pg.Pool({ connectionString: connection, max: 10 }), pool = new pg.Pool({ connectionString: connection, max: 2 });
    const apart = async () => {
      await made.commit();
      const database = asServer(server);
      return { database, db: pool, rows: async (text, values) => (await pool.query(text, values)).rows, deps: { ...made.deps, store: databaseStore(database) } };
    };
    try { await tell({ ...made, apart }); } finally { await Promise.all([server.end(), pool.end()]); }
  }, { users: { ada: people.dot.id, ben: people.eve.id }, saved: true });
} finally {
  await Promise.all([admin, ...Object.values(people).map(person => person.client)].map(client => client.removeAllChannels()));
}
process.exit(0);
