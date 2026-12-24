import { describe, expect, it } from 'vitest'
import { bankMove, bankPair, linked, named, reading, without } from '../test/bank'
import { baselineDocument, baselineWithMainPot } from '../test/baseline'
import type { AccountData, BankMove } from './accountData'
import { listMoves, type MoveAnswer, type NamedMove } from './bankMoveNames'
import { applyBank, BANK_MARK, keepBankRecords, withoutBank } from './bankRecords'
import { recordBillPayment } from './billPayments'
import { accountBalance, bufferBalance } from './buffer'
import { decodeBudgetDocument, type BudgetDocument } from './budgetDocument'
import { cardLoop } from './cardLoop'
import { addRule, sortTransaction } from './cardSorting'
import { SETTLE_PAY_KEY, setSettleTick } from './cardStatements'
import type { CardTransaction } from './cardTracker'
import { householdState } from './householdState'
import { monthPaydayPlans } from './monthStages'
import type { BudgetDestination } from './monthlyBudget'
import { dismissMove, movesModel } from './moves'
import { floatOutstanding } from './payFloat'
import { addMovedOut, checkPotBalance, checkedOf, potBalance } from './potBalances'
import { potChecks } from './potChecks'
import { potLeft } from './potLeft'
import { household as groceriesHousehold, MONTH, TODAY as TESTKIT_TODAY } from './potLeft.testkit'
import { potSum } from './potSum'
import { potLines } from './sectionsModel'
import { recordMove, toMove } from './setAside'
import { recordGapMove, setAsideCheck, shouldHold } from './setAsideCheck'
import { recordPotMove } from './topUp'
import { paydaySteps, setStepTick, stepStatus } from './transferTicks'

const TODAY = '2026-12-09', NOW = '2026-12-09T20:00:00.000Z', BILL = 'amex:2026-11-24', OPEN = 'amex:2026-12-24'
const HOUSEHOLDS = [['ordinary pots', baselineDocument], ['a main pot', baselineWithMainPot]] as const
const pot = (potId: string): BudgetDestination => ({ kind: 'pot', potId })
const main: BudgetDestination = { kind: 'account', accountId: 'joint' }
type Names = Record<string, Pick<NamedMove, 'name' | 'planned' | 'answer'>>
const SET_ASIDE = { name: 'set-aside' } as const, answer = (value: MoveAnswer) => ({ name: 'answered' as const, answer: value })

/** A purchase, or a refund when it's below zero, sorted to a pot. */
const bought = (id: string, date: string, amountPence: number, destination?: BudgetDestination, statementKey = OPEN): CardTransaction => ({
  id, cardId: 'amex', date, description: id, merchant: id.toUpperCase(), amountPence, kind: amountPence < 0 ? 'refund' : 'purchase', cardSuffix: '41001', statementKey, importedAt: `${date}T18:00:00.000Z`,
  ...destination ? { sort: { lines: [{ amountPence, destination }], by: 'person' as const, at: `${date}T18:00:00.000Z` } } : {},
})
/** The baseline with nothing on the card but these, so every figure for the Amex pot is what they make it. */
function withCard(rows: CardTransaction[], make: () => BudgetDocument = baselineDocument): BudgetDocument {
  const document = make()
  document.card = { ...document.card!, transactions: rows, statements: {} }
  delete document.card.moves
  return document
}
function bank(pots: Record<string, number>, moves: BankMove[] = [], at = NOW): AccountData {
  return { ...linked(Object.fromEntries(Object.entries(pots).map(([potId, pence]) => [potId, reading(pence, at)]))), moves }
}

/** Applies the bank, and checks what must hold every time: nothing saved changes, it all comes off again, it can't be saved as it is, and each linked balance is its reading. */
function apply(document: BudgetDocument, data: AccountData, names: Names = {}, today = TODAY): BudgetDocument {
  const before = JSON.stringify(document), moves = named(document, data, names)
  const next = applyBank(document, data, today, moves)
  expect(JSON.stringify(document)).toBe(before)
  expect(JSON.stringify(withoutBank(document, next))).toBe(before)
  expect(withoutBank(document, next)).toStrictEqual(document)
  expect(decodeBudgetDocument(JSON.parse(JSON.stringify(next)))).toBeNull()
  // The same moves in another order, read twice, make the same.
  const again = { ...data, moves: [...data.moves].reverse().concat(data.moves) }
  expect(applyBank(document, again, today, named(document, again, names))).toEqual(next)
  for (const row of data.readings) {
    const { potId } = data.links.find(link => link.sourceId === row.sourceId)!
    expect([potId, potBalance(next, potId, today).balancePence]).toEqual([potId, row.pence])
  }
  const hub = data.readings.find(row => row.sourceId === 'source-amex-pot')
  if (hub) expect(setAsideCheck(next, 'amex', today)!.holdsPence).toBe(hub.pence)
  return next
}
/** Every link ended, with what the bank showed kept. */
const leave = (document: BudgetDocument, data: AccountData, names: Names, now: Date) => keepBankRecords(document, data, without(data, data.links.map(link => link.potId)), 'ada', now, (from, rows) => named(from, rows, names))!
/** The balances typed by hand once everything else is recorded. */
const typed = (document: BudgetDocument, pots: Record<string, number>, at = NOW, why?: Parameters<typeof checkPotBalance>[4]) => Object.entries(pots).reduce((next, [potId, pence]) => checkPotBalance(next, potId, pence, new Date(at), why), document)

/** Every state the bank's moves can change, without who recorded it or under what ID. */
function states(document: BudgetDocument, today = TODAY) {
  const months = ['2026-11', '2026-12', '2027-01']
  const found = {
    sums: document.budget.pots.map(row => potSum(document, row.id, today.slice(0, 7), today)),
    balances: document.budget.pots.map(row => potBalance(document, row.id, today).balancePence),
    amex: setAsideCheck(document, 'amex', today), moves: movesModel(document, today), toMove: toMove(document, 'amex', undefined, today), loop: cardLoop(document, today),
    float: floatOutstanding(document, 'amex'), shouldHold: shouldHold(document, 'amex'), statements: document.card!.statements,
    steps: months.flatMap(month => paydaySteps(monthPaydayPlans(document, month).plans).map(step => [month, step.key, stepStatus(document.ticks?.[month], step.key, step.amountPence)])),
    lines: potLines(document, today.slice(0, 7), today), checks: potChecks(document, potLines(document, today.slice(0, 7), today), today),
    home: householdState(document, today, 'both').tasks,
  }
  return JSON.parse(JSON.stringify(found, (key, value) => ['id', 'by', 'bank', 'movedBy', 'confirmedAt', 'short'].includes(key) ? undefined : value))
}
const amex = (document: BudgetDocument, today = TODAY) => setAsideCheck(document, 'amex', today)!
const waiting = (document: BudgetDocument, potId: string) => potBalance(document, potId, TODAY).waitingPence
const gapTask = (document: BudgetDocument) => householdState(document, TODAY, 'both').tasks.some(task => task.kind === 'amex-gap')

