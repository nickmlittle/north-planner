// Moves North makes, through the functions' own code and the real database, with a made-up Monzo that can fail.
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { moveFetch, moveToPot, pay, spendFromPot } from '../supabase/functions/_shared/providers/monzo/fixtures.ts';
import { monzoMover } from '../supabase/functions/_shared/providers/monzo/mover.ts';
import { databaseTransfers } from '../supabase/functions/_shared/transferStore.ts';
import { handleTransfers } from '../supabase/functions/_shared/transferHandlers.ts';
import { prompt } from '../supabase/functions/_shared/catchUp.ts';
import { disconnect } from '../supabase/functions/_shared/connect.ts';

export const ORIGIN = 'https://north.example';
export const token = secondsAgo => `made.${Buffer.from(JSON.stringify({ amr: [{ method: 'oauth', timestamp: Math.floor(Date.now() / 1_000) - secondsAgo }] })).toString('base64url')}.up`;

/** Leaves out of the joint account's list whatever happens from now on, until what it returns is called. */
function hold(bank) {
  const lists = bank.lists, shown = lists.acc_joint;
  let late = shown;
  bank.lists = new Proxy(lists, {
    get: (from, name) => name === 'acc_joint' ? shown : from[name],
    set: (from, name, value) => { if (name === 'acc_joint') late = [...late, ...value.filter(row => !shown.includes(row))]; else from[name] = value; return true; },
  });
  return () => { lists.acc_joint = late; bank.lists = lists; };
}

/** Ada connected, every pot linked, and moving money turned on. */
export async function ready({ rows, db, bank, deps, join, signIn, database, apart }) {
  const ada = await join('ada'), ben = await join('ben');
  // One person's bank belongs to one adult, and an earlier saved story has Ada's.
  const connectionId = await signIn(ada, apart ? { code: 'code-ben' } : {});
  // On connections of their own from here, when a story is about requests made at once.
  if (apart) ({ rows, db, deps, database } = await apart());
  const ids = {};
  // Again after a new sign-in, which finds everything afresh.
  // This household's only: a saved story leaves its own pots behind, under the same names.
  const link = async () => {
    await db.query("update private.source_pots set north_pot_id = name, counts_from = now() - interval '1 day' where source_account_id in (select id from private.source_accounts where household_id = $1)", [ada.householdId]);
    await db.query("update private.source_accounts set north_account_id = id::text, counts_from = now() - interval '1 day' where household_id = $1", [ada.householdId]);
    Object.assign(ids, Object.fromEntries((await rows('select map.provider_pot_id as name, map.source_pot_id as id from private.source_pot_connections as map join private.source_pots as pot on pot.id = map.source_pot_id join private.source_accounts as account on account.id = pot.source_account_id where account.household_id = $1 union all select map.provider_account_id, map.source_account_id from private.source_account_connections as map join private.source_accounts as account on account.id = map.source_account_id where account.household_id = $1', [ada.householdId])).map(row => [row.name, row.id])));
  };
  await link();
  // Waiting makes everything older, so a story takes no time.
  const age = ms => db.query("update private.transfer_halves set attempted_at = attempted_at - $1 * interval '1 millisecond', answered_at = answered_at - $1 * interval '1 millisecond', unclear_at = unclear_at - $1 * interval '1 millisecond'", [ms]);
  const work = [];
  // What a press began waits for `settle`, so a story can change something in between.
  // Several presses at once each have a gate, and all of them open together.
  let gate;
  const gates = [], open = () => { for (const pass of gates.splice(0)) pass(); };
  const transfers = databaseTransfers(database), tryLock = async (...given) => { await gate; return transfers.tryLock(...given); };
  const moving = { ...deps, transfers: { ...transfers, tryLock }, mover: () => access => monzoMover({ fetch: moveFetch(bank), access }), sleep: age, origins: [ORIGIN], background: promise => { work.push(promise); } };
  // A retry says what it was drawn from, as a page does.
  const ask = async (member, action, given = {}, signedIn = 60) => {
    const body = action === 'retry' ? { record: (await see(member)).transfers.record, budget_revision: 1, ...given } : given;
    const request = new globalThis.Request('https://functions.example/transfers', { method: 'POST', headers: { origin: ORIGIN, authorization: `Bearer ${token(signedIn)}` }, body: JSON.stringify({ action, household_id: member.householdId, membership_id: member.membershipId, ...body }) });
    return (await handleTransfers(request, { ...moving, user: async () => member.userId })).json();
  };
  const settle = async () => { open(); while (work.length) await work.shift(); };
  const see = async member => (await rows('select private.account_rows($1, $2) as given', [member.householdId, member.membershipId]))[0].given;
  const end = name => ({ kind: name.startsWith('acc') ? 'account' : 'pot', source_id: ids[name] });
  const move = (from, to, pence, id = randomUUID()) => ({ id, from: end(from), to: end(to), pence });
  const press = async (member, moves, more = {}) => {
    const { seen, record } = (await see(member)).transfers;
    const body = { process: 'amex', seen, record, budget_revision: 1, moves, ...more };
    gate = new Promise(resolve => { gates.push(resolve); });
    const answer = await ask(member, 'send', body);
    if (!answer.started) open();
    return answer;
  };
  const send = async (member, moves, more) => { const answer = await press(member, moves, more); await settle(); return answer; };
  const states = async (member = ada) => (await see(member)).transfers.list.map(row => row.reason ? `${row.state} ${row.reason}` : row.state);
  const put = () => bank.calls.filter(call => call.method === 'PUT');
  const held = name => bank.pots.find(row => row.id === name).balance;
  assert.deepEqual(await ask(ada, 'turn-on'), { on: true });
  bank.next = [];
  return { ada, ben, connectionId, rows, db, deps, ids, link, age, ask, press, send, settle, see, states, move, put, held, moving };
}

