// Random orders of events against the server's own code, the real database and a made-up Monzo. Two adults with two devices each
// press things from lists they drew a while ago, move money by hand, and lose answers, while refreshes run. One request at a
// time takes its next step, and the seed picks which, so a seed always replays the same order.
//
//   NORTH_SEED=123 NORTH_SEQUENCES=1 npm run test:db:accounts     replays one
//
// After each: no step has had more money moved than was due, all of it is where it should be, and nothing is stuck.
import { AsyncLocalStorage } from 'node:async_hooks';
import { setImmediate as breath } from 'node:timers/promises';
import { prompt } from '../supabase/functions/_shared/catchUp.ts';
import { moveFetch, movePotToPot, moveToPot, pay, pot } from '../supabase/functions/_shared/providers/monzo/fixtures.ts';
import { monzoMover } from '../supabase/functions/_shared/providers/monzo/mover.ts';
import { databaseStore } from '../supabase/functions/_shared/store.ts';
import { handleTransfers } from '../supabase/functions/_shared/transferHandlers.ts';
import { databaseTransfers } from '../supabase/functions/_shared/transferStore.ts';
import { ORIGIN, ready, token } from './transfer-stories.mjs';

/** What is known and accepted, and so never made to happen here, and then what this can't show and other tests do or nothing does. */
export const LEFT_OUT = {
  handMoveNotListedYet: 'a move by hand after North has looked at the bank and before its call is listed, or one the bank lists late',
  recordTenMinutesLate: 'a move of North’s that the bank takes over ten minutes to list',
  finishAfterPutBack: 'finishing a half-made move whose money was since put back by hand: the page mustn’t offer it',
  budgetChangedMidList: 'the budget changing after a press doesn’t stop the rest of that list',
  realOverlap: 'two requests in the database at the same moment: everything here is one connection and is never committed',
  accountsChanging: 'a person’s own account, two accounts in a list, disconnecting, deleting, leaving, unlinking and closed pots',
  unreadableConnection: 'a bank not read for an hour, an approval that has run out and reads that are slow',
  equalAmounts: 'two steps due at the same amount',
  otherAmountMeanwhile: 'a different amount into the same pot while an earlier move there is unclear, after the budget changed: the page mustn’t offer it',
  faultsNorthLogs: 'a fault North catches and logs, unless it came from the database',
  slowWaysOn: 'something stuck for up to two hours and then free',
};
const MINUTE = 60_000, LATEST_RECORD = 9 * MINUTE;
const MAIN = 'acc_joint';
const ENDS = [[MAIN, 'pot_food'], [MAIN, 'pot_bills'], ['pot_trip', 'pot_food'], ['pot_bills', 'pot_fund'], ['pot_fund', MAIN], ['pot_food', 'pot_trip']];
const UNFINISHED = ['moving', 'confirming', 'unsure', 'failed', 'half-made'];

function seeded(seed) {
  let state = seed >>> 0;
  const next = () => {
    state = state + 0x6D2B79F5 >>> 0;
    let mixed = Math.imul(state ^ state >>> 15, state | 1);
    mixed ^= mixed + Math.imul(mixed ^ mixed >>> 7, mixed | 61);
    return ((mixed ^ mixed >>> 14) >>> 0) / 2 ** 32;
  };
  const below = count => Math.floor(next() * count);
  const hex = length => Array.from({ length }, () => below(16).toString(16)).join('');
  return { below, chance: share => next() < share, pick: list => list[below(list.length)], uuid: () => `${hex(8)}-${hex(4)}-4${hex(3)}-8${hex(3)}-${hex(12)}` };
}