describe('the bank’s moves that count', () => {
  const document = baselineDocument()
  it('leaves out those from before the pot was linked, unless they were agreed then, and those on pots with no link', () => {
    const data = bank({ groceries: 100 }, [
      bankMove('early', 'groceries', 100, '2026-11-01T08:59:59.000Z'), bankMove('first', 'groceries', 200, '2026-11-01T09:00:00+00:00'),
      bankMove('agreed', 'groceries', 300, '2026-10-31T09:00:00.000Z', { accepted: { kind: 'spent' } }), bankMove('agreed-too', 'groceries', 400, '2026-10-31T10:00:00.000Z', { accepted: true }),
      bankMove('elsewhere', 'bills', 500, '2026-12-01T09:00:00.000Z'),
    ])
    expect(listMoves(document, data).map(move => [move.key, move.pence, move.answer?.kind])).toEqual([['agreed', 300, 'spent'], ['agreed-too', 400, undefined], ['first', 200, undefined]])
  })

  it('takes both halves of a transfer as one, from the pot it left', () => {
    const data = bank({ groceries: 100, holidays: 100 }, bankPair('pair', 'groceries', 'holidays', 700, '2026-12-01T09:00:00.000Z').reverse())
    expect(listMoves(document, data)).toMatchObject([{ key: 'pair', potId: 'groceries', otherPotId: 'holidays', pence: -700, provider: 'made-up' }])
  })

  it('makes no record of one nobody has named', () => {
    const data = bank({ groceries: 100 }, [bankMove('unknown', 'groceries', -700, '2026-12-01T09:00:00.000Z')])
    expect(apply(document, data)).toEqual(apply(document, bank({ groceries: 100 })))
  })
})

// The readings are high enough that no pot holds less than its budget has left: that limit is the bank's alone.
describe.each(HOUSEHOLDS)('the same as ticking it by hand, with %s', (_, make) => {
  const steps = (document: BudgetDocument) => paydaySteps(monthPaydayPlans(document, '2026-12').plans).filter(step => step.kind === 'move')

  it('a payday move', () => {
    const document = make(), step = steps(document).find(row => row.potId === 'bills')!, planned = { kind: 'planned' as const, month: '2026-12', stepKey: step.key }
    const data = bank({ bills: 70000 }, [bankMove('pay', 'bills', step.amountPence, '2026-12-01T09:00:00.000Z')])
    const hand = typed(setStepTick(document, '2026-12', step.key, step.amountPence, new Date('2026-12-01T09:00:00.000Z')), { bills: 70000 })
    for (const names of [{ pay: { name: 'payday' as const, planned } }, { pay: answer(planned) }]) {
      const next = apply(document, data, names)
      expect(states(next)).toEqual(states(hand))
      expect(stepStatus(next.ticks!['2026-12'], step.key, step.amountPence).state).toBe('done')
    }
  })

  it('two payday moves for one step, at the later one’s time', () => {
    const document = make(), key = steps(document).find(row => row.potId === 'bills')!.key, planned = { kind: 'planned' as const, month: '2026-12', stepKey: key }
    const data = bank({ bills: 70000 }, [bankMove('a', 'bills', 6000, '2026-12-01T09:00:00.000Z'), bankMove('b', 'bills', 4000, '2026-12-02T09:00:00.000Z')])
    const names = { a: { name: 'payday' as const, planned }, b: { name: 'payday' as const, planned } }
    expect(apply(document, data, names).ticks).toEqual({ '2026-12': { [key]: { amountPence: 10000, at: '2026-12-02T09:00:00.000Z', by: 'bank:made-up' } } })
    // Left by a person when less had moved, and the plan now asks for more: the bank's total counts.
    const left = setStepTick(document, '2026-12', key, 9000, new Date('2026-12-01T10:00:00.000Z'), 'ada')
    expect(apply(left, data, names).ticks!['2026-12']![key]).toMatchObject({ amountPence: 10000, by: 'bank:made-up' })
    // Otherwise a person's tick stands: at the plan's amount, or from before the pot was linked.
    for (const [pence, at] of [[steps(document).find(row => row.key === key)!.amountPence, '2026-12-01T10:00:00.000Z'], [9000, '2026-10-31T10:00:00.000Z']] as const) {
      const ticked = setStepTick(document, '2026-12', key, pence, new Date(at), 'ada')
      expect(apply(ticked, data, names).ticks).toEqual(ticked.ticks)
    }
  })

  it('part of a payday move, known by its day alone', () => {
    const document = make(), step = steps(document).find(row => row.potId === 'bills')!, at = '2026-12-01T09:00:00.000Z'
    for (const pence of [step.amountPence - 1000, step.amountPence, step.amountPence + 1000]) {
      const data = bank({ bills: 70000 }, [bankMove('pay', 'bills', pence, at)]), next = applyBank(document, data, TODAY)
      expect(next).toEqual(apply(document, data, { pay: { name: 'payday', planned: { kind: 'planned', month: '2026-12', stepKey: step.key } } }))
      // More than the plan is done when the bank shows it, where a tick by hand would still be the person's to accept.
      if (pence <= step.amountPence) expect(states(next)).toEqual(states(typed(setStepTick(document, '2026-12', step.key, pence, new Date(at)), { bills: 70000 })))
    }
  })

  it('card money moved from a pot', () => {
    const document = make(), at = '2026-11-28T09:00:00.000Z'
    const data = bank({ groceries: 300000, 'amex-pot': 36025 }, bankPair('move', 'groceries', 'amex-pot', 6240, at))
    const hand = typed(recordMove(document, 'amex', ['AT268000000000000000026'], new Date(at), 'hand'), { groceries: 300000, 'amex-pot': 36025 })
    const next = apply(document, data, { move: SET_ASIDE })
    expect(states(next)).toEqual(states(hand))
    expect(waiting(next, 'groceries')).toBe(waiting(document, 'groceries') - 6240)
  })

  it('card money that went by way of the main balance', () => {
    const document = make(), at = '2026-11-28T09:00:00.000Z', moves = [bankMove('out', 'groceries', -6240, '2026-11-27T12:00:00.000Z'), bankMove('in', 'amex-pot', 6240, at)]
    const next = applyBank(document, bank({ groceries: 300000, 'amex-pot': 36025 }, moves), TODAY)
    expect(states(next)).toEqual(states(typed(recordMove(document, 'amex', ['AT268000000000000000026'], new Date(at), 'hand'), { groceries: 300000, 'amex-pot': 36025 })))
    expect(withoutBank(document, next)).toStrictEqual(document)
  })

  it('the card paid', () => {
    const document = make(), at = '2026-12-05T09:00:00.000Z', planned = { kind: 'planned' as const, statementKey: BILL }
    const data = bank({ 'amex-pot': 100 }, [bankMove('paid', 'amex-pot', -64962, at)])
    const hand = typed(setSettleTick(document, BILL, SETTLE_PAY_KEY, 64962, new Date(at)), { 'amex-pot': 100 })
    for (const names of [{ paid: { name: 'pay-card' as const, planned } }, { paid: answer(planned) }]) expect(states(apply(document, data, names))).toEqual(states(hand))
    // Ticked already, by an upload or by hand: nothing more is made.
    const ticked = setSettleTick(document, BILL, SETTLE_PAY_KEY, 60000, new Date(at))
    expect(apply(ticked, data, { paid: { name: 'pay-card', planned } }).card!.statements).toEqual(ticked.card!.statements)
  })

  it('money moved between two pots, or out of what one carried over', () => {
    const document = make(), at = '2026-12-05T09:00:00.000Z'
    const pots = { groceries: 300000, holidays: 300000 }
    const pair = bank(pots, bankPair('pair', 'groceries', 'holidays', 700, at))
    const hand = typed(recordPotMove(document, { id: 'hand', from: pot('groceries'), to: pot('holidays'), pence: 700 }, new Date(at)), pots)
    expect(states(apply(document, pair, { pair: { name: 'between-pots' } }))).toEqual(states(hand))
    const half = bank(pots, [bankMove('half', 'holidays', 700, at)])
    expect(states(apply(document, half, { half: answer({ kind: 'between-pots', otherPotId: 'groceries' }) }))).toEqual(states(hand))
    const out = bank(pots, [bankMove('out', 'groceries', -900, at)])
    expect(states(apply(document, out, { out: answer({ kind: 'from-carry-over' }) }))).toEqual(states(typed(addMovedOut(document, 'groceries', { pence: 900, at }), pots)))
  })

  it.each([['spent', 'spent-outside'], ['other', 'other']] as const)('a move answered %s', (kind, reason) => {
    const document = make(), data = bank({ groceries: 300000 }, [bankMove('out', 'groceries', -3000, '2026-12-05T09:00:00.000Z')])
    const hand = typed(document, { groceries: 300000 }, NOW, { reason, ...kind === 'spent' ? { short: { pence: 3000, alreadyOut: {} } } : {} })
    expect(states(apply(document, data, { out: answer({ kind }) }))).toEqual(states(hand))
  })

  it.each([{ name: 'round-up' }, { name: 'bill' }, { name: 'covered-by-tick' }, answer({ kind: 'outside' }), answer({ kind: 'ask' }), answer({ kind: 'untracked-pot' }), {}] as const)('nothing, for one that only changes the balance: %j', name => {
    const document = make(), data = bank({ groceries: 300000 }, [bankMove('out', 'groceries', -3000, '2026-12-05T09:00:00.000Z')])
    expect(states(apply(document, data, { out: name }))).toEqual(states(typed(document, { groceries: 300000 })))
  })
})