export const stories = [
  ['a move from one pot to another is made once, found by its keys and joined', async made => {
    const { bank, rows } = made;
    const { ada, ben, ask, send, see, states, move, put, held } = await ready(made);
    const [bills, food, main] = [held('pot_bills'), held('pot_food'), bank.balances.acc_joint];
    const one = move('pot_bills', 'pot_food', 2_500);
    assert.deepEqual(await send(ada, [one]), { started: true });
    assert.deepEqual(await states(), ['done']);
    assert.deepEqual([held('pot_bills'), held('pot_food'), bank.balances.acc_joint], [bills - 2_500, food + 2_500, main]);
    assert.deepEqual(put().map(call => [call.path, call.form]), [
      ['/pots/pot_bills/withdraw', { destination_account_id: 'acc_joint', amount: '2500', dedupe_id: `north-${one.id}-1` }],
      ['/pots/pot_food/deposit', { source_account_id: 'acc_joint', amount: '2500', dedupe_id: `north-${one.id}-2` }],
    ]);
    const { transfers, moves } = await see(ben);
    assert.deepEqual(transfers.on_adult_ids, ['ada']);
    assert.deepEqual([transfers.per_move_pence, transfers.per_day_pence, transfers.used_today_pence], [1_000_000, 5_000_000, 0]);
    const shown = transfers.list[0];
    assert.deepEqual([shown.adult_id, shown.can_retry, shown.can_leave, shown.bank_moves.length], ['ada', false, false, 2]);
    const theirs = moves.filter(row => shown.bank_moves.some(known => known.provider_id === row.provider_id));
    assert.deepEqual(theirs.map(row => [row.pence, row.pair_id]).sort((a, b) => a[0] - b[0]), [[-2_500, `north-${one.id}`], [2_500, `north-${one.id}`]]);
    assert.equal((await see(ada)).transfers.used_today_pence, 2_500);

    // The same press again, as after a lost answer, and with something changed.
    assert.deepEqual(await send(ada, [one], { seen: 0 }), { started: true });
    assert.deepEqual(await send(ada, [{ ...one, pence: 2_600 }]), { refused: 'invalid' });
    assert.equal(put().length, 2);
    // Reading it again keeps the two joined.
    assert.equal((await ask(ada, 'retry', { transfer_id: one.id })).refused, 'not-yet');
    assert.equal((await rows("select 1 from private.bank_moves where pair_id = $1", [`north-${one.id}`])).length, 2);
  }],

  ['a list of payday moves is made in order, and one with too little money doesn’t hold up the rest', async made => {
    const { bank } = made;
    const { ada, send, states, move, put, held } = await ready(made);
    const before = held('pot_holiday'), room = bank.balances.acc_ada;
    assert.ok(room > 10_000);
    pay(bank, 'acc_ada', 10_000 - room, new Date().toISOString());
    assert.deepEqual(await send(ada, [move('acc_ada', 'pot_holiday', 6_000), move('acc_ada', 'pot_lunch', 5_000), move('pot_holiday', 'acc_ada', 1_000)], { process: 'payday' }), { started: true });
    assert.deepEqual(await states(), ['done', 'not-moved too-little-money', 'done']);
    assert.equal(put().length, 2);
    assert.equal(held('pot_holiday'), before + 5_000);
  }],

  ['a protected pot is refused, the rest carries on, and it can be tried again or left', async made => {
    const { bank } = made;
    const { ada, ben, ask, send, settle, see, states, move, put } = await ready(made);
    bank.pots.find(row => row.id === 'pot_bills').protected = true;
    const stuck = move('pot_bills', 'pot_food', 1_000), another = move('pot_bills', 'pot_food', 1_000);
    await send(ada, [stuck, move('acc_joint', 'pot_food', 700)]);
    assert.deepEqual(await states(), ['failed bank-refused', 'done']);
    assert.deepEqual(await send(ada, [another]), { refused: 'already-moving', id: another.id });
    assert.deepEqual(await ask(ben, 'retry', { transfer_id: stuck.id }), { refused: 'unavailable' });
    assert.deepEqual(await ask(ada, 'retry', { transfer_id: stuck.id }), { started: true });
    await settle();
    assert.deepEqual(await states(), ['failed bank-refused', 'done']);
    assert.deepEqual(put().filter(call => call.path.endsWith('withdraw')).map(call => call.form.dedupe_id), [`north-${stuck.id}-1`, `north-${stuck.id}-1`]);
    assert.equal((await see(ada)).transfers.used_today_pence, 1_700);
    assert.deepEqual(await ask(ben, 'leave', { transfer_id: stuck.id }), { left: true });
    assert.deepEqual(await states(), ['left', 'done']);
    assert.equal((await see(ada)).transfers.used_today_pence, 700);
    bank.pots.find(row => row.id === 'pot_bills').protected = false;
    await send(ada, [another]);
    assert.deepEqual(await states(), ['left', 'done', 'done']);
  }],

  ['a move whose answer was lost is found in the bank’s record, and finished without being made twice', async made => {
    const { bank } = made;
    const { ada, ask, send, settle, states, move, put, held } = await ready(made);
    const [bills, food] = [held('pot_bills'), held('pot_food')], lost = move('pot_bills', 'pot_food', 2_000);
    bank.next = ['lost'];
    await send(ada, [lost, move('acc_joint', 'pot_food', 300)]);
    // The first half did happen, and nothing after an unclear answer was sent.
    assert.deepEqual(await states(), ['half-made no-answer', 'not-moved not-reached']);
    assert.equal(put().length, 1);
    assert.deepEqual(await ask(ada, 'retry', { transfer_id: lost.id }), { started: true });
    await settle();
    assert.deepEqual(await states(), ['done', 'not-moved not-reached']);
    assert.deepEqual(put().map(call => call.form.dedupe_id), [`north-${lost.id}-1`, `north-${lost.id}-2`]);
    assert.deepEqual([held('pot_bills'), held('pot_food')], [bills - 2_000, food + 2_000]);
  }],

  ['a move that never reached the bank stays unsure until the record is read past it, and is then retried with its key', async made => {
    const { bank, deps, rows } = made;
    const { ada, connectionId, ask, press, send, settle, see, states, move, put, moving, age } = await ready(made);
    const one = move('acc_joint', 'pot_food', 900), other = move('acc_joint', 'pot_food', 900);
    bank.next = ['silent'];
    moving.sleep = async () => {};
    await press(ada, [one]);
    await settle();
    assert.deepEqual(await states(), ['unsure no-answer']);
    assert.equal((await see(ada)).transfers.used_today_pence, 900);
    assert.deepEqual(await send(ada, [other]), { refused: 'already-moving', id: other.id });
    assert.deepEqual(await ask(ada, 'retry', { transfer_id: one.id }), { refused: 'not-yet' });
    assert.deepEqual(await ask(ada, 'leave', { transfer_id: one.id }), { refused: 'not-yet' });
    // Read again ten seconds on: enough to retry with the same key, and not to give it up for a new one.
    await age(10_000);
    assert.equal(await prompt(deps, connectionId), 'good');
    assert.deepEqual(await states(), ['failed no-answer']);
    assert.deepEqual(await ask(ada, 'leave', { transfer_id: one.id }), { refused: 'not-yet' });
    assert.deepEqual(await ask(ada, 'retry', { transfer_id: one.id }), { started: true });
    await settle();
    await prompt(deps, connectionId);
    assert.deepEqual(await states(), ['done']);
    assert.equal(new Set(put().map(call => call.form.dedupe_id)).size, 1);
    assert.equal((await rows('select 1 from private.bank_moves where pence = 900')).length, 1);
  }],

  ['a yes the bank’s record doesn’t show yet isn’t done', async made => {
    const { bank, deps } = made;
    const { ada, connectionId, press, settle, states, move, moving } = await ready(made);
    moving.sleep = async () => {};
    await press(ada, [move('acc_joint', 'pot_food', 900)]);
    const show = hold(bank);
    await settle();
    assert.deepEqual(await states(), ['confirming']);
    show();
    assert.equal(await prompt(deps, connectionId), 'good');
    assert.deepEqual(await states(), ['done']);
  }],

  ['a try that may have happened keeps a new key waiting ten minutes, however a retry is answered', async made => {
    const { bank, deps } = made;
    const { ada, connectionId, age, ask, press, settle, see, states, move, moving, held, put } = await ready(made);
    for (const status of [400, 429]) {
      const one = move('pot_bills', 'acc_joint', 2_000), before = held('pot_bills'), calls = put().length;
      const { sleep } = moving;
      moving.sleep = async () => {};
      // It happens, its answer is lost, and the bank's list is late to show it.
      bank.next = ['lost'];
      await press(ada, [one]);
      const show = hold(bank);
      await settle();
      await age(8_000);
      await prompt(deps, connectionId);
      assert.equal((await states()).at(-1), 'failed no-answer');
      assert.equal((await see(ada)).transfers.list.at(-1).can_leave, false);
      bank.next = [{ status }];
      assert.deepEqual(await ask(ada, 'retry', { transfer_id: one.id }), { started: true });
      await settle();
      await age(7_000);
      await prompt(deps, connectionId);
      assert.equal((await states()).at(-1), 'failed bank-refused');
      assert.deepEqual(await ask(ada, 'leave', { transfer_id: one.id }), { refused: 'not-yet' });
      await age(9 * 60_000);
      assert.deepEqual(await ask(ada, 'leave', { transfer_id: one.id }), { refused: 'not-yet' });
      show();
      await prompt(deps, connectionId);
      assert.equal((await states()).at(-1), 'done');
      assert.deepEqual([held('pot_bills'), put().length], [before - 2_000, calls + 2]);
      moving.sleep = sleep;
    }
  }],

  ['a yes is believed for two minutes, and a refresh asked for meanwhile is made', async made => {
    const { bank, deps, rows } = made;
    const { ada, ids, connectionId, age, press, send, settle, states, move, moving } = await ready(made);
    await press(ada, [move('acc_joint', 'pot_food', 900)]);
    const { sleep } = moving;
    moving.sleep = async () => {};
    const show = hold(bank);
    await settle();
    await age(90_000);
    await prompt(deps, connectionId);
    assert.deepEqual(await states(), ['confirming']);
    await age(40_000);
    await prompt(deps, connectionId);
    assert.deepEqual(await states(), ['failed']);
    show();
    await prompt(deps, connectionId);
    assert.deepEqual(await states(), ['done']);

    // Asked for while a list that sends nothing holds the connection.
    const updates = async () => Number((await rows('select count(*) from public.account_updates'))[0].count);
    const before = await updates();
    const { claim } = moving.transfers;
    moving.transfers.claim = async (...given) => { assert.equal(await prompt(deps, connectionId), 'busy'); await made.db.query('update private.source_pots set north_pot_id = null, counts_from = null where id = $1', [ids.pot_food]); return claim(...given); };
    await send(ada, [move('acc_joint', 'pot_food', 100)]);
    assert.equal((await states()).at(-1), 'not-moved not-linked');
    assert.equal(await updates(), before + 1);
    moving.sleep = sleep;
  }],

  ['a refused second half leaves the money in the main balance, stops the list, and can be finished', async made => {
    const { bank } = made;
    const { ada, ask, send, settle, see, states, move, held, put } = await ready(made);
    const [food, main] = [held('pot_food'), bank.balances.acc_joint], one = move('pot_bills', 'pot_food', 1_500);
    // The first answer is the withdrawal's own.
    const fail = bank.pots.find(row => row.id === 'pot_food');
    fail.current_account_id = 'acc_elsewhere';
    const listed = bank.pots;
    await send(ada, [one, move('acc_joint', 'pot_bills', 200)]).finally(() => { bank.pots = listed; });
    fail.current_account_id = 'acc_joint';
    assert.deepEqual(await states(), ['half-made bank-refused', 'not-moved not-reached']);
    assert.deepEqual([held('pot_food'), bank.balances.acc_joint], [food, main + 1_500]);
    const [shown] = (await see(ada)).transfers.list;
    assert.deepEqual([shown.can_retry, shown.can_leave, shown.bank_moves.length], [true, true, 1]);
    await prompt(made.deps, (await see(ada)).connections[0].id);
    assert.deepEqual(await ask(ada, 'retry', { transfer_id: one.id }), { started: true });
    await settle();
    assert.deepEqual(await states(), ['done', 'not-moved not-reached']);
    assert.deepEqual([held('pot_food'), bank.balances.acc_joint], [food + 1_500, main]);
    assert.equal(put().filter(call => call.path.endsWith('withdraw')).length, 1);
  }],

  ['stopped by the other adult between two halves, it waits half-made and is finished once it’s on again', async made => {
    const { ada, ben, ask, press, settle, see, states, move, moving, put, held } = await ready(made);
    const one = move('pot_bills', 'pot_food', 1_500), mover = moving.mover, food = held('pot_food');
    moving.mover = name => access => async call => { const answer = await mover(name)(access)(call); moving.mover = mover; if (call.direction === 'withdraw') assert.deepEqual(await ask(ben, 'stop'), { stopped: true }); return answer; };
    await press(ada, [one, move('acc_joint', 'pot_bills', 200)]);
    await settle();
    assert.deepEqual(await states(), ['half-made turned-off', 'not-moved turned-off']);
    assert.deepEqual((await see(ada)).transfers.on_adult_ids, []);
    assert.deepEqual(await ask(ada, 'retry', { transfer_id: one.id }), { refused: 'off' });
    assert.deepEqual(await ask(ada, 'turn-on', {}, 601), { refused: 'sign-in-again' });
    assert.deepEqual(await ask(ada, 'turn-on', {}, 599), { on: true });
    assert.deepEqual(await ask(ada, 'retry', { transfer_id: one.id }), { started: true });
    await settle();
    assert.deepEqual(await states(), ['done', 'not-moved turned-off']);
    assert.deepEqual([put().length, held('pot_food')], [2, food + 1_500]);
  }],

  ['paused by the other adult, the move being made finishes and the rest don’t start, with it still on', async made => {
    const { ada, ben, ask, press, settle, see, states, move, moving, put, send } = await ready(made);
    const mover = moving.mover;
    moving.mover = name => access => async call => { const answer = await mover(name)(access)(call); if (call.direction === 'withdraw') { assert.deepEqual(await ask(ben, 'pause', { process: 'payday' }), { paused: true }); if (call.pence === 1_500) assert.deepEqual(await ask(ben, 'pause', { process: 'amex' }), { paused: true }); } return answer; };
    await press(ada, [move('pot_bills', 'pot_food', 1_400), move('pot_food', 'pot_bills', 1_500), move('acc_joint', 'pot_bills', 200), move('acc_joint', 'pot_food', 200)]);
    await settle();
    // A pause for payday leaves an Amex list alone.
    assert.deepEqual(await states(), ['done', 'done', 'not-moved paused', 'not-moved paused']);
    assert.equal(put().length, 4);
    assert.deepEqual((await see(ada)).transfers.on_adult_ids, ['ada']);
    moving.mover = mover;
    await send(ada, [move('acc_joint', 'pot_bills', 200)]);
    assert.equal((await states()).at(-1), 'done');
  }],

  ['both adults can turn it on, each for their own accounts, and stop everything turns off both', async made => {
    const { store, signIn } = made;
    const { ada, ben, ask, press, see, move } = await ready(made);
    await signIn(ben, { code: 'code-ben' });
    assert.deepEqual(await ask(ben, 'turn-on'), { on: true });
    assert.deepEqual((await see(ada)).transfers.on_adult_ids, ['ada', 'ben']);
    const adas = move('pot_holiday', 'acc_ada', 100);
    assert.deepEqual(await press(ben, [adas]), { refused: 'not-yours', id: adas.id });
    await store.stopSync(ada);
    await store.resumeSync(ada);
    assert.deepEqual((await see(ada)).transfers.on_adult_ids, []);
    for (const adult of [ada, ben]) assert.deepEqual(await press(adult, [move('acc_joint', 'pot_food', 100)]), { refused: 'off' });
  }],

  ['nothing moves when everything is stopped, it is off, or the person has left', async made => {
    const { store, leave } = made;
    const { ada, ben, ask, press, settle, see, states, move, put } = await ready(made);
    const one = () => [move('acc_joint', 'pot_food', 100)];
    assert.equal((await press(ben, one())).refused, 'off');
    assert.deepEqual(await ask(ben, 'turn-on'), { refused: 'not-connected' });
    // Stopped after the press and before the call.
    await press(ada, one());
    await store.stopSync(ben);
    await settle();
    assert.deepEqual(await states(), ['not-moved turned-off']);
    assert.equal((await press(ada, one())).refused, 'stopped');
    assert.deepEqual(await ask(ada, 'turn-on'), { refused: 'stopped' });
    // Starting again leaves it off for both.
    await store.resumeSync(ben);
    assert.deepEqual((await see(ada)).transfers.on_adult_ids, []);
    assert.equal((await press(ada, one())).refused, 'off');
    await ask(ada, 'turn-on');
    await press(ada, one());
    await ask(ada, 'turn-off');
    await settle();
    assert.deepEqual(await states(), ['not-moved turned-off', 'not-moved turned-off']);
    await ask(ada, 'turn-on');
    await press(ada, one());
    await leave(ada);
    await settle();
    assert.equal((await press(ada, one())).refused, 'unavailable');
    assert.deepEqual(await ask(ada, 'turn-on'), { refused: 'unavailable' });
    assert.equal(put().length, 0);
  }],

  ['a list is refused whole for its limits, its accounts, its pots or a press since it was drawn', async made => {
    const { db } = made;
    const { ada, ids, press, settle, see, states, move, put } = await ready(made);
    const refuse = async (reason, moves, more) => assert.deepEqual(await press(ada, moves, more), { refused: reason, ...reason === 'changed' || reason === 'invalid' && !more?.named ? {} : { id: moves.at(-1).id } });
    const fine = () => move('acc_joint', 'pot_food', 100);
    await refuse('over-move-limit', [fine(), move('pot_bills', 'pot_food', 1_000_001)]);
    await refuse('across-accounts', [fine(), move('pot_holiday', 'pot_food', 100)]);
    await refuse('across-accounts', [fine(), move('pot_holiday', 'acc_joint', 100)]);
    await refuse('across-accounts', [fine(), move('acc_ada', 'pot_bills', 100)]);
    await refuse('already-moving', [fine(), fine()]);
    await refuse('changed', [fine()], { seen: 5 });
    await refuse('invalid', [move('pot_food', 'pot_food', 100)], { named: true });
    for (const bad of [[], [{ ...fine(), pence: 0 }], [{ ...fine(), pence: 1.5 }], [{ ...fine(), pence: '100' }], [{ ...fine(), id: 'x' }], [{ ...fine(), to: { kind: 'person', source_id: ids.pot_food } }], Array.from({ length: 31 }, fine)]) await refuse('invalid', bad);
    await refuse('invalid', [fine()], { process: 'daily' });
    // Five at the most a move may be fill a day.
    const most = [['pot_bills', 'pot_food'], ['pot_food', 'pot_bills'], ['acc_joint', 'pot_food'], ['acc_joint', 'pot_bills'], ['pot_bills', 'acc_joint']].map(([from, to]) => move(from, to, 1_000_000));
    await refuse('over-day-limit', [...most, move('pot_food', 'acc_joint', 1)]);
    await db.query("update private.source_pots set north_pot_id = null, counts_from = null where id = $1", [ids.pot_bills]);
    await refuse('not-linked', [fine(), move('acc_joint', 'pot_bills', 100)]);
    assert.equal((await see(ada)).transfers.seen, 0);

    // Unlinked after the press: that one isn't sent, and the next is.
    await db.query("update private.source_pots set north_pot_id = 'bills', counts_from = now() where id = $1", [ids.pot_bills]);
    await press(ada, [move('acc_joint', 'pot_bills', 100), fine()]);
    await db.query("update private.source_pots set north_pot_id = null, counts_from = null where id = $1", [ids.pot_bills]);
    await settle();
    assert.deepEqual(await states(), ['not-moved not-linked', 'done']);
    assert.equal(put().length, 1);
  }],

  ['money of someone’s own is theirs to move, and is shown to the other adult only for linked pots', async made => {
    const { db } = made;
    const { ada, ben, ids, send, see, move, states } = await ready(made);
    await send(ada, [move('acc_ada', 'pot_holiday', 400)]);
    assert.deepEqual(await states(ben), ['done']);
    await db.query("update private.source_pots set north_pot_id = null, counts_from = null where id = $1", [ids.pot_holiday]);
    assert.deepEqual([await states(ben), await states(ada)], [[], ['done']]);
    assert.equal((await see(ben)).transfers.seen, 1);
  }],

  ['a request that dies sends nothing later, and its lock is waited for', async made => {
    const { db, store } = made;
    const { ada, connectionId, press, send, settle, see, states, move, moving, put } = await ready(made);
    // Its work is lost with it.
    const { background } = moving;
    let lost;
    moving.background = promise => { lost = promise; };
    const other = { connectionId, holder: randomUUID() };
    await store.takeLock(other, 120);
    const waits = [];
    const { sleep } = moving;
    moving.sleep = async ms => { waits.push(ms); if (waits.length === 3) { await db.query("update private.pot_transfers set working_until = clock_timestamp() - interval '1 second'"); assert.equal(await store.releaseLock(other), false, 'waiting asked for another refresh'); } };
    await press(ada, [move('acc_joint', 'pot_food', 100)]);
    await settle();
    await lost;
    assert.equal(waits.length, 3);
    assert.deepEqual(await states(), ['not-moved not-reached']);
    assert.equal(put().length, 0);
    Object.assign(moving, { sleep, background });
    await send(ada, [move('acc_joint', 'pot_food', 100)]);
    assert.equal((await states()).at(-1), 'done');
    await settle();
    assert.equal((await see(ada)).transfers.seen, 2);
  }],

  ['access that the bank turns away stops the list, and is renewed first when it is due', async made => {
    const { bank, db } = made;
    const { ada, send, states, move, put } = await ready(made);
    bank.next = [{ status: 401 }];
    await send(ada, [move('acc_joint', 'pot_food', 100), move('acc_joint', 'pot_bills', 100)]);
    assert.deepEqual(await states(), ['failed bank-refused', 'not-moved not-reached']);
    await db.query("update private.account_connection_secrets set access_expires_at = now() + interval '1 hour'");
    const issued = bank.tokensIssued;
    await send(ada, [move('acc_joint', 'pot_bills', 100)]);
    assert.equal((await states()).at(-1), 'done');
    assert.equal(bank.tokensIssued, issued + 1);
    assert.equal(put().length, 2);
  }],

  ['stop everything, or a disconnect, between two halves sends nothing more and turns it off', async made => {
    const { store, deps } = made;
    const { ada, ben, connectionId, ask, press, settle, see, states, move, moving, put } = await ready(made);
    const { mover } = moving;
    // Does something once the first half has been made.
    const between = act => { moving.mover = name => access => async call => { const answer = await mover(name)(access)(call); moving.mover = mover; await act(); return answer; }; };
    const one = move('pot_bills', 'pot_food', 700), two = move('pot_bills', 'pot_food', 900);
    between(() => store.stopSync(ben));
    await press(ada, [one]);
    await settle();
    assert.equal(put().length, 1);
    await store.resumeSync(ben);
    assert.deepEqual((await see(ada)).transfers.on_adult_ids, []);
    assert.deepEqual(await ask(ada, 'retry', { transfer_id: one.id }), { refused: 'off' });
    await prompt(deps, connectionId);
    assert.deepEqual(await states(), ['half-made turned-off']);
    await ask(ada, 'turn-on');
    assert.deepEqual(await ask(ada, 'retry', { transfer_id: one.id }), { started: true });
    await settle();
    assert.deepEqual([await states(), put().length], [['done'], 2]);

    between(() => disconnect(deps, ada, connectionId, false));
    await press(ada, [two]);
    await settle();
    assert.equal(put().length, 3);
    assert.deepEqual((await see(ada)).transfers.on_adult_ids, []);
    assert.deepEqual(await ask(ada, 'retry', { transfer_id: two.id }), { refused: 'off' });
  }],

  ['a move of North’s to or from a main balance is marked as its own, for as long as the bank’s move is kept', async made => {
    const { bank, db, deps, signIn, stored } = made;
    const { ada, ben, connectionId, send, see, states, move } = await ready(made);
    const marked = async (member = ada) => (await see(member)).moves.filter(row => 'by_north' in row).map(row => [row.pence, row.by_north]).sort((a, b) => a[0] - b[0]);
    assert.deepEqual(await marked(), []);
    // The same amount just came in, which is what a guess would go by.
    pay(bank, 'acc_joint', 2_760, new Date().toISOString());
    bank.next = [undefined, undefined, undefined, undefined, undefined, { status: 400 }];
    await send(ada, [move('acc_joint', 'pot_food', 2_760), move('pot_bills', 'acc_joint', 1_100), move('pot_bills', 'pot_food', 500), move('pot_food', 'pot_bills', 300)]);
    assert.deepEqual(await states(), ['done', 'done', 'done', 'half-made bank-refused']);
    const both = [[-1_100, true], [2_760, true]];
    assert.deepEqual([await marked(), await marked(ben)], [both, both]);
    // Off the list, read again, and then read afresh by a new sign-in: still marked.
    await db.query("update private.pot_transfers set started_at = started_at - interval '40 days'");
    await prompt(deps, connectionId);
    assert.deepEqual([await states(), await marked()], [['half-made bank-refused'], both]);
    await disconnect(deps, ada, connectionId, true);
    assert.deepEqual(await marked(), []);
    const again = await signIn(ada);
    await db.query("update private.source_pots set north_pot_id = name, counts_from = now() - interval '1 day'");
    assert.deepEqual(await marked(), both);
    // One the bank later declines goes, and its mark with it.
    const row = bank.lists.acc_joint.find(item => item.amount === -2_760 && String(item.metadata.external_id).includes('north-'));
    assert.ok(await stored(row.id));
    row.decline_reason = 'OTHER';
    await prompt(deps, again);
    assert.deepEqual(await marked(), [[-1_100, true]]);
  }],

  ['money half-way between two pots is marked until it arrives, and a joined move is joined again when read afresh', async made => {
    const { bank, db, deps, signIn } = made;
    const { ada, ben, connectionId, ask, send, settle, see, states, move, link } = await ready(made);
    const shown = async (member = ada) => (await see(member)).moves.filter(row => 'north_half' in row || 'by_north' in row || row.pair_id?.startsWith('north-')).map(row => [row.pence, row.north_half ?? false, row.by_north ?? false, row.pair_id]).sort((a, b) => a[0] - b[0]);
    const one = move('pot_bills', 'pot_food', 800);
    bank.next = [undefined, { status: 400 }];
    await send(ada, [one]);
    assert.deepEqual(await states(), ['half-made bank-refused']);
    const half = [[-800, true, false, null]], joined = [[-800, false, false, `north-${one.id}`], [800, false, false, `north-${one.id}`]];
    assert.deepEqual([await shown(), await shown(ben)], [half, half]);
    // Finished, it is joined and marked no more.
    assert.deepEqual(await ask(ada, 'retry', { transfer_id: one.id }), { started: true });
    await settle();
    assert.deepEqual([await states(), await shown()], [['done'], joined]);
    // Deleted, and read afresh by a new sign-in.
    await disconnect(deps, ada, connectionId, true);
    const again = await signIn(ada);
    await link();
    assert.deepEqual(await shown(), joined);
    // Its second half declined later: parted, and half-way again.
    bank.lists.acc_joint.find(item => String(item.metadata.external_id).endsWith(`north-${one.id}-2`)).decline_reason = 'OTHER';
    await prompt(deps, again);
    assert.deepEqual(await shown(), half);

    // Left where it is, and long off the list, it is still marked.
    const two = move('pot_bills', 'pot_food', 900);
    assert.deepEqual(await ask(ada, 'turn-on'), { on: true });
    bank.next = [undefined, { status: 400 }];
    assert.deepEqual(await send(ada, [two]), { started: true });
    assert.deepEqual(await ask(ada, 'leave', { transfer_id: two.id }), { left: true });
    await db.query("update private.pot_transfers set started_at = started_at - interval '40 days'");
    await prompt(deps, again);
    assert.deepEqual([(await see(ada)).transfers.list, await shown()], [[], [[-900, true, false, null], ...half]]);
  }],

  ['a move made by hand since the list was drawn stops it, before or after the press', async made => {
    const { bank, db, deps } = made;
    const { ada, connectionId, press, send, settle, see, states, move, put, moving } = await ready(made);
    const now = () => new Date().toISOString();
    const drawn = async () => { const { seen, record } = (await see(ada)).transfers; return { seen, record }; };
    // Stored since the page read, and the budget changed since.
    const old = await drawn();
    moveToPot(bank, 'pot_food', 2_760, now());
    await prompt(deps, connectionId);
    assert.deepEqual(await press(ada, [move('acc_joint', 'pot_food', 2_760)], old), { refused: 'changed' });
    assert.deepEqual(await press(ada, [move('acc_joint', 'pot_food', 2_760)], { budget_revision: 2 }), { refused: 'changed' });
    assert.deepEqual(await press(ada, [move('acc_joint', 'pot_food', 2_760)], { record: undefined }), { refused: 'invalid' });
    assert.deepEqual([await states(), put().length], [[], 0]);

    // By hand after the press, on the second of three: the first is made, and nothing after it is.
    const { mover } = moving;
    moving.mover = name => access => async call => { const answer = await mover(name)(access)(call); moving.mover = mover; moveToPot(bank, 'pot_bills', 1_300, now()); return answer; };
    assert.deepEqual(await press(ada, [move('acc_joint', 'pot_food', 100), move('acc_joint', 'pot_bills', 1_300), move('pot_food', 'acc_joint', 200)]), { started: true });
    await settle();
    moving.mover = mover;
    assert.deepEqual(await states(), ['done', 'not-moved changed', 'not-moved not-reached']);
    assert.equal(put().length, 1);
    // Drawn again, the rest can go. The page saving the budget during its own list stops nothing.
    moving.mover = name => access => async call => { await db.query('update public.household_budgets set revision = revision + 1'); return mover(name)(access)(call); };
    assert.deepEqual(await send(ada, [move('pot_food', 'acc_joint', 200), move('acc_joint', 'pot_food', 300)]), { started: true });
    moving.mover = mover;
    assert.deepEqual((await states()).slice(3), ['done', 'done']);
  }],

  ['a pot spent from since the list was drawn doesn’t stop it, and a long record is read to its end', async made => {
    const { bank } = made;
    const { ada, press, settle, see, states, move, put } = await ready(made);
    const drawn = (await see(ada)).transfers;
    spendFromPot(bank, 'pot_lunch', 450, new Date().toISOString());
    assert.deepEqual(await press(ada, [move('acc_ada', 'pot_lunch', 100)], { seen: drawn.seen, record: drawn.record }), { started: true });
    await settle();
    assert.deepEqual(await states(), ['done']);
    // More than two pages of payments, with the move by hand after them all.
    const at = Date.now() - 3_600_000;
    for (let index = 0; index < 250; index += 1) pay(bank, 'acc_joint', -1, new Date(at + index * 1_000).toISOString());
    await press(ada, [move('acc_joint', 'pot_food', 700)]);
    moveToPot(bank, 'pot_food', 700, new Date().toISOString());
    await settle();
    assert.deepEqual([await states(), put().length], [['done', 'not-moved changed'], 1]);
    // And with nothing by hand it goes.
    await press(ada, [move('acc_joint', 'pot_food', 800)]);
    await settle();
    assert.equal((await states()).at(-1), 'done');
  }],

  ['a move finished by hand can’t be finished again, only left', async made => {
    const { bank, deps } = made;
    const { ada, connectionId, ask, press, settle, send, see, states, move, put } = await ready(made);
    const now = () => new Date().toISOString();
    const one = move('pot_bills', 'pot_food', 1_500), fail = [undefined, { status: 400 }];
    bank.next = [...fail];
    await send(ada, [one]);
    // By hand while the retry is on its way: caught by reading the bank.
    assert.deepEqual(await ask(ada, 'retry', { transfer_id: one.id, budget_revision: 2 }), { refused: 'changed' });
    const { record } = (await see(ada)).transfers;
    assert.deepEqual(await ask(ada, 'retry', { transfer_id: one.id, record }), { started: true });
    moveToPot(bank, 'pot_food', 1_500, now());
    await settle();
    assert.deepEqual([await states(), put().length], [['half-made changed'], 2]);
    // Known now, it is still the same amount into the same pot.
    await prompt(deps, connectionId);
    const [shown] = (await see(ada)).transfers.list;
    assert.deepEqual([shown.can_retry, shown.can_leave], [false, true]);
    assert.deepEqual(await ask(ada, 'retry', { transfer_id: one.id }), { refused: 'changed' });
    assert.deepEqual(await ask(ada, 'leave', { transfer_id: one.id }), { left: true });

    // Another amount since then doesn't hold it up.
    const two = move('pot_bills', 'pot_food', 1_600);
    bank.next = [...fail];
    assert.deepEqual(await press(ada, [two]), { started: true });
    await settle();
    moveToPot(bank, 'pot_food', 50, now());
    await prompt(deps, connectionId);
    assert.deepEqual(await ask(ada, 'retry', { transfer_id: two.id }), { started: true });
    await settle();
    assert.equal((await states()).at(-1), 'done');
  }],

  ['what North itself has done since the list was drawn stops a press and a retry', async made => {
    const { bank, deps } = made;
    const { ada, connectionId, age, ask, press, send, settle, see, states, move, moving, put, held } = await ready(made);
    const drawn = async () => { const { seen, record } = (await see(ada)).transfers; return { seen, record }; };
    const one = move('pot_bills', 'pot_food', 2_000);
    bank.next = [undefined, { status: 400 }];
    await send(ada, [one]);
    // The same money sent another way, and then Finish on a page drawn before that.
    let old = await drawn();
    const other = move('acc_joint', 'pot_food', 2_000);
    assert.deepEqual(await send(ada, [other]), { refused: 'already-moving', id: other.id });
    await send(ada, [move('acc_joint', 'pot_food', 2_001)]);
    assert.deepEqual(await ask(ada, 'retry', { transfer_id: one.id, record: old.record }), { refused: 'changed' });
    // Finished on one device, and then sent another way from a list drawn before that on another.
    old = await drawn();
    assert.deepEqual(await ask(ada, 'retry', { transfer_id: one.id }), { started: true });
    await settle();
    assert.deepEqual(await send(ada, [move('acc_joint', 'pot_food', 2_000)], old), { refused: 'changed' });
    assert.deepEqual([await states(), put().length], [['done', 'done'], 4]);

    // Drawn as failed, and then it shows late: stopped when that has been read, and when only the bank knows.
    const { sleep } = moving;
    for (const read of [true, false]) {
      const late = move('acc_joint', 'pot_food', 900), before = held('pot_food'), calls = put().length;
      moving.sleep = async () => {};
      bank.next = ['lost'];
      const show = hold(bank);
      await press(ada, [late]);
      await settle();
      await age(10_000);
      await prompt(deps, connectionId);
      assert.equal((await states()).at(-1), 'failed no-answer');
      old = await drawn();
      show();
      if (read) {
        await prompt(deps, connectionId);
        assert.deepEqual(await press(ada, [move('acc_joint', 'pot_food', 900)], old), { refused: 'changed' });
      } else {
        // Its own key is there, so the retry has nothing to send.
        assert.deepEqual(await ask(ada, 'retry', { transfer_id: late.id, record: old.record }), { started: true });
        await settle();
      }
      assert.equal((await states()).at(-1), 'done');
      assert.deepEqual([held('pot_food'), put().length], [before + 900, calls + 1]);
      moving.sleep = sleep;
    }
  }],

  ['a late move stored by a refresh that was running at the press stops the list', async made => {
    const { bank, deps } = made;
    const { ada, connectionId, age, press, settle, states, move, moving, put } = await ready(made);
    const { sleep } = moving;
    moving.sleep = async () => {};
    bank.next = ['lost'];
    const show = hold(bank);
    await press(ada, [move('acc_joint', 'pot_food', 900)]);
    await settle();
    await age(10_000);
    await prompt(deps, connectionId);
    assert.deepEqual(await states(), ['failed no-answer']);
    // Pressed, and only then stored: known by the call, and not when the list was drawn.
    assert.deepEqual(await press(ada, [move('pot_bills', 'pot_food', 901)]), { started: true });
    show();
    await prompt(deps, connectionId);
    await settle();
    moving.sleep = sleep;
    assert.deepEqual([await states(), put().length], [['done', 'not-moved changed'], 1]);
  }],

  ['stopped and turned on again, the old list doesn’t go on', async made => {
    const { store } = made;
    const { ada, ben, ask, press, settle, states, move, moving, put } = await ready(made);
    const { mover } = moving;
    const stops = [() => ask(ben, 'stop'), () => ask(ada, 'turn-off'), async () => { await store.stopSync(ben); await store.resumeSync(ben); }];
    for (const [index, stop] of stops.entries()) {
      moving.mover = name => access => async call => { const answer = await mover(name)(access)(call); moving.mover = mover; await stop(); assert.deepEqual(await ask(ada, 'turn-on'), { on: true }); return answer; };
      await press(ada, [move('acc_joint', 'pot_food', 100), move('acc_joint', 'pot_bills', 200)]);
      await settle();
      assert.deepEqual([(await states()).slice(-2), put().length], [['done', 'not-moved turned-off'], index + 1]);
    }
  }],

  ['a move the bank lists without North’s key is finished once the second half shows, and can be left if neither does', async made => {
    const { bank, deps } = made;
    const { ada, connectionId, age, ask, press, see, settle, states, move, moving, put } = await ready(made);
    const { mover } = moving;
    let nameless = 1;
    moving.mover = name => access => async call => {
      const answer = await mover(name)(access)(call);
      if (nameless-- > 0) delete bank.lists.acc_joint.find(row => row.metadata.external_id?.endsWith(`:${call.key}`)).metadata.external_id;
      return answer;
    };
    const last = async () => (await see(ada)).transfers.list.at(-1);
    for (const [forgotten, before, after] of [[1, 'done', 'done'], [2, 'unsure', 'left']]) {
      nameless = forgotten;
      await press(ada, [move('pot_bills', 'pot_food', 700 + forgotten)]);
      await settle();
      await age(3 * 60_000);
      await prompt(deps, connectionId);
      assert.deepEqual([(await last()).state, (await last()).can_leave], [before, false]);
      await age(8 * 60_000);
      await prompt(deps, connectionId);
      if (after === 'left') assert.deepEqual([(await last()).can_leave, await ask(ada, 'leave', { transfer_id: (await last()).id })], [true, { left: true }]);
      assert.equal((await last()).state, after);
    }
    assert.deepEqual([(await states()).length, put().length], [2, 4]);
  }],

  ['someone who leaves the household and comes back can still end a move in their own account', async made => {
    const { bank, deps, join, leave, signIn } = made;
    const { ada, ben, age, ask, press, see, settle, move } = await ready(made);
    bank.next = ['silent'];
    const one = move('acc_ada', 'pot_lunch', 600);
    await press(ada, [one]);
    await settle();
    await leave(ada);
    const back = await join('ada'), connectionId = await signIn(back);
    await age(11 * 60_000);
    await prompt(deps, connectionId);
    const [row] = (await see(back)).transfers.list;
    assert.deepEqual([row.id, row.can_retry, row.can_leave], [one.id, false, true]);
    assert.deepEqual(await ask(ben, 'leave', { transfer_id: one.id }), { refused: 'unavailable' });
    assert.deepEqual(await ask(back, 'leave', { transfer_id: one.id }), { left: true });
  }],

  ['money put back by hand before the bank lists North taking it is not taken for a move still to finish', async made => {
    const { bank, deps } = made;
    const { ada, connectionId, age, ask, press, see, settle, move, moving, put } = await ready(made);
    const { sleep } = moving;
    moving.sleep = async () => {};
    bank.next = ['lost'];
    const show = hold(bank), one = move('pot_bills', 'pot_food', 700);
    await press(ada, [one]);
    await settle();
    moving.sleep = sleep;
    show();
    const taken = bank.lists.acc_joint.find(row => row.metadata.external_id?.includes(':north-'));
    bank.lists.acc_joint = bank.lists.acc_joint.filter(row => row !== taken);
    moveToPot(bank, 'pot_bills', 700, new Date().toISOString());
    await age(5 * 60_000);
    await prompt(deps, connectionId);
    const { list: [row], record } = (await see(ada)).transfers;
    assert.deepEqual([row.state, row.can_retry], ['failed', false]);
    assert.deepEqual(await ask(ada, 'retry', { transfer_id: one.id, record }), { refused: 'changed' });
    assert.equal(put().length, 1);
  }],

  ['two equal amounts into one pot are made in one press, and wait for each other in two', async made => {
    const { bank, deps } = made;
    const { ada, connectionId, press, send, settle, states, move, put } = await ready(made);
    const equal = [move('acc_joint', 'pot_food', 2_000), move('pot_bills', 'pot_food', 2_000)];
    await press(ada, equal);
    await settle();
    assert.deepEqual([await states(), put().length], [['done', 'done'], 3]);
    // The first is unclear, so the same amount into the same pot has to wait. Another amount doesn't, nor does the main balance count as the same place.
    bank.next = ['silent'];
    await send(ada, [move('acc_joint', 'pot_food', 1_500)]);
    await prompt(deps, connectionId);
    const same = move('pot_bills', 'pot_food', 1_500);
    assert.deepEqual(await send(ada, [same]), { refused: 'already-moving', id: same.id });
    assert.deepEqual(await send(ada, [move('pot_bills', 'pot_food', 1_501)]), { started: true });
    assert.deepEqual(await send(ada, [move('acc_joint', 'pot_bills', 1_500)]), { started: true });
  }],

  ['deleting what the bank said doesn’t shorten the wait before a new key', async made => {
    const { bank, deps, signIn } = made;
    const { ada, connectionId, age, ask, press, send, settle, link, move, moving, put } = await ready(made);
    const { sleep } = moving;
    moving.sleep = async () => {};
    bank.next = ['lost'];
    hold(bank);
    await press(ada, [move('pot_bills', 'acc_joint', 2_000)]);
    await settle();
    moving.sleep = sleep;
    await disconnect(deps, ada, connectionId, true);
    await signIn(ada);
    await link();
    await ask(ada, 'turn-on');
    assert.deepEqual(await press(ada, [move('pot_bills', 'acc_joint', 2_000)]), { refused: 'already-moving' });
    await age(11 * 60_000);
    assert.deepEqual(await send(ada, [move('pot_food', 'acc_joint', 300)]), { started: true });
    assert.equal(put().length, 2);
  }],

  ['nothing is sent on an old reading, or on one that took too long', async made => {
    const { bank, db } = made;
    const { ada, press, send, settle, states, move, moving, put } = await ready(made);
    const old = () => db.query("update private.source_accounts set read_up_to = now() - interval '61 minutes'");
    await old();
    bank.interrupt.push({ path: '/accounts', status: 500 });
    assert.equal((await press(ada, [move('acc_joint', 'pot_food', 100)])).refused, 'out-of-date');
    // It asks the bank itself, so an old reading alone holds nobody up.
    await old();
    assert.deepEqual(await send(ada, [move('acc_joint', 'pot_food', 100)]), { started: true });
    assert.deepEqual([await states(), put().length], [['done'], 1]);
    // Each look at the clock while the list is read is six seconds on.
    const { now, provider } = moving;
    let ahead = 0;
    moving.now = () => new Date(Date.now() + ahead);
    moving.provider = name => { const given = provider(name); return { ...given, adapter: access => { const reads = given.adapter(access); return { ...reads, transactions: async (...asked) => { const answer = await reads.transactions(...asked); ahead += 6_000; return answer; } }; } }; };
    await press(ada, [move('acc_joint', 'pot_food', 200)]);
    await settle();
    Object.assign(moving, { now, provider });
    assert.deepEqual([(await states()).at(-1), put().length], ['not-moved bank-unreachable', 1]);
  }],

  ['a second half made or put back by hand is not sent', async made => {
    const { bank, deps } = made;
    const { ada, ben, connectionId, ask, press, send, settle, see, states, move, moving, put } = await ready(made);
    const now = () => new Date().toISOString();
    const { mover } = moving;
    // By hand between the two halves: the other half made, or the first put back.
    for (const [index, pot] of ['pot_food', 'pot_bills'].entries()) {
      const one = move('pot_bills', 'pot_food', 800 + index);
      moving.mover = name => access => async call => { const answer = await mover(name)(access)(call); moving.mover = mover; moveToPot(bank, pot, 800 + index, now()); return answer; };
      await press(ada, [one]);
      await settle();
      assert.deepEqual([(await states()).at(-1), put().length], ['half-made changed', index + 1]);
      assert.equal((await see(ada)).transfers.list.at(-1).can_retry, false);
      assert.deepEqual(await ask(ada, 'leave', { transfer_id: one.id }), { left: true });
    }
    // Put back where it came from.
    const two = move('pot_bills', 'pot_food', 850);
    bank.next = [undefined, { status: 400 }];
    await send(ada, [two]);
    moveToPot(bank, 'pot_bills', 850, now());
    await prompt(deps, connectionId);
    assert.deepEqual(await ask(ada, 'retry', { transfer_id: two.id }), { refused: 'changed' });
    // Why a move in someone's own account failed is theirs to know.
    await send(ada, [move('acc_ada', 'pot_lunch', 900_000)]);
    assert.deepEqual([await states(), await states(ben)].map(list => list.at(-1)), ['not-moved too-little-money', 'not-moved']);
  }],

  ['a bank whose record can’t be read is sent nothing', async made => {
    const { bank } = made;
    const { ada, press, settle, states, move, put } = await ready(made);
    for (const status of [429, 500]) {
      assert.deepEqual(await press(ada, [move('acc_joint', 'pot_food', 100), move('acc_joint', 'pot_bills', 200)]), { started: true });
      bank.interrupt.push({ path: '/transactions', status });
      await settle();
      assert.deepEqual((await states()).slice(-2), ['not-moved bank-unreachable', 'not-moved not-reached']);
      await made.db.query("update public.account_updates set finished_at = finished_at - interval '1 hour', started_at = started_at - interval '1 hour'");
    }
    assert.equal(put().length, 0);
  }],

  ['a half-made move can’t be finished through another sign-in, only left', async made => {
    const { bank, deps, signIn } = made;
    const { ada, connectionId, ask, send, see, states, move } = await ready(made);
    const one = move('pot_bills', 'pot_food', 800);
    bank.next = [undefined, { status: 400 }];
    await send(ada, [one]);
    assert.deepEqual(await states(), ['half-made bank-refused']);
    await disconnect(deps, ada, connectionId, false);
    const [shown] = (await see(ada)).transfers.list;
    assert.deepEqual([shown.state, shown.can_retry, shown.can_leave], ['half-made', false, true]);
    assert.deepEqual(await ask(ada, 'retry', { transfer_id: one.id }), { refused: 'off' });
    assert.deepEqual(await ask(ada, 'turn-on'), { refused: 'not-connected' });
    // Connected again, it starts off.
    await signIn(ada);
    assert.deepEqual((await see(ada)).transfers.on_adult_ids, []);
    assert.deepEqual(await ask(ada, 'turn-on'), { on: true });
    assert.deepEqual(await ask(ada, 'retry', { transfer_id: one.id }), { refused: 'not-linked' });
    assert.deepEqual(await ask(ada, 'leave', { transfer_id: one.id }), { left: true });
  }],

  ['a bank that can’t be asked for a balance is sent nothing, and says so', async made => {
    const { bank } = made;
    const { ada, send, states, move, put } = await ready(made);
    bank.interrupt.push({ path: '/balance', status: 429 });
    await send(ada, [move('acc_joint', 'pot_food', 100), move('acc_joint', 'pot_bills', 100)]);
    assert.deepEqual(await states(), ['not-moved bank-unreachable', 'not-moved not-reached']);
    assert.equal(put().length, 0);
  }],

  ['deleting what the bank said keeps the day’s count and shows nothing of it', async made => {
    const { deps } = made;
    const { ada, connectionId, send, see, move } = await ready(made);
    await send(ada, [move('pot_bills', 'pot_food', 800)]);
    await disconnect(deps, ada, connectionId, true);
    const { transfers } = await see(ada);
    assert.deepEqual([transfers.list, transfers.used_today_pence, transfers.seen], [[], 800, 1]);
  }],
];