/** Runs `count` sequences, from `seed` up, and returns what happened in them. Throws at the first that goes wrong. */
export async function runSequences(made, { seed, count, until = Infinity }) {
  const { bank, db, signIn } = made;
  pay(bank, MAIN, 200_000, new Date(Date.now() - 4 * 86_400_000).toISOString(), { scheme: 'bacs', merchant: null });
  for (const [id, name] of [['pot_trip', 'Trip'], ['pot_fund', 'Fund']]) {
    bank.pots.push(pot(id, MAIN, name));
    moveToPot(bank, id, 30_000, new Date(Date.now() - 3 * 86_400_000).toISOString());
  }
  const { ada, ben, ids, connectionId, link } = await ready(made);
  const bens = await signIn(ben, { code: 'code-ben' });
  await link();
  await db.query('insert into private.transfer_permissions (membership_id) values ($1) on conflict do nothing', [ben.membershipId]);
  const start = globalThis.structuredClone(bank), tally = {};
  await db.query('savepoint fresh');
  let done = 0;
  for (; done < count && Date.now() < until; done += 1) {
    await db.query('rollback to savepoint fresh');
    Object.assign(bank, globalThis.structuredClone(start));
    await db.query('update private.source_accounts set read_up_to = clock_timestamp()');
    await sequence(made, { ada, ben, ids, connections: [connectionId, bens], seed: seed + done, tally });
  }
  await db.query('rollback to savepoint fresh');
  return { done, tally };
}