it('leaves a pot that isn’t linked to its own tick', () => {
  const document = baselineWithMainPot('bills')
  const tick = setStepTick(document, '2026-12', 'ada:move:holidays', 5000, new Date('2026-12-09T21:00:00.000Z'), 'ada')
  const next = apply(tick, bank({ bills: 70000 }))
  expect(potBalance(next, 'holidays', TODAY)).toEqual(potBalance(tick, 'holidays', TODAY))
  expect(next.ticks).toEqual(tick.ticks)
  expect(accountBalance(next, 'joint')).toBe(70000)
})

describe('sharing the bank’s money out over purchases', () => {
  const day = (date: number, time = '09:00') => `2026-12-${String(date).padStart(2, '0')}T${time}:00.000Z`
  const into = (id: string, pence: number, at: string, from = 'groceries') => pence > 0 ? bankPair(id, from, 'amex-pot', pence, at) : bankPair(id, 'amex-pot', from, -pence, at)
  /** Groceries' moves into the Amex pot, which holds what they come to, or `holds`. */
  function moved(document: BudgetDocument, rows: Array<[string, number, string, string?]>, holds?: number) {
    const moves = rows.flatMap(([id, pence, at, from]) => into(id, pence, at, from))
    return apply(document, bank({ groceries: 30000, holidays: 5000, 'amex-pot': holds ?? rows.reduce((sum, row) => sum + row[1], 0) }, moves), Object.fromEntries(rows.map(([id]) => [id, SET_ASIDE])))
  }
  const two = () => withCard([bought('second', '2026-12-04', 8000, pot('groceries')), bought('first', '2026-12-03', 4000, pot('groceries'))])

  it('covers the oldest first, and dates each at the move that completed it', () => {
    const all = moved(two(), [['a', 5000, day(5)], ['b', 7000, day(6)]])
    expect(amex(all)).toMatchObject({ shouldHoldPence: 12000, toMovePence: 0, toMove: 0, state: 'matches' })
    expect(all.card!.moves).toEqual([
      { id: 'bank:made-up:a', cardId: 'amex', at: day(5), transactions: [{ transactionId: 'first', lines: [{ destination: pot('groceries'), amountPence: 4000 }] }] },
      { id: 'bank:made-up:b', cardId: 'amex', at: day(6), transactions: [{ transactionId: 'second', lines: [{ destination: pot('groceries'), amountPence: 8000 }] }] },
    ])
    const some = moved(two(), [['a', 5000, day(5)]])
    expect(amex(some)).toMatchObject({ shouldHoldPence: 5000, toMovePence: 7000, state: 'matches' })
    expect(toMove(some, 'amex', undefined, TODAY)).toMatchObject([{ transaction: { id: 'second' }, pence: 7000, changed: false, partMoved: true }])
    expect(waiting(some, 'groceries')).toBe(7000)
  })

  it('lists money held ahead in the order it moved, whichever pot was linked first', () => {
    const moves = [...bankPair('late', 'bills', 'amex-pot', 1000, day(7)), ...bankPair('early', 'holidays', 'amex-pot', 2000, day(5)), ...bankPair('same', 'groceries', 'amex-pot', 3000, day(7))]
    const pots = ['bills', 'groceries', 'holidays', 'amex-pot'], from = (order: string[]) => apply(withCard([]), bank(Object.fromEntries(order.map(potId => [potId, 6000])), moves), { late: SET_ASIDE, early: SET_ASIDE, same: SET_ASIDE }).card!.movedAhead!.from
    expect(from(pots).map(row => row.source)).toEqual([pot('holidays'), pot('bills'), pot('groceries')])
    expect(from([...pots].reverse())).toEqual(from(pots))
  })

  it('holds what’s left over for purchases sorted later, with nothing to do', () => {
    const document = two(), early = moved(document, [['a', 5000, day(5)], ['b', 10000, day(6)]])
    expect(amex(early)).toMatchObject({ state: 'matches', gapPence: 0, movedAheadPence: 3000, shouldHoldPence: 15000 })
    expect(gapTask(early)).toBe(false)
    expect(early.card!.movedAhead).toEqual({ cardId: 'amex', from: [{ source: pot('groceries'), pence: 3000, at: day(6) }], people: [], uncounted: ['bank:made-up:b'] })
    // The pot's own sum has it as already moved.
    const parts = potLines(early, '2026-12', TODAY).find(line => line.potId === 'groceries')!.monzo!, sum = potSum(early, 'groceries', '2026-12', TODAY)
    expect(sum.movedAheadPence).toBe(3000)
    expect(sum.notExplainedPence).toBe(potSum(typed(document, { groceries: 30000 }), 'groceries', '2026-12', TODAY).notExplainedPence! + 12000 + 3000)
    expect(Object.values(parts.parts).reduce((total, pence) => total + pence, 0)).toBe(parts.expected)
    const later = withCard([...document.card!.transactions, bought('third', '2026-12-08', 3000, pot('groceries'))])
    const sorted = moved(later, [['a', 5000, day(5)], ['b', 10000, day(6)]])
    expect(amex(sorted)).toMatchObject({ state: 'matches', toMovePence: 0, shouldHoldPence: 15000 })
    expect(sorted.card).not.toHaveProperty('movedAhead')
  })

  it('never gives one pot’s money to another', () => {
    const next = moved(two(), [['a', 5000, day(5), 'holidays']])
    expect(amex(next)).toMatchObject({ toMovePence: 12000, movedAheadPence: 5000, state: 'matches' })
  })

  it('takes a refund off what the same pot still has to move, and sends the rest back', () => {
    const offset = withCard([bought('refund', '2026-12-02', -2000, pot('groceries')), bought('shop', '2026-12-03', 8000, pot('groceries'))])
    expect(amex(moved(offset, [['a', 6000, day(5)]]))).toMatchObject({ toMove: 0, toMovePence: 0, shouldHoldPence: 6000, state: 'matches' })

    const paidIn: Array<[string, number, string]> = [['a', 4000, day(4)]]
    const back = [bought('shop', '2026-12-03', 4000, pot('groceries')), bought('refund', '2026-12-06', -1500, pot('groceries'))]
    expect(movesModel(moved(withCard(back), paidIn), TODAY)).toMatchObject({ intoPence: 0, backPence: 1500 })
    expect(amex(moved(withCard(back), [...paidIn, ['b', -1500, day(7)]]))).toMatchObject({ toMove: 0, shouldHoldPence: 2500, state: 'matches' })
    const more = withCard([...back, bought('more', '2026-12-07', 4000, pot('groceries'))])
    expect(movesModel(moved(more, paidIn), TODAY)).toMatchObject({ intoPence: 2500, backPence: 0 })
    expect(amex(moved(more, [...paidIn, ['b', 2500, day(8)]]))).toMatchObject({ toMove: 0, state: 'matches' })
  })

  it('clears a refund when it goes back, though its purchase was moved by hand', () => {
    const document = recordMove(withCard([bought('shop', '2026-12-03', 4000, pot('groceries')), bought('refund', '2026-12-06', -1500, pot('groceries'))]), 'amex', ['shop'], new Date(day(4)), 'hand')
    const next = moved(document, [['b', -1500, day(7)]], 2500)
    expect(amex(next)).toMatchObject({ toMove: 0, shouldHoldPence: 2500, state: 'matches' })
    expect(next.card!.moves!.map(move => move.at)).toEqual([day(4), day(7)])
  })

  it('doesn’t let money that paid the buffer back use up a move to the Amex pot', () => {
    const paid = setSettleTick(withCard([bought('fronted', '2026-11-20', 3000, pot('groceries'), BILL), bought('shop', '2026-12-03', 3000, pot('groceries'))]), BILL, SETTLE_PAY_KEY, 3000, new Date(day(1)))
    paid.card!.fronts = [{ id: 'front', cardId: 'amex', statementKey: BILL, at: day(1), source: main, transactions: [{ transactionId: 'fronted', pence: 3000 }] }]
    expect(amex(moved(recordMove(paid, 'amex', ['fronted'], new Date(day(6)), 'hand'), [['a', 3000, day(5)]]))).toMatchObject({ toMove: 0, state: 'matches' })
  })

  it('undoes money moved ahead when it comes back out', () => {
    const next = moved(two(), [['a', 15000, day(5)], ['b', -3000, day(6)]])
    expect(amex(next)).toMatchObject({ toMove: 0, shouldHoldPence: 12000, state: 'matches' })
    expect(next.card).not.toHaveProperty('movedAhead')
  })

  it('leaves out what the buffer covered, what was covered another way, and what’s sorted to the Amex pot itself', () => {
    const rows = [bought('fronted', '2026-11-20', 3000, pot('groceries'), BILL), bought('dismissed', '2026-11-21', 2000, pot('groceries'), BILL), bought('own', '2026-12-02', 700, pot('amex-pot')), bought('shop', '2026-12-03', 4000, pot('groceries'))]
    const paidAt = new Date(day(1)), document = setSettleTick(withCard(rows), BILL, SETTLE_PAY_KEY, 5000, paidAt)
    document.card!.fronts = [{ id: 'front', cardId: 'amex', statementKey: BILL, at: day(1), source: main, transactions: [{ transactionId: 'fronted', pence: 3000 }] }]
    const next = moved(dismissMove(document, 'dismissed', 'pot:groceries', 'ada', new Date(day(2))), [['a', 4000, day(5)]], 4700)
    expect(toMove(next, 'amex', undefined, TODAY).map(row => [row.transaction.id, !!row.front])).toEqual([['fronted', true]])
    expect(next.card!.moves!.flatMap(move => move.transactions.map(row => row.transactionId))).toEqual(['own', 'shop'])
    expect(amex(next).toMovePence).toBe(3000)
  })

  it('leaves a purchase covered another way alone when the bank’s own payment is what paid its bill', () => {
    const paid = setSettleTick(withCard([bought('dismissed', '2026-11-21', 2000, pot('groceries'), BILL), bought('shop', '2026-12-03', 4000, pot('groceries'))]), BILL, SETTLE_PAY_KEY, 2000, new Date(day(1)))
    const document = dismissMove(paid, 'dismissed', 'pot:groceries', 'ada', new Date(day(2)))
    delete document.card!.statements[BILL]
    const data = bank({ groceries: 30000, 'amex-pot': 2000 }, [bankMove('paid', 'amex-pot', -2000, day(1)), ...into('a', 4000, day(5))])
    const next = apply(document, data, { a: SET_ASIDE, paid: { name: 'pay-card', planned: { kind: 'planned', statementKey: BILL } } })
    expect(next.card!.moves!.flatMap(move => move.transactions.map(row => row.transactionId))).toEqual(['shop'])
    expect(amex(next).toMove).toBe(0)
  })

  it('asks for a purchase again from the pot it’s re-sorted to, and holds the money on the one it left', () => {
    const next = moved(withCard([bought('first', '2026-12-03', 4000, pot('holidays'))]), [['a', 4000, day(5)]])
    expect(toMove(next, 'amex', undefined, TODAY)).toMatchObject([{ pence: 4000, changed: false }])
    expect(next.card!.movedAhead!.from).toEqual([{ source: pot('groceries'), pence: 4000, at: day(5) }])
  })

  it('doesn’t count a move twice when it was also ticked by hand, whichever came first', () => {
    const rows = [bought('shop', '2026-12-03', 6000, pot('groceries')), bought('other', '2026-12-04', 6000, pot('groceries'))]
    for (const [ticked, sent] of [[day(5, '13:58'), day(5, '14:00')], [day(5, '14:00'), day(5, '13:58')]] as const) {
      const document = recordMove(withCard(rows), 'amex', ['shop'], new Date(ticked), 'hand')
      const next = moved(document, [['a', 6000, sent]])
      expect(amex(next)).toMatchObject({ shouldHoldPence: 6000, toMovePence: 6000, state: 'matches' })
      expect(next.card).not.toHaveProperty('movedAhead')
    }
  })

  it('doesn’t let a tick for a transfer from before the pot was linked use up a later one', () => {
    const document = recordMove(withCard([bought('shop', '2026-12-03', 6000, pot('groceries')), bought('later', '2026-12-07', 6000, pot('groceries'))]), 'amex', ['shop'], new Date(day(5)), 'hand')
    expect(amex(moved(document, [['a', 6000, day(8)]], 12000))).toMatchObject({ shouldHoldPence: 12000, toMovePence: 0, state: 'matches' })
  })

  it('starts from what was already moved when the pot was linked', () => {
    const data = bank({ groceries: 30000, 'amex-pot': 5000 })
    data.links.find(link => link.potId === 'groceries')!.movedBeforePence = 5000
    expect(amex(apply(two(), data))).toMatchObject({ shouldHoldPence: 5000, toMovePence: 7000, state: 'matches' })
    const held = bank({ groceries: 30000, 'amex-pot': 5000 })
    held.links.find(link => link.potId === 'amex-pot')!.heldAtStartPence = 5000
    expect(apply(two(), held).card!.movedAhead!.from).toEqual([{ source: main, pence: 5000, at: '2026-11-01T09:00:00.000Z' }])
    expect(amex(apply(two(), held))).toMatchObject({ toMovePence: 12000, movedAheadPence: 5000, state: 'matches' })
  })

  it.each([['its account', baselineDocument, main], ['a main pot', () => baselineWithMainPot('bills'), pot('bills')]] as const)('counts money from the main balance towards purchases sorted to %s', (_, make, source) => {
    const document = withCard([bought('sofa', '2026-12-07', 2500, main), bought('shop', '2026-12-03', 4000, pot('groceries'))], make)
    const data = bank({ 'amex-pot': 8000 }, [bankMove('a', 'amex-pot', 8000, day(5))])
    const next = apply(document, data, { a: SET_ASIDE })
    expect(amex(next)).toMatchObject({ toMovePence: 4000, movedAheadPence: 5500, state: 'matches' })
    expect(next.card!.movedAhead!.from).toEqual([{ source, pence: 5500, at: day(5) }])
  })

  it('takes money back to the main balance only when it was refunds', () => {
    const document = withCard([bought('sofa', '2026-12-03', 5000, main), bought('refund', '2026-12-06', -1600, main)])
    const data = bank({ 'amex-pot': 3400 }, [bankMove('a', 'amex-pot', 5000, day(4)), bankMove('b', 'amex-pot', -1600, day(7))])
    expect(movesModel(apply(document, data, { a: SET_ASIDE }), TODAY).backPence).toBe(1600)
    expect(amex(apply(document, data, { a: SET_ASIDE, b: answer({ kind: 'refund-back' }) }))).toMatchObject({ toMove: 0, state: 'matches' })
    expect(movesModel(apply(document, data, { a: SET_ASIDE, b: answer({ kind: 'extra-out' }) }), TODAY).backPence).toBe(1600)
  })

  it('shares one payment from a linked account over all its pots', () => {
    const document = withCard([bought('book', '2026-12-03', 4000, pot('ada-spend')), bought('gift', '2026-12-04', 2500, { kind: 'account', accountId: 'ada' }), bought('shop', '2026-12-02', 1000, pot('groceries'))])
    const sent = (pence: number) => bank({ 'ada-spend': 100, 'amex-pot': pence }, [bankMove('across', 'amex-pot', pence, day(5), { fromOtherAccount: true, sentBy: 'ada' })])
    expect(amex(apply(document, sent(6500), { across: SET_ASIDE }))).toMatchObject({ toMovePence: 1000, state: 'matches' })
    const more = apply(document, sent(7000), { across: SET_ASIDE })
    expect(amex(more)).toMatchObject({ toMovePence: 1000, movedAheadPence: 500 })
    expect(more.card!.movedAhead!.from).toEqual([{ source: { kind: 'account', accountId: 'ada' }, pence: 500, at: day(5) }])
  })

  it('keeps to one pot’s balance: left goes down by what leaves it, and not for Amex money moved', () => {
    const document = groceriesHousehold()
    const left = (pence: number, moves: BankMove[], names: Names) => potLeft(apply(document, { ...bank({ groceries: pence, 'amex-pot': 7000 }, moves) }, names, TESTKIT_TODAY), 'groceries', MONTH, TESTKIT_TODAY)
    expect(left(18000, [], {})).toEqual({ leftPence: 10000, budgetLeft: 25000 })
    const cash = [bankMove('cash', 'groceries', -2000, day(9))]
    expect(left(16000, cash, {})).toEqual({ leftPence: 8000, budgetLeft: 25000 })
    expect(left(16000, cash, { cash: answer({ kind: 'spent' }) })).toEqual({ leftPence: 8000, budgetLeft: 25000 })
    expect(left(10000, into('a', 8000, day(9)), { a: SET_ASIDE })).toEqual({ leftPence: 10000, budgetLeft: 25000 })
  })
})