/** Requests at the same moment, each on a connection of its own, so this one is saved. */
export const atOnce = ['the same press, the same list and the same retry, several at once, are each made once', async made => {
  const { bank } = made;
  const { ada, ask, press, settle, see, states, move, put, moving } = await ready(made);
  const at = count => Array.from({ length: count });
  const one = move('pot_bills', 'pot_food', 500), { seen } = (await see(ada)).transfers;
  assert.deepEqual(await Promise.all(at(6).map(() => press(ada, [one], { seen }))), at(6).map(() => ({ started: true })));
  await settle();
  assert.deepEqual([await states(), put().length], [['done'], 2]);

  // Six lists drawn from the same rows: one starts.
  const drawn = (await see(ada)).transfers.seen;
  const answers = await Promise.all(at(6).map(() => press(ada, [move('pot_food', 'pot_bills', 300)], { seen: drawn })));
  await settle();
  assert.deepEqual(answers.map(answer => answer.refused ?? 'started').sort(), [...at(5).fill('changed'), 'started']);
  assert.deepEqual([await states(), put().length], [['done', 'done'], 4]);

  bank.next = [{ status: 400 }];
  const stuck = move('acc_joint', 'pot_food', 200);
  await press(ada, [stuck]);
  await settle();
  assert.equal((await states()).at(-1), 'failed bank-refused');
  const retries = await Promise.all(at(6).map(() => ask(ada, 'retry', { transfer_id: stuck.id })));
  await settle();
  assert.equal(retries.filter(answer => answer.started).length, 1);
  assert.equal((await states()).at(-1), 'done');
  assert.deepEqual(put().slice(4).map(call => call.form.dedupe_id), [`north-${stuck.id}-1`, `north-${stuck.id}-1`]);

  // Turned on in the same moment as everything is stopped: whichever is first, starting again finds it off.
  for (let turn = 0; turn < 10; turn += 1) {
    await Promise.all([ask(ada, 'turn-on'), moving.store.stopSync(ada), ask(ada, 'turn-on')]);
    await moving.store.resumeSync(ada);
    assert.deepEqual((await see(ada)).transfers.on_adult_ids, []);
  }
  assert.deepEqual(await ask(ada, 'turn-on'), { on: true });

  // Pressed while the bank is being read: it waits for that, and doesn't set it off again.
  const reading = [];
  const slow = { ...moving, store: { ...moving.store, saveRows: async (...given) => { await wait(300); return moving.store.saveRows(...given); }, startUpdate: async held => { reading.push(held); return moving.store.startUpdate(held); } } };
  moving.sleep = wait;
  const read = prompt(slow, (await see(ada)).connections[0].id);
  while (!reading.length) await wait(20);
  await press(ada, [move('acc_joint', 'pot_food', 100)]);
  await settle();
  await read;
  assert.equal((await states()).at(-1), 'done');
  assert.equal(reading.length, 1, 'waiting kept the refresh going');
}];