async function sequence({ bank, db, deps }, { ada, ben, ids, connections, seed, tally }) {
  const { below, chance, pick, uuid } = seeded(seed);
  const trace = [], count = what => { tally[what] = (tally[what] ?? 0) + 1; };
  const note = what => { trace.push(what); };
  // Kept as well as thrown: thrown inside a request, the server would take it for a fault of the bank's.
  let wrong;
  const fail = what => { wrong ??= new Error(`${what}\n  NORTH_SEED=${seed} NORTH_SEQUENCES=1\n  ${trace.join('\n  ')}`); throw wrong; };
  const nameOf = Object.fromEntries(Object.entries(ids).map(([name, id]) => [id, name]));

  // One request at a time ----------------------------------------------------------------------------------------------
  const who = new AsyncLocalStorage(), waiting = [];
  let running = 0;
  const turn = () => {
    const actor = who.getStore();
    return actor ? new Promise(go => { if (!actor.dead) waiting.push({ actor, go }); }) : undefined;
  };
  const quiet = async () => { for (let calm = 0; calm < 4; calm = running ? 0 : calm + 1) await breath(); };
  const step = async only => {
    const ready = only ? waiting.filter(({ actor }) => actor === only) : waiting;
    if (!ready.length) return false;
    const [{ actor, go }] = waiting.splice(waiting.indexOf(pick(ready)), 1);
    if (!actor.dead) { go(); await quiet(); }
    if (wrong) throw wrong;
    return true;
  };
  const drain = async () => { for (let steps = 0; await step(); steps += 1) if (steps > 20_000) fail('stuck: a request never ends'); };
  const begin = async (name, work) => { const actor = { name }; who.run(actor, () => { work().catch(error => { if (!wrong && error.code !== '55000' && error.message !== 'The lock was lost') try { fail(`the request to ${name} broke: ${error.message}`); } catch { /* Raised at the next step. */ } }); }); await quiet(); return actor; };

  const busy = async work => { running += 1; try { return await work(); } finally { running -= 1; } };
  const database = { query: async (text, values) => {
    await turn();
    // A request that fails undoes only itself, as one with a transaction of its own does.
    return busy(async () => {
      await db.query('savepoint asked; set local role service_role');
      try {
        const answered = await db.query(text, values);
        await db.query('reset role; release savepoint asked');
        return answered;
      } catch (error) {
        await db.query('rollback to savepoint asked; release savepoint asked');
        // Losing a lock that ran out is the one thing the database is meant to object to.
        if (error.code !== '55000') fail(`the database refused: ${error.message}`);
        throw error;
      }
    });
  } };

  // The bank -----------------------------------------------------------------------------------------------------------
  const hidden = new Set(), nameless = new Set();
  let hiddenFor = 0;
  /** Time passes by everything getting older. */
  const age = async ms => {
    hiddenFor = hidden.size ? hiddenFor + ms : 0;
    if (hiddenFor > LATEST_RECORD) { hidden.clear(); hiddenFor = 0; }
    const by = `interval '${Math.round(ms)} milliseconds'`;
    await busy(() => db.query(`
      update private.transfer_halves set attempted_at = attempted_at - ${by}, answered_at = answered_at - ${by}, unclear_at = unclear_at - ${by};
      update private.pot_transfers set started_at = started_at - ${by}, pressed_at = pressed_at - ${by}, working_until = working_until - ${by};
      update private.source_accounts set read_up_to = read_up_to - ${by};
      update private.transfer_permissions set turned_on_at = turned_on_at - ${by};
      update private.connection_refresh_locks set locked_until = locked_until - ${by};
      update public.account_updates set started_at = started_at - ${by}, finished_at = finished_at - ${by}`));
  };
  const listed = () => bank.lists[MAIN];
  const before = new Set(listed().map(row => row.id)), mainBefore = bank.balances[MAIN];
  const steps = [...ENDS].sort(() => below(3) - 1).slice(0, 3 + below(3)).map(([from, to], index) => ({ from, to, pence: 1_009 + index * 211 + below(200) }));
  let others = 0;
  /** What has really happened to a step, whatever North or the bank's list says. */
  const truth = ({ from, to, pence }) => {
    let gone = 0, come = 0;
    for (const row of listed()) {
      if (before.has(row.id) || Math.abs(row.amount) !== pence) continue;
      if (row.metadata.pot_id === from) gone += Math.sign(row.amount);
      if (row.metadata.pot_id === to) come -= Math.sign(row.amount);
    }
    return { gone: from === MAIN ? come : gone, come: to === MAIN ? gone : come };
  };
  const told = given => `${given.from}→${given.to} ${given.pence}`;
  const check = () => { for (const due of steps) { const { gone, come } = truth(due); if (gone > 1 || come > 1) fail(`moved twice: ${told(due)}, out ${gone}, in ${come}`); } };

  const real = deps.provider('monzo');
  const provider = () => ({ ...real, adapter: () => {
    const reads = real.adapter(bank.accessToken);
    return { ...reads,
      balances: async (...asked) => { await turn(); return reads.balances(...asked); },
      transactions: async (...asked) => {
        await turn();
        const actor = who.getStore(), answer = await reads.transactions(...asked);
        if (actor?.sending) actor.looked = true;
        return answer.moves ? { ...answer, moves: answer.moves.filter(row => !hidden.has(row.providerId)).map(row => nameless.has(row.providerId) ? { ...row, key: undefined } : row), transactions: answer.transactions.filter(row => !hidden.has(row.providerId)) } : answer;
      } };
  } });
  const mover = () => () => async call => {
    await turn();
    const known = new Set(listed().map(row => row.id)), actor = who.getStore();
    const answer = await monzoMover({ fetch: moveFetch(bank), access: bank.accessToken })(call);
    actor.looked = false;
    if (actor.began < stopped[actor.member] && stopped[actor.member] < actor.claimed) fail('sent after a stop');
    const fresh = listed().filter(row => !known.has(row.id));
    const late = fresh.length > 0 && chance(0.3);
    if (late) for (const row of fresh) hidden.add(row.id);
    // The bank gives North's key back today, but doesn't promise to.
    const unnamed = fresh.length > 0 && chance(0.05);
    if (unnamed) for (const row of fresh) nameless.add(row.id);
    note(`  bank: ${call.direction} ${call.potProviderId} ${call.pence} …${call.key.slice(-6)} → ${answer}${fresh.length ? '' : ', nothing moved'}${late ? ', listed late' : ''}${unnamed ? ', without its key' : ''}`);
    if (unnamed) count('bank without key');
    count(`bank ${answer}${late ? ' listed late' : ''}`);
    check();
    return answer;
  };

  // The server ---------------------------------------------------------------------------------------------------------
  const store = databaseStore(database), transfers = databaseTransfers(database);
  // When each press was taken, each call allowed and each stop made.
  let tick = 0;
  const stopped = {};
  const stop = (...members) => { tick += 1; for (const { membershipId } of members) stopped[membershipId] = tick; };
  const began = async (member, taken) => { const answer = await taken; Object.assign(who.getStore() ?? {}, { began: tick += 1, member: member.membershipId }); return answer; };
  const server = { ...deps, store, provider, mover, origins: [ORIGIN],
    log: (event, outcome) => { note(`  ${event}: ${outcome}`); if (event !== 'refresh') count(`${event} ${outcome}`); },
    sleep: async ms => { await turn(); await age(ms); },
    startNext: async next => { await begin('refresh', () => prompt(server, next.connectionId)); },
    background: work => { work.catch(error => note(`background threw ${error.message}`)); },
    transfers: { ...transfers,
      tryLock: async (...given) => { const got = await transfers.tryLock(...given); if (got) who.getStore().sending = true; return got; },
      claim: async (...given) => { const claimed = await transfers.claim(...given); Object.assign(who.getStore(), { claimed: tick += 1 }, 'refused' in claimed ? { looked: false } : {}); return claimed; },
      begin: (member, ...given) => began(member, transfers.begin(member, ...given)),
      beginAgain: (member, ...given) => began(member, transfers.beginAgain(member, ...given)),
      turnOff: async (member, both) => { const off = await transfers.turnOff(member, both); if (off) stop(...both ? [ada, ben] : [member]); return off; },
      waiting: async given => { Object.assign(who.getStore() ?? {}, { sending: false, looked: false }); return transfers.waiting(given); },
    } };
  const ask = async (member, action, body = {}) => {
    const request = new globalThis.Request('https://functions.example/transfers', { method: 'POST', headers: { origin: ORIGIN, authorization: `Bearer ${token(60)}` }, body: JSON.stringify({ action, household_id: member.householdId, membership_id: member.membershipId, ...body }) });
    const answer = await (await handleTransfers(request, { ...server, user: async () => member.userId })).json();
    const said = answer.refused ?? 'ok';
    note(`  ${member === ada ? 'ada' : 'ben'} ${action}: ${said}`);
    count(`${action} ${said}`);
    return answer;
  };

  // A page -------------------------------------------------------------------------------------------------------------
  /** What a page shows: a step is offered until the bank has it, but not while a move for it is unfinished. A careless page forgets that. */
  const draw = async (member, careless = chance(0.3)) => {
    const { rows: [{ given, revision }] } = await busy(() => db.query('select private.account_rows($1, $2) as given, (select revision from public.household_budgets where household_id = $1) as revision', [member.householdId, member.membershipId]));
    const list = given.transfers.list, offers = [];
    for (const due of steps) {
      if (!careless && list.some(row => row.pence === due.pence && UNFINISHED.includes(row.state))) continue;
      const net = name => given.moves.filter(row => nameOf[row.source_pot_id] === name && Math.abs(row.pence) === due.pence).reduce((sum, row) => sum + Math.sign(row.pence), 0);
      if (due.to === MAIN ? net(due.from) < 0 : net(due.to) > 0) continue;
      // Money that has left its pot waits in the main balance.
      const offer = due.from !== MAIN && net(due.from) < 0 ? { ...due, from: MAIN } : due;
      if (!offers.some(row => row.from === offer.from && row.to === offer.to)) offers.push(offer);
    }
    // Trying again is for a move that is still the one needed: its money may have been put back where it first came from.
    const needed = row => steps.some(due => due.pence === row.pence && (due.from === MAIN || nameOf[row.from.source_id] === due.from
      || given.moves.some(move => nameOf[move.source_pot_id] === due.from && Math.abs(move.pence) === due.pence) && given.moves.filter(move => nameOf[move.source_pot_id] === due.from && Math.abs(move.pence) === due.pence).reduce((sum, move) => sum + Math.sign(move.pence), 0) < 0));
    for (const row of list) row.can_retry &&= needed(row);
    return { member, list, offers, drawn: { record: given.transfers.record, budget_revision: Number(revision) }, seen: given.transfers.seen, on: given.transfers.on_adult_ids };
  };
  const end = name => ({ kind: name === MAIN ? 'account' : 'pot', source_id: ids[name] });
  const send = ({ member, drawn, seen }, offers) => ask(member, 'send', { process: pick(['amex', 'payday']), seen, ...drawn, moves: offers.map(({ from, to, pence }) => ({ id: uuid(), from: end(from), to: end(to), pence })) });
  const act = ({ member, drawn }, action, { id }) => ask(member, action, { transfer_id: id, ...drawn });

  const byHand = () => {
    if (waiting.some(({ actor }) => actor.looked && !actor.dead)) return;
    const due = pick(steps), { from, to, pence } = due, { gone, come } = truth(due), now = new Date().toISOString();
    if (come > 0) return;
    const name = gone ? pick(['finished', 'put back']) : pick(['made', 'half made']);
    if (from === MAIN) moveToPot(bank, to, pence, now);
    else if (to === MAIN) moveToPot(bank, from, -pence, now);
    else if (gone) moveToPot(bank, name === 'finished' ? to : from, pence, now);
    else if (name === 'made') movePotToPot(bank, from, to, pence, now, `pair-${uuid()}`);
    else moveToPot(bank, from, -pence, now);
    note(`by hand, ${name}: ${told(due)}`);
    count('by hand');
    check();
  };

  const devices = [ada, ada, ben, ben].map(member => ({ member }));
  const pages = [];
  for (const { member } of devices) pages.push(await draw(member));
  const redraw = async index => { pages[index] = await draw(devices[index].member); note(`device ${index} draws: ${pages[index].offers.map(told).join(', ') || 'nothing due'}`); };
  const press = async (index, action) => {
    const page = pages[index];
    // Someone who finds it off turns it on, more often than not.
    if (!page.on.includes(page.member === ada ? 'ada' : 'ben') && chance(0.7)) await begin('turn-on', () => ask(page.member, 'turn-on'));
    if (action === 'move' || action === 'move all') {
      const offers = action === 'move' ? page.offers.length ? [pick(page.offers)] : [] : page.offers;
      if (!offers.length) return;
      note(`device ${index} ${action}: ${offers.map(told).join(', ')}`);
      await begin(action, () => send(page, offers));
    } else {
      const row = page.list.find(given => action === 'retry' ? given.can_retry : given.can_leave);
      if (!row) return;
      note(`device ${index} ${action} ${row.pence}`);
      await begin(action, () => act(page, action, row));
    }
  };
  const things = [
    [6, () => redraw(below(4))], [5, () => press(below(4), 'move')], [4, () => press(below(4), 'move all')], [5, () => press(below(4), 'retry')], [4, () => press(below(4), 'leave')],
    [3, byHand],
    [3, async () => { note('refresh'); await begin('refresh', () => prompt(server, pick(connections))); }],
    [3, async () => { const ms = pick([2_000, 8_000, 30_000, 2.5 * MINUTE, 4 * MINUTE]); note(`${ms / 1_000} s pass`); await age(ms); }],
    [4, () => { const next = pick(['lost', 'lost', 'silent', { status: 400 }, { status: 429 }, { status: 500 }, 'fine']); bank.next.push(next === 'fine' ? undefined : next); note(`next at the bank: ${JSON.stringify(next)}`); }],
    [1, () => { const path = pick(['/transactions', '/balance', '/pots']); bank.interrupt.push({ path, status: pick([429, 500]) }); note(`${path} fails once`); }],
    [1, async () => { note('budget changes'); await busy(() => db.query('update public.household_budgets set revision = revision + 1')); }],
    [1, () => { const pence = 1 + below(9); moveToPot(bank, 'pot_food', pence, new Date().toISOString(), { trigger: 'coin_jar' }); others += pence; note('a round-up'); }],
    [1, async () => { hidden.clear(); note('the bank catches up'); }],
    [2, async () => { const member = pick([ada, ben]), action = pick(['stop', 'pause', 'turn-off']); const again = chance(0.5);
      await begin(action, async () => { await ask(member, action, action === 'pause' ? { process: pick(['amex', 'payday']) } : {}); if (again) for (const adult of [ada, ben]) await ask(adult, 'turn-on'); }); }],
    [4, async () => {
      if (!waiting.some(({ actor }) => actor.sending && !actor.dead)) return;
      note('stopped part-way, and on again at once');
      const actor = await begin('stop', async () => { await ask(pick([ada, ben]), 'stop'); for (const adult of [ada, ben]) await ask(adult, 'turn-on'); });
      for (let turns = 0; turns < 200 && await step(actor); turns += 1);
    }],
    [2, async () => { const member = pick([ada, ben]); await begin('turn-on', () => ask(member, 'turn-on')); }],
    [0.5, async () => { note('stop everything, and start again'); const member = pick([ada, ben]); await begin('stop everything', async () => { await store.stopSync(member); stop(ada, ben); await store.resumeSync(member); }); }],
    [0.7, () => { if (!waiting.length) return; const { actor } = pick(waiting); actor.dead = true; note(`the request for ${actor.name} dies`); count('died'); }],
  ];
  const total = things.reduce((sum, [weight]) => sum + weight, 0);
  bank.next = [];
  for (let events = 40 + below(60); events > 0; events -= 1) {
    if (chance(0.25)) await drain();
    else for (let turns = below(14); turns > 0 && await step(); turns -= 1);
    let at = below(total * 10) / 10;
    await things.find(([weight]) => { at -= weight; return at < 0; })?.[1]();
    await quiet();
    if (chance(0.5)) await redraw(below(4));
  }

  // Everything settles, the bank answers, and people press what they are offered until nothing is left. ----------------------
  note('settling');
  await drain();
  Object.assign(bank, { next: [], interrupt: [] });
  hidden.clear();
  await db.query('delete from private.household_sync_stops');
  let left;
  for (let round = 0; round < 12; round += 1) {
    await age(11 * MINUTE);
    for (const connection of connections) { await begin('refresh', () => prompt(server, connection)); await drain(); }
    const page = await draw(ada, false), open = page.list.filter(row => UNFINISHED.includes(row.state));
    left = [...open.map(row => `${row.pence} ${row.state} ${row.reason ?? ''} retry=${row.can_retry} leave=${row.can_leave}`), ...page.offers.map(told)];
    if (!left.length && steps.every(due => truth(due).come === 1)) break;
    for (const member of [ada, ben]) await ask(member, 'turn-on');
    for (const row of open) {
      const theirs = await draw(row.adult_id === 'ada' ? ada : ben, false), now = theirs.list.find(given => given.id === row.id);
      if (now?.can_retry || now?.can_leave) await begin('settling', () => act(theirs, now.can_retry ? 'retry' : 'leave', now));
      await drain();
    }
    const again = await draw(ada, false);
    if (again.offers.length) { await begin('settling', () => send(again, again.offers)); await drain(); }
    left = [...left, 'still'];
  }
  check();
  if (wrong) throw wrong;
  if (left.length) fail(`stuck: ${left.join('; ')}`);
  for (const due of steps) { const { gone, come } = truth(due); if (gone !== 1 || come !== 1) fail(`unaccounted for: ${told(due)}, out ${gone}, in ${come}`); }
  const due = steps.reduce((sum, { from, to, pence }) => sum + (from === MAIN ? -pence : to === MAIN ? pence : 0), 0);
  if (bank.balances[MAIN] !== mainBefore + due - others) fail(`unaccounted for: the main balance is ${bank.balances[MAIN] - mainBefore - due + others} out`);
  const { rows: stored } = await db.query('select provider_id from private.bank_moves where source_account_id = $1', [ids[MAIN]]);
  const known = new Set(stored.map(row => row.provider_id));
  if (listed().some(row => row.metadata?.pot_id && !before.has(row.id) && !known.has(row.id))) fail('unaccounted for: North never read one of the bank’s moves');
  return trace;
}