describe('whether the Amex pot matches', () => {
  const day = (date: number, time = '09:00') => `2026-12-${String(date).padStart(2, '0')}T${time}:00.000Z`
  const recorded = (rows: CardTransaction[], ids: string[], at: string) => recordMove(withCard(rows), 'amex', ids, new Date(at), `hand-${at}`)
  const FROM_BEN = { fromOtherAccount: true, sentBy: 'ben' }, TICK = { name: 'covered-by-tick' } as const

  it('is cleared by a top-up from the main balance', () => {
    const document = recorded([bought('shop', '2026-11-01', 50000, pot('groceries'))], ['shop'], '2026-11-02T09:00:00.000Z')
    expect(amex(apply(document, bank({ 'amex-pot': 45800 })))).toMatchObject({ state: 'short', gapPence: -4200 })
    const next = apply(document, bank({ 'amex-pot': 50000 }, [bankMove('top-up', 'amex-pot', 4200, day(5))]), { 'top-up': SET_ASIDE })
    expect(amex(next)).toMatchObject({ state: 'matches', shouldHoldPence: 50000 })
    expect(amex(next)).not.toHaveProperty('movedAheadPence')
  })

  it('counts a top-up recorded by hand once', () => {
    const document = recordGapMove(withCard([bought('sofa', '2026-12-07', 4200, main)]), 'amex', -4200, new Date(day(5)), 'top-up:1', main)
    const next = apply(document, bank({ 'amex-pot': 4200 }, [bankMove('top-up', 'amex-pot', 4200, day(5, '09:10'))]), { 'top-up': SET_ASIDE })
    expect(next.card).not.toHaveProperty('movedAhead')
    expect(amex(next).toMovePence).toBe(4200)
  })

  const bens = [bought('coat', '2026-12-03', 6000, pot('ben-spend'))]
  it.each([['one transfer', [6000]], ['two', [5500, 500]]])('counts Ben’s tick and his money once, sent in %s', (_, parts) => {
    const moves = parts.map((pence, index) => bankMove(`ben-${index}`, 'amex-pot', pence, day(5, `20:0${index}`), FROM_BEN)), names = Object.fromEntries(moves.map(move => [move.providerId, TICK]))
    for (const at of [day(5, '19:58'), day(5, '21:00')]) expect(apply(recorded(bens, ['coat'], at), bank({ 'amex-pot': 6000 }, moves), names).card).not.toHaveProperty('movedAhead')
    expect(amex(apply(recorded(bens, ['coat'], day(5, '19:58')), bank({ 'amex-pot': 6000 }, moves), names))).toMatchObject({ state: 'matches', shouldHoldPence: 6000 })
  })

  it('holds Ben’s money under his name until he ticks it, days later', () => {
    const rows = [bought('coat', '2026-12-03', 20000, pot('ben-spend'))], data = bank({ 'amex-pot': 20000 }, [bankMove('ben', 'amex-pot', 20000, day(4), FROM_BEN)], day(4, '10:00'))
    for (const today of ['2026-12-04', '2026-12-06', '2026-12-09']) {
      const next = apply(withCard(rows), data, { ben: TICK }, today)
      expect(amex(next, today)).toMatchObject({ state: 'matches', waitingForTick: [{ personId: 'ben', pence: 20000 }], toMovePence: 20000 })
      expect(next.card!.movedAhead!.from).toEqual([])
    }
    const ticked = amex(apply(recorded(rows, ['coat'], day(9)), data, { ben: TICK }))
    expect(ticked).toMatchObject({ state: 'matches', toMovePence: 0 })
    expect(ticked).not.toHaveProperty('waitingForTick')
  })

  it('matches while money sent back to Ben waits for his tick', () => {
    const rows = [...bens, bought('returned', '2026-12-06', -1600, pot('ben-spend'))], paid = recorded(rows, ['coat'], day(4))
    const data = bank({ 'ada-spend': 100, 'amex-pot': 4400 }, [bankMove('in', 'amex-pot', 6000, day(4), FROM_BEN), bankMove('back', 'amex-pot', -1600, day(7))]), names = { in: TICK, back: answer({ kind: 'outside' }) }
    expect(amex(apply(paid, data, names))).toMatchObject({ state: 'matches', waitingForTick: [{ personId: 'ben', pence: -1600 }] })
    expect(amex(apply(recordMove(paid, 'amex', ['returned'], new Date(day(8)), 'back'), data, names))).toMatchObject({ state: 'matches', shouldHoldPence: 4400 })
  })

  it('matches with a top-up at Pay, before and after the bill is paid', () => {
    const document = withCard([bought('shop', '2026-11-20', 40000, pot('groceries'), BILL), bought('unsorted', '2026-11-21', 10000, undefined, BILL)])
    const before = [...bankPair('a', 'groceries', 'amex-pot', 40000, day(1)), bankMove('top-up', 'amex-pot', 10000, day(2))], names = { a: SET_ASIDE, 'top-up': SET_ASIDE }
    expect(amex(apply(document, bank({ groceries: 5000, 'amex-pot': 50000 }, before), names))).toMatchObject({ state: 'matches', movedAheadPence: 10000 })
    const paid = bank({ groceries: 5000, 'amex-pot': 0 }, [...before, bankMove('paid', 'amex-pot', -50000, day(3))])
    const next = apply(document, paid, { ...names, paid: { name: 'pay-card', planned: { kind: 'planned', statementKey: BILL } } })
    expect(amex(next)).toMatchObject({ state: 'matches', shouldHoldPence: 0 })
    // What the records say, and what the bill still owes, are as by hand.
    const hand = setSettleTick(recordMove(document, 'amex', ['shop'], new Date(day(1)), 'hand'), BILL, SETTLE_PAY_KEY, 50000, new Date(day(3)))
    expect([shouldHold(next, 'amex'), floatOutstanding(next, 'amex')]).toEqual([shouldHold(hand, 'amex'), floatOutstanding(hand, 'amex')])
  })

  it('still says when it’s short, or has more than the bank’s moves explain', () => {
    const document = withCard([bought('shop', '2026-12-03', 4000, pot('groceries'))]), moves = bankPair('a', 'groceries', 'amex-pot', 5000, day(5))
    expect(amex(apply(document, bank({ groceries: 0, 'amex-pot': 3000 }, moves), { a: SET_ASIDE }))).toMatchObject({ state: 'short', gapPence: -1000 })
    expect(amex(apply(document, bank({ groceries: 0, 'amex-pot': 9000 }, moves), { a: SET_ASIDE }))).toMatchObject({ state: 'extra', gapPence: 4000, movedAheadPence: 1000 })
  })

  it('adds nothing to the bank’s reading for what was covered another way since', () => {
    const paid = setSettleTick(withCard([bought('shop', '2026-11-20', 4000, pot('groceries'), BILL)]), BILL, SETTLE_PAY_KEY, 4000, new Date(day(1)))
    const document = dismissMove(paid, 'shop', 'pot:groceries', 'ada', new Date('2026-12-09T21:00:00.000Z'))
    expect(amex(apply(document, bank({ 'amex-pot': -4000 })))).toMatchObject({ holdsPence: -4000, gapPence: -4000 })
  })
})

describe.each(HOUSEHOLDS)('spent outside the card, with %s', (_, make) => {
  // Pay last landed on 30 November.
  const outs = (...rows: Array<[string, number, string]>) => rows.map(([id, pence, at]) => bankMove(id, 'groceries', -pence, at))
  const shown = (document: BudgetDocument) => {
    const lines = potLines(document, '2026-12', TODAY)
    const checks = potChecks(document, lines, TODAY).accounts.flatMap(account => account.rows).find(row => row.key === 'groceries')!.outsidePence
    return [lines.find(row => row.potId === 'groceries')!.outsidePence, checks, householdState(document, TODAY, 'both').spending!.pots.find(row => row.potId === 'groceries')!.outsidePence]
  }
  const spent = answer({ kind: 'spent' }), one = outs(['a', 3000, '2026-12-05T09:00:00.000Z'])

  it('is what was answered, wherever it’s shown', () => {
    expect(shown(apply(make(), bank({ groceries: 30000 }, one), { a: spent }))).toEqual([3000, 3000, 3000])
    const more = outs(['a', 3000, '2026-12-05T09:00:00.000Z'], ['b', 1200, '2026-12-06T09:00:00.000Z'], ['c', 900, '2026-11-20T09:00:00.000Z'], ['d', 1500, '2026-12-07T09:00:00.000Z'])
    expect(shown(apply(make(), bank({ groceries: 30000 }, more), { a: spent, b: spent, c: spent }))).toEqual([4200, 4200, 4200])
    expect(shown(apply(make(), bank({ groceries: 30000 }, more), { a: spent, b: answer({ kind: 'other' }) }))).toEqual([undefined, undefined, undefined])
  })

  it('isn’t moved by a top-up, or by a bill marked paid from the pot', () => {
    let document = recordGapMove(make(), 'amex', -2000, new Date('2026-12-08T09:00:00.000Z'), 'top-up:1', main)
    for (const inBalance of [true, false]) document = recordBillPayment(document, { itemId: inBalance ? 'item-03' : 'item-06', month: '2026-12', date: '2026-12-08', pence: 1000, source: pot('groceries'), inBalance }, new Date(`2026-12-09T21:${inBalance ? 30 : 10}:00.000Z`))
    expect(shown(apply(document, bank({ groceries: 30000 }, one), { a: spent }))).toEqual([3000, 3000, 3000])
  })

  it('stays after leaving the bank', () => {
    const document = make(), data = bank({ groceries: 30000 }, one)
    expect(shown(leave(document, data, { a: spent }, new Date('2026-12-09T21:00:00.000Z')))).toEqual([3000, 3000, 3000])
  })
})

describe('a day before the reading', () => {
  it('has the budget as saved, moves and all', () => {
    const document = baselineDocument(), data = bank({ groceries: 30000, 'amex-pot': 100 }, bankPair('a', 'groceries', 'amex-pot', 6240, '2026-11-28T09:00:00.000Z'))
    expect(applyBank(document, data, '2026-12-08', named(document, data, { a: SET_ASIDE }))).toBe(document)
  })
})

/** A payday at the bank, card money moved, the bill paid, a pair, a carry-over lowered and £30 moved ahead. */
function busy(make: () => BudgetDocument) {
  const document = withCard([bought('old', '2026-11-20', 60000, pot('groceries'), BILL), bought('shop', '2026-12-02', 50000, pot('groceries')), bought('trip', '2026-12-03', 8000, pot('holidays')), bought('part', '2026-12-04', 1000, pot('holidays')), bought('own', '2026-12-04', 300, pot('amex-pot'))], make)
  const steps = paydaySteps(monthPaydayPlans(document, '2026-12').plans).filter(step => step.potId && ['bills', 'groceries', 'holidays'].includes(step.potId))
  const moves = [
    ...steps.map(step => bankMove(step.key, step.potId!, step.amountPence, '2026-11-30T09:00:00.000Z')),
    ...bankPair('old-move', 'groceries', 'amex-pot', 60000, '2026-11-25T09:00:00.000Z'), ...bankPair('one', 'groceries', 'amex-pot', 20000, '2026-12-05T09:00:00.000Z'), ...bankPair('two', 'groceries', 'amex-pot', 33000, '2026-12-06T09:00:00.000Z'),
    ...bankPair('three', 'holidays', 'amex-pot', 9000, '2026-12-06T10:00:00.000Z'), bankMove('paid', 'amex-pot', -60000, '2026-12-01T09:00:00.000Z'),
    ...bankPair('pair', 'bills', 'holidays', 700, '2026-12-07T09:00:00.000Z'), bankMove('carried', 'groceries', -900, '2026-12-07T10:00:00.000Z'), bankMove('cash', 'groceries', -1100, '2026-12-07T11:00:00.000Z'),
  ]
  const names: Names = {
    ...Object.fromEntries(steps.map(step => [step.key, { name: 'payday' as const, planned: { kind: 'planned' as const, month: '2026-12', stepKey: step.key } }])),
    'old-move': SET_ASIDE, one: SET_ASIDE, two: SET_ASIDE, three: SET_ASIDE, paid: { name: 'pay-card', planned: { kind: 'planned', statementKey: BILL } },
    pair: { name: 'between-pots' }, carried: answer({ kind: 'from-carry-over' }), cash: answer({ kind: 'spent' }),
  }
  return { document, names, steps, data: bank({ bills: 70000, groceries: 30000, holidays: 5000, 'amex-pot': 62300 }, moves) }
}

describe.each(HOUSEHOLDS)('leaving the bank, with %s', (_, make) => {
  const { document, data, names, steps } = busy(make), now = new Date('2026-12-09T21:00:00.000Z')
  const applied = apply(document, data, names)
  const kept = leave(document, data, names, now)

  it('leaves the same balances, the same steps done and nothing to move', () => {
    expect(amex(applied)).toMatchObject({ state: 'matches', movedAheadPence: 3000, toMove: 0, shouldHoldPence: 62300 })
    expect(amex(kept)).toMatchObject({ state: 'extra', gapPence: 3000, toMove: 0 })
    expect(steps.length).toBeGreaterThan(1)
    for (const step of steps) expect(stepStatus(kept.ticks!['2026-12'], step.key, step.amountPence).state).toBe('done')
    for (const { id } of document.budget.pots) expect([id, potBalance(kept, id, TODAY).balancePence, waiting(kept, id)]).toEqual([id, potBalance(applied, id, TODAY).balancePence, waiting(applied, id)])
    expect(kept.card!.statements[BILL]).toMatchObject({ settledAt: '2026-12-01T09:00:00.000Z' })
  })

  it('can be saved, with nothing of the bank’s in it', () => {
    expect(JSON.stringify(kept)).not.toContain(BANK_MARK)
    expect(JSON.stringify(kept)).not.toMatch(/confirmedAt|movedAhead/)
    expect(decodeBudgetDocument(JSON.parse(JSON.stringify(kept)))).toEqual(kept)
    expect(checkedOf(kept, 'groceries')).toMatchObject({ pence: 30000, by: 'ada', at: checkedOf(applied, 'groceries')!.at, reason: 'spent-outside' })
  })

  it('gives the same again, done twice or with the bank’s moves still there', () => {
    expect(leave(kept, data, names, now)).toEqual(kept)
    expect(states(applyBank(kept, data, TODAY, named(kept, data, names)))).toEqual(states(applied))
    expect(leave(document, { links: [], readings: [], moves: [] }, {}, now)).toBe(document)
  })
})

describe('saving an edit', () => {
  it('keeps every edit and nothing of the bank’s', () => {
    const { document, data, names } = busy(baselineDocument)
    document.card!.transactions.push(bought('new', '2026-12-08', 1234), bought('newer', '2026-12-08', 2345))
    const edit = (from: BudgetDocument) => {
      let next = sortTransaction(from, 'new', [{ amountPence: 1234, destination: pot('groceries') }], new Date(NOW))
      next = addRule(next, { contains: 'NEWER', destination: pot('bills') }, new Date(NOW), 'rule').document
      next = setStepTick(next, '2026-12', 'ben:move:ben-spend', 5000, new Date(NOW), 'ben')
      next = setStepTick(setStepTick(next, '2026-12', 'ada:move:ada-spend', 100, new Date(NOW)), '2026-12', 'ada:move:ada-spend', null)
      return setSettleTick(next, OPEN, SETTLE_PAY_KEY, 77, new Date(NOW))
    }
    const back = withoutBank(document, edit(apply(document, data, names)))
    expect(back).toEqual(edit(document))
    expect(JSON.stringify(back)).not.toMatch(/bank:|movedAhead|confirmedAt/)
    expect(decodeBudgetDocument(JSON.parse(JSON.stringify(back)))).not.toBeNull()
  })

  it.each([
    ['a set-aside move', (document: BudgetDocument) => { document.card!.moves![0]!.id = 'bank:x:1' }],
    ['a move between pots', (document: BudgetDocument) => { document.card!.potMoves = [{ id: 'bank:x:1', at: NOW, from: pot('bills'), to: pot('groceries'), pence: 1 }] }],
    ['a top-up', (document: BudgetDocument) => { document.card!.gapMoves = [{ id: 'bank:x:1', cardId: 'amex', at: NOW, pence: 1, destination: main }] }],
    ['money out of a carry-over', (document: BudgetDocument) => { document.card!.pots.groceries!.movedOut = [{ id: 'bank:x:1', at: NOW, pence: 1 }] }],
    ['a payday tick', (document: BudgetDocument) => { document.ticks = { '2026-12': { 'ada:move:bills': { amountPence: 1, at: NOW, by: 'bank:x' } } } }],
    ['a Pay tick', (document: BudgetDocument) => { document.card!.statements[BILL]!.ticks = { [SETTLE_PAY_KEY]: { amountPence: 1, at: NOW, by: 'bank:x' } } }],
    ['a pot’s check', (document: BudgetDocument) => { document.card!.pots.groceries!.checkedBalance!.by = 'bank:x' }],
    ['a main balance’s check', (document: BudgetDocument) => { document.card!.accounts = { joint: { checkedBalance: { pence: 1, at: NOW, by: 'bank:x' } } } }],
    ['money held ahead', (document: BudgetDocument) => { document.card!.movedAhead = { cardId: 'amex', from: [], people: [] } }],
  ])('refuses a budget with the bank’s mark on %s, and not in a description', (_, mark) => {
    const document = baselineDocument()
    document.card!.transactions[0]!.description = 'bank:x transfer'
    expect(decodeBudgetDocument(JSON.parse(JSON.stringify(document)))).not.toBeNull()
    mark(document)
    expect(decodeBudgetDocument(JSON.parse(JSON.stringify(document)))).toBeNull()
  })
})

describe('any mix of the bank’s moves and records made by hand', () => {
  let seed = 91226
  const random = (below: number) => { seed = seed * 48271 % 2147483647; return Math.floor(seed / 2147483647 * below) }
  const time = () => new Date(Date.UTC(2026, 10, 25) + random(15 * 24 * 60) * 60_000).toISOString()
  const POTS = ['bills', 'groceries', 'holidays', 'ada-spend']

  it('keeps to the readings, saves nothing of its own, moves no money twice, and can be left', () => {
    let held = 0, part = 0, whole = 0
    for (let round = 0; round < 120; round++) {
      const mainPot = POTS[random(3)]!, some = <T>(most: number, make: (index: number) => T) => Array.from({ length: random(most) }, (_, index) => make(index))
      const place = () => random(5) ? pot(POTS[random(4)]!) : main
      let document = withCard(some(9, index => { const at = time(); return bought(`t${index}`, at.slice(0, 10), random(4) ? 100 + random(9000) : -100 - random(3000), place(), random(3) ? OPEN : BILL) }), random(2) ? () => baselineWithMainPot(mainPot) : baselineDocument)
      for (const row of document.card!.transactions) if (!random(4)) document = recordMove(document, 'amex', [row.id], new Date(time()), `hand-${row.id}`)
      if (!random(3)) document = recordGapMove(document, 'amex', -random(5000) - 1, new Date(time()), 'top-up:x', place())
      if (!random(3)) document = setStepTick(document, '2026-12', 'ada:move:bills', 5000, new Date('2026-12-09T22:00:00.000Z'))
      const names: Names = {}, moves: BankMove[] = []
      some(9, index => {
        const id = `m${index}`, at = time(), pence = 100 + random(9000), from = POTS[random(4)]!, kind = random(6)
        if (kind < 3) { moves.push(...random(4) ? bankPair(id, from, 'amex-pot', pence, at) : bankPair(id, 'amex-pot', from, pence, at)); names[id] = SET_ASIDE }
        else if (kind === 3) { moves.push(bankMove(id, 'amex-pot', pence, at)); names[id] = SET_ASIDE }
        else if (kind === 4) { moves.push(bankMove(id, 'amex-pot', pence, at, { fromOtherAccount: true, sentBy: random(2) ? 'ada' : 'ben' })); names[id] = moves.at(-1)!.sentBy === 'ada' ? SET_ASIDE : { name: 'covered-by-tick' } }
        else { moves.push(bankMove(id, from, -pence, at)); names[id] = answer({ kind: (['spent', 'from-carry-over', 'other'] as const)[random(3)]! }) }
      })
      const data = bank({ bills: random(90000), groceries: random(90000), holidays: random(90000), 'ada-spend': random(90000), 'amex-pot': random(90000) }, moves)
      const next = apply(document, data, names)
      const mine = listMoves(document, data).filter(move => names[move.key]!.name === 'set-aside')
      const bankIn = mine.reduce((sum, move) => sum + (move.potId === 'amex-pot' ? move.pence : -move.pence), 0)
      const derived = (next.card!.moves ?? []).filter(move => move.id.startsWith(BANK_MARK)).flatMap(move => move.transactions).flatMap(row => row.lines).reduce((sum, line) => sum + line.amountPence, 0)
      const ahead = (next.card!.movedAhead?.from ?? []).reduce((sum, row) => sum + row.pence, 0)
      // Without money back or hand records, every penny is on a purchase or held ahead.
      if (!document.card!.moves && !document.card!.gapMoves && mine.every(move => move.potId === 'amex-pot' ? move.pence > 0 : true)) { whole++; expect([round, derived + ahead]).toEqual([round, bankIn]) }
      if (ahead) held++
      const rows = toMove(next, 'amex', undefined, TODAY)
      if (rows.some(row => row.partMoved)) part++
      // Never more than a line has.
      const by = new Map(document.card!.transactions.map(row => [row.id, row.amountPence]))
      for (const row of rows) for (const line of row.lines) expect(Math.abs(line.amountPence)).toBeLessThanOrEqual(Math.abs(by.get(row.transaction.id)!))
      const kept = leave(document, data, names, new Date('2026-12-09T23:00:00.000Z'))
      expect(decodeBudgetDocument(JSON.parse(JSON.stringify(kept)))).not.toBeNull()
      expect(toMove(kept, 'amex', undefined, TODAY).map(row => [row.transaction.id, row.pence])).toEqual(rows.map(row => [row.transaction.id, row.pence]))
      for (const { id } of document.budget.pots) expect([round, id, potBalance(kept, id, TODAY).balancePence]).toEqual([round, id, potBalance(next, id, TODAY).balancePence])
      const again = applyBank(kept, data, TODAY, named(kept, data, names))
      expect([round, toMove(again, 'amex', undefined, TODAY).map(row => row.pence), shouldHold(again, 'amex'), again.card!.movedAhead]).toEqual([round, rows.map(row => row.pence), shouldHold(next, 'amex'), next.card!.movedAhead])
      expect(bufferBalance(again, TODAY)).toEqual(bufferBalance(next, TODAY))
    }
    expect(held).toBeGreaterThan(20)
    expect(part).toBeGreaterThan(10)
    expect(whole).toBeGreaterThan(10)
  })
})
