import { describe, expect, it } from 'vitest'
import { billSum } from './billSum'
import { decodeBudgetDocument, newBudgetDocument, type BudgetDocument } from './budgetDocument'
import { cardLoop, lentToPaidBills, loopMoveRows } from './cardLoop'
import { comingUp, monthCalendar } from './comingUp'
import { markWaiting, sortTransaction } from './cardSorting'
import { SETTLE_PAY_KEY, setSettleTick, settleWithoutFinal } from './cardStatements'
import { emptyCardTracker, type CardTransaction, type Front } from './cardTracker'
import { linkRefund, someGoingBackLines } from './expectingBack'
import { householdState } from './householdState'
import type { BudgetDestination } from './monthlyBudget'
import { dismissedMoves, dismissMove, holdRows, movesModel, tickAllMoves, tickMove, undoDismissal, untickMove } from './moves'
import { owes } from './owes'
import { checkPotBalance, potBalance } from './potBalances'
import { potReferences } from './potRemoval'
import { floatTopUpId, paidRecord } from './payFloat'
import { recordPayTopUp, undoPayTopUp } from './payTopUp'
import { potChecks } from './potChecks'
import { payCover } from './sectionsModel'
import { recordGapMove, setAsideCheck, shouldHold } from './setAsideCheck'
import { sortMove } from './sortPreview'

const OCT = 'amex:2026-10-24', NOV = 'amex:2026-11-24', DEC = 'amex:2026-12-24'
const TODAY = '2026-12-18'
const at = (date: string, hour = 9) => new Date(`${date}T${String(hour).padStart(2, '0')}:00:00Z`)
const pot = (potId: string): BudgetDestination => ({ kind: 'pot', potId })
const TREATS = 'pot:ada-treats'
const sortedTo = (destination: BudgetDestination, amountPence: number) => ({ sort: { lines: [{ amountPence, destination }], by: 'person' as const, at: 'x' } })
const tx = (id: string, date: string, amountPence: number, destination: BudgetDestination | null, statementKey = NOV): CardTransaction => ({
  id, cardId: 'amex', date, description: id.toUpperCase(), merchant: id.toUpperCase(), amountPence, kind: amountPence < 0 ? 'refund' : 'purchase', cardSuffix: '41001', personId: 'ada', statementKey, importedAt: 'x',
  ...destination ? sortedTo(destination, amountPence) : {},
})

/** November has £100.00 of groceries and December £200.00, all moved in, with `more` beside them. */
function household(...more: CardTransaction[]): BudgetDocument {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  document.workflow.setupComplete = true
  document.budget.categories = [{ id: 'c', name: 'Spending' }]
  document.budget.accounts = [
    { id: 'joint', name: 'Monzo Joint', provider: 'Monzo', ownerPersonIds: ['ada', 'ben'] },
    { id: 'ada-own', name: 'Monzo Ada', provider: 'Monzo', ownerPersonIds: ['ada'] },
    { id: 'ben-own', name: 'Monzo Ben', provider: 'Monzo', ownerPersonIds: ['ben'] },
  ]
  document.budget.pots = [
    { id: 'amex-pot', name: 'Amex', accountId: 'joint', kind: 'credit-card' }, { id: 'groceries', name: 'Groceries', accountId: 'joint' },
    { id: 'ada-treats', name: 'Treats', accountId: 'ada-own' }, { id: 'ada-main', name: 'Spending', accountId: 'ada-own', main: true }, { id: 'ben-treats', name: 'Treats', accountId: 'ben-own' },
  ]
  document.card = {
    ...emptyCardTracker(),
    cards: [{ id: 'amex', name: 'Amex', closeDay: 24, dueDaysAfterClose: 25, payFromAccountId: 'joint', cardholders: [{ suffix: '41001', personId: 'ada' }], setAside: { potId: 'amex-pot', fromCloseDate: '2026-11-24' } }],
    transactions: [tx('november', '2026-11-03', 10000, pot('groceries')), tx('december', '2026-12-02', 20000, pot('groceries'), DEC), ...more],
    moves: [{ id: 'm1', cardId: 'amex', at: '2026-12-02T10:00:00.000Z', transactions: [{ transactionId: 'november', lines: [{ destination: pot('groceries'), amountPence: 10000 }] }, { transactionId: 'december', lines: [{ destination: pot('groceries'), amountPence: 20000 }] }] }],
  }
  return document
}
/** November's bill marked paid, in full, on 3 December. */
const pay = (document: BudgetDocument) => setSettleTick(settleWithoutFinal(document, NOV, at('2026-11-30')), NOV, SETTLE_PAY_KEY,
  document.card!.transactions.filter(row => row.statementKey === NOV).reduce((sum, row) => sum + row.amountPence, 0), at('2026-12-03'))
const add = (document: BudgetDocument, ...rows: CardTransaction[]): BudgetDocument => ({ ...document, card: { ...document.card!, transactions: [...document.card!.transactions, ...rows] } })
const place = (document: BudgetDocument, id: string, destination: BudgetDestination, amountPence: number) => sortTransaction(document, id, [{ amountPence, destination }], at('2026-12-09'))
/** A £50.00 purchase held as expecting back, on a bill since paid. */
const held = () => pay(sortTransaction(household(tx('coat', '2026-11-20', 5000, null)), 'coat', someGoingBackLines({ amountPence: 5000 }, pot('ada-treats')), at('2026-11-21')))
/** A £40.00 purchase sorted once its bill was paid. */
const late = () => place(pay(household(tx('shoes', '2026-11-20', 4000, null))), 'shoes', pot('ada-treats'), 4000)

const intoRows = (document: BudgetDocument) => movesModel(document, TODAY).accounts.flatMap(account => account.rows).map(row => [row.key, row.pence])
/** The Amex pot's figure on Check pots. */
const shouldHoldShown = (document: BudgetDocument) => potChecks(document, [], '2026-12-29').accounts.flatMap(account => account.rows).find(row => row.kind === 'amex')!.north
const backRows = (document: BudgetDocument) => movesModel(document, TODAY).backTo.map(row => [row.key, row.pence])
/** Every to-move figure says `pence`: Moves, the sidebar, Sort, what Ada owes and the bills. */
function agree(document: BudgetDocument, pence: number) {
  expect(movesModel(document, TODAY).totalPence).toBe(pence)
  expect(cardLoop(document, TODAY)!.toMovePence).toBe(pence)
  expect(sortMove(document, TODAY)!.nowPence).toBe(pence)
  const ada = owes(document, 'ada', TODAY, false)!
  expect(ada.sendPence - ada.backPence).toBe(pence)
  expect(billSum(document, DEC, TODAY)!.toMovePence).toBe(pence)
  expect(householdState(document, TODAY).amex!.bills.filter(row => !row.paid).reduce((sum, row) => sum + row.toMove, 0)).toBe(pence)
  expect(potBalance(document, 'ada-treats', TODAY).waitingPence).toBe(pence)
}
/** The bill's parts still add up to it, and what's in the pot for it is what the pot should hold. */
function addsUp(document: BudgetDocument) {
  const bill = billSum(document, DEC, TODAY)!
  expect(bill.inPotPence + bill.lentPence + bill.toMovePence + bill.toSortPence + bill.waitingPence + bill.expectingBackPence).toBe(bill.billPence)
}

describe('a purchase not moved when its bill was paid', () => {
  it('asks for nothing either way when a held purchase comes back in full on the next bill', () => {
    const document = linkRefund(add(held(), tx('coat-back', '2026-12-10', -5000, null, DEC)), 'coat-back', 'coat', true, at('2026-12-11'))
    expect(intoRows(document)).toEqual([])
    expect(backRows(document)).toEqual([])
    agree(document, 0)
    addsUp(document)
    // Nothing is left to do for December's bill: it's all in the pot.
    expect(billSum(document, DEC, '2026-12-26')).toMatchObject({ covered: true, inPotPence: 15000, billPence: 15000 })
  })

  it('asks for the rest when only some comes back', () => {
    const document = linkRefund(add(held(), tx('coat-back', '2026-12-10', -2000, null, DEC)), 'coat-back', 'coat', true, at('2026-12-11'))
    expect(intoRows(document)).toEqual([[TREATS, 3000]])
    expect(backRows(document)).toEqual([])
    agree(document, 3000)
    addsUp(document)
  })

  it('asks for one sorted late, and names its bill', () => {
    const document = late()
    expect(intoRows(document)).toEqual([[TREATS, 4000]])
    expect(movesModel(document, TODAY).accounts[0]!.rows[0]!.items).toMatchObject([{ transaction: { id: 'shoes' }, paidBill: '2026-11' }])
    agree(document, 4000)
    addsUp(document)
    // Moves names a paid bill only.
    const open = household(tx('hat', '2026-12-05', 1000, pot('ada-treats'), DEC))
    expect(movesModel(open, TODAY).accounts[0]!.rows[0]!.items[0]!.paidBill).toBeUndefined()
  })

  it('nets a later refund against it instead of sending the refund back', () => {
    const document = add(late(), tx('shoes-back', '2026-12-10', -1500, pot('ada-treats'), DEC))
    expect(intoRows(document)).toEqual([[TREATS, 2500]])
    expect(backRows(document)).toEqual([])
    agree(document, 2500)
  })

  it('still sends a refund back in full when its purchase was moved', () => {
    let document = household(tx('shoes', '2026-11-20', 4000, pot('ada-treats')))
    document = pay(tickAllMoves(document, 'ada', at('2026-12-01'), '2026-12-01').document)
    document = add(document, tx('shoes-back', '2026-12-10', -4000, pot('ada-treats'), DEC))
    expect(intoRows(document)).toEqual([])
    expect(backRows(document)).toEqual([[TREATS, 4000]])
    agree(document, -4000)
  })

  it('leaves one still expected back alone', () => {
    const document = held()
    expect(loopMoveRows(document, 'amex', TODAY)).toEqual([])
    agree(document, 0)
  })

  it('leaves out what a stored Front covered at Pay, and bills from before the Amex pot', () => {
    const document = late()
    const front: Front = { id: `front:${NOV}`, cardId: 'amex', statementKey: NOV, at: at('2026-12-03').toISOString(), source: { kind: 'account', accountId: 'joint' }, transactions: [{ transactionId: 'shoes', pence: 4000 }] }
    expect(intoRows({ ...document, card: { ...document.card!, fronts: [front] } })).toEqual([])
    expect(intoRows(add(pay(household()), tx('october', '2026-10-10', 700, pot('ada-treats'), OCT)))).toEqual([])
  })

  it('leaves out one moved, then re-sorted within the same account, but not to another person', () => {
    let document = household(tx('lamp', '2026-11-20', 2200, pot('ada-main')))
    document = pay(tickAllMoves(document, 'ada', at('2026-12-01'), '2026-12-01').document)
    const same = place(document, 'lamp', pot('ada-treats'), 2200)
    expect(intoRows(same)).toEqual([])
    expect(backRows(same)).toEqual([])
    expect(billSum(same, DEC, TODAY)).toMatchObject({ toMovePence: 0, toMove: 0 })
    // Ben's now: Ben sends it, and Ada has it back.
    const other = place(document, 'lamp', pot('ben-treats'), 2200)
    expect(intoRows(other)).toEqual([['pot:ben-treats', 2200]])
    expect(backRows(other)).toEqual([['pot:ada-main', 2200]])
    // Split with Ben: only the shares that change accounts move.
    const split = sortTransaction(document, 'lamp', [{ amountPence: 1100, destination: pot('ada-main') }, { amountPence: 1100, destination: pot('ben-treats') }], at('2026-12-09'))
    expect(intoRows(split)).toEqual([['pot:ben-treats', 1100]])
    expect(backRows(split)).toEqual([['pot:ada-main', 1100]])
  })

  it('ticks and unticks', () => {
    const document = late()
    const ticked = tickMove(document, TREATS, 'ada', at(TODAY), TODAY)
    expect(cardLoop(ticked, TODAY)!.toMovePence).toBe(0)
    const row = movesModel(ticked, TODAY).accounts[0]!.rows[0]!
    expect(row).toMatchObject({ pence: 4000, tickedBy: 'ada' })
    expect(billSum(ticked, DEC, TODAY)).toMatchObject({ inPotPence: 20000, toMovePence: 0 })
    expect(untickMove(ticked, row.tickId!)).toEqual(document)
  })

  it('keeps a row on screen when its bill is paid meanwhile, and still records it', () => {
    const before = household(tx('shoes', '2026-11-20', 4000, pot('ada-treats')))
    const shown = holdRows(new Map(), movesModel(before, TODAY))
    const paid = pay(before)
    const row = movesModel(paid, TODAY, shown).accounts[0]!.rows[0]!
    expect(row).toBe(shown.get(TREATS))
    expect(cardLoop(tickMove(paid, TREATS, 'ada', at(TODAY), TODAY, row), TODAY)!.toMovePence).toBe(0)
  })
})

describe('the next bill while an earlier one is still owed', () => {
  it('says what the pot really has for it, and asks for the move first', () => {
    const document = checkPotBalance(late(), 'amex-pot', 16000, at(TODAY))
    // November's £140.00 took £40.00 of December's £200.00.
    expect(billSum(document, DEC, TODAY)).toMatchObject({ billPence: 20000, inPotPence: 16000, toMovePence: 4000, toMove: 1 })
    expect(setAsideCheck(document, 'amex', TODAY)).toMatchObject({ shouldHoldPence: 16000, state: 'matches' })
    expect(payCover(document, DEC, '2026-12-26')).toEqual({ covered: false, toMovePence: 4000, waitingPence: 0, shortPence: 0 })
    const moved = tickMove(document, TREATS, 'ada', at(TODAY, 10), TODAY)
    expect(billSum(moved, DEC, TODAY)).toMatchObject({ inPotPence: 20000, toMovePence: 0 })
    expect(setAsideCheck(moved, 'amex', TODAY)).toMatchObject({ shouldHoldPence: 20000, holdsPence: 20000, state: 'matches' })
    expect(payCover(moved, DEC, '2026-12-26')).toMatchObject({ covered: true })
  })

  it('leaves the next bill alone when the earlier one was topped up at Pay', () => {
    const NEXT = '2026-12-26'
    let document = recordGapMove(household(tx('shoes', '2026-11-20', 4000, null)), 'amex', -4000, at('2026-12-03', 8), floatTopUpId(NOV, 't1'))
    document = place(pay(document), 'shoes', pot('ada-treats'), 4000)
    // Moves still asks: the top-up's £40.00 goes back to where it came from once this is in.
    expect(intoRows(document)).toEqual([[TREATS, 4000]])
    expect(billSum(document, DEC, NEXT)).toMatchObject({ inPotPence: 20000, toMovePence: 0, covered: true })
    expect(payCover(document, DEC, NEXT)).toMatchObject({ covered: true })
    addsUp(document)
  })

  it('asks once for a row a stored Front didn’t cover, and Pay still sees what is short', () => {
    let document = pay(household(tx('asked', '2026-11-19', 700, null), tx('shoes', '2026-11-20', 4000, null)))
    const front: Front = { id: `front:${NOV}`, cardId: 'amex', statementKey: NOV, at: at('2026-12-03').toISOString(), source: { kind: 'account', accountId: 'joint' }, transactions: [{ transactionId: 'asked', pence: 700 }] }
    document = place({ ...document, card: { ...document.card!, fronts: [front] } }, 'shoes', pot('ada-treats'), 4000)
    document = checkPotBalance(document, 'amex-pot', 16000, at(TODAY))
    expect(intoRows(document)).toEqual([[TREATS, 4000]])
    expect(setAsideCheck(document, 'amex', TODAY)).toMatchObject({ shouldHoldPence: 16000, state: 'matches' })
    expect(payCover(add(document, tx('unknown', '2026-12-03', 4000, null, DEC)), DEC, TODAY)).toMatchObject({ toMovePence: 4000, shortPence: 4000 })
  })

  it('counts it on one bill only: the oldest to pay', () => {
    const JAN = 'amex:2027-01-24'
    const document = add(late(), tx('january', '2026-12-28', 900, pot('groceries'), JAN))
    expect(billSum(document, DEC, '2026-12-29')!.toMovePence).toBe(4000)
    expect(billSum(document, JAN, '2026-12-29')!.toMovePence).toBe(900)
    // The £40.00 already comes off December's bill, so it isn't taken off January's money again when that floats the rest.
    let floated = add(late(), tx('unknown', '2026-12-03', 15000, null, DEC), tx('january', '2026-12-28', 15000, pot('groceries'), JAN))
    floated = tickMove(floated, 'pot:groceries', 'ada', at('2026-12-29'), '2026-12-29')
    expect(payCover(floated, DEC, '2026-12-29')).toEqual({ covered: false, toMovePence: 4000, waitingPence: 15000, shortPence: 0 })
  })
})

describe('the next bill while an earlier one was paid with something still open', () => {
  const CLOSED = '2026-12-28', JAN = 'amex:2027-01-24'
  const hat = (statementKey = NOV) => tx('hat', '2026-11-20', 4000, null, statementKey)
  /** November's £140.00 was paid with a £40.00 purchase still to sort, so £160.00 is left of December's £200.00. */
  const unsorted = () => pay(household(hat()))
  /** What the pot holds, split over the bills in it, is what the pot check says it should hold. */
  const inPots = (document: BudgetDocument, ...keys: string[]) => keys.reduce((sum, key) => sum + billSum(document, key, CLOSED)!.inPotPence, 0)
  function short(document: BudgetDocument) {
    const checked = checkPotBalance(document, 'amex-pot', 16000, at('2026-12-27'))
    expect(setAsideCheck(checked, 'amex', CLOSED)).toMatchObject({ shouldHoldPence: 16000, state: 'matches' })
    expect(billSum(checked, DEC, CLOSED)).toMatchObject({ billPence: 20000, inPotPence: 16000, lentPence: 4000, toMovePence: 0, covered: false })
    expect(payCover(checked, DEC, CLOSED)).toEqual({ covered: false, toMovePence: 0, waitingPence: 4000, shortPence: 4000 })
    addsUp(checked)
  }

  it('is short by what’s still to sort', () => short(unsorted()))

  it('is short by what’s waiting on someone', () => {
    short(pay(markWaiting(household(hat()), 'hat', { kind: 'person', personId: 'ben' }, undefined, at('2026-11-21'))))
  })

  it('is short by what’s on its way back', () => {
    short(pay(sortTransaction(household(hat()), 'hat', someGoingBackLines({ amountPence: 4000 }, pot('ada-treats')), at('2026-11-21'))))
  })

  it('is covered when a later bill’s money can lend it', () => {
    const document = tickMove(add(unsorted(), tx('january', '2026-12-26', 10000, pot('groceries'), JAN)), 'pot:groceries', 'ada', at('2026-12-27'), '2026-12-27')
    expect(payCover(document, DEC, CLOSED)).toEqual({ covered: true, toMovePence: 0, waitingPence: 4000, shortPence: 0 })
    // It comes off one bill, the oldest to pay.
    expect(billSum(document, JAN, CLOSED)).toMatchObject({ inPotPence: 10000, lentPence: 0 })
    expect(inPots(document, DEC, JAN)).toBe(setAsideCheck(document, 'amex', CLOSED)!.shouldHoldPence)
    // January's own cover doesn't count the £40.00 twice.
    expect(payCover(add(document, tx('unknown', '2026-12-27', 17000, null, JAN)), JAN, CLOSED)).toMatchObject({ waitingPence: 17000, shortPence: 1000 })
  })

  it('is to move once it’s sorted, and covered once it’s moved', () => {
    const document = place(unsorted(), 'hat', pot('ada-treats'), 4000)
    expect(billSum(document, DEC, CLOSED)).toMatchObject({ inPotPence: 16000, lentPence: 0, toMovePence: 4000 })
    expect(payCover(document, DEC, CLOSED)).toEqual({ covered: false, toMovePence: 4000, waitingPence: 0, shortPence: 0 })
    const moved = tickMove(document, TREATS, 'ada', at(CLOSED), CLOSED)
    expect(billSum(moved, DEC, CLOSED)).toMatchObject({ inPotPence: 20000, lentPence: 0, toMovePence: 0, covered: true })
    expect(payCover(moved, DEC, CLOSED)).toMatchObject({ covered: true })
  })

  it('isn’t short when the earlier bill was topped up at Pay', () => {
    const document = pay(recordGapMove(household(hat()), 'amex', -4000, at('2026-12-03', 8), floatTopUpId(NOV, 't1')))
    expect(billSum(document, DEC, CLOSED)).toMatchObject({ inPotPence: 20000, lentPence: 0, covered: true })
    expect(payCover(document, DEC, CLOSED)).toMatchObject({ covered: true, shortPence: 0 })
  })

  it('counts what two paid bills owe, once each, beside what one has to move', () => {
    let document = household(hat(), tx('october', '2026-10-10', 1500, null, OCT), tx('shoes', '2026-11-20', 2500, null))
    document.card!.cards[0]!.setAside!.fromCloseDate = '2026-10-24'
    document = pay(setSettleTick(settleWithoutFinal(document, OCT, at('2026-10-30')), OCT, SETTLE_PAY_KEY, 1500, at('2026-11-05')))
    document = place(document, 'shoes', pot('ada-treats'), 2500)
    expect(billSum(document, DEC, CLOSED)).toMatchObject({ inPotPence: 12000, lentPence: 5500, toMovePence: 2500 })
    expect(payCover(document, DEC, CLOSED)).toEqual({ covered: false, toMovePence: 2500, waitingPence: 5500, shortPence: 5500 })
    expect(inPots(document, DEC)).toBe(setAsideCheck(document, 'amex', CLOSED)!.shouldHoldPence)
    addsUp(document)
  })
})

describe('what an earlier bill still owes, at Pay and on Home', () => {
  const CLOSED = '2026-12-28', WEEK = '2027-01-12', JAN = 'amex:2027-01-24'
  const hat = () => tx('hat', '2026-11-20', 4000, null)
  const unsorted = (holds = 16000) => checkPotBalance(pay(household(hat())), 'amex-pot', holds, at('2026-12-27'))
  const payDec = (document: BudgetDocument) => setSettleTick(settleWithoutFinal(document, DEC, at('2026-12-27')), DEC, SETTLE_PAY_KEY, 20000, at(CLOSED, 11))
  const top = (document: BudgetDocument, pence: number, id = 't') => recordPayTopUp(document, DEC, pence, at(CLOSED, 10), id, { kind: 'account', accountId: 'joint' }, CLOSED)
  const card = (document: BudgetDocument) => document.card!.cards[0]!
  const taskOf = (document: BudgetDocument, kind: string, today = WEEK) => householdState(document, today, 'ada').tasks.find(row => row.kind === kind)
  const shortIn = (document: BudgetDocument) => comingUp(document, WEEK, 'ada').find(row => row.kind === 'card')!.short

  it('names each earlier bill and what it waits on', () => {
    expect(lentToPaidBills(unsorted(), card(unsorted()), CLOSED)).toEqual([{ statementKey: NOV, pence: 4000, parts: [{ kind: 'to-sort', key: 'to-sort', count: 1, pence: 4000 }] }])
    expect(lentToPaidBills(household(), card(household()), CLOSED)).toEqual([])
  })

  it('records a top-up for the bill that owes it, so the pot still matches once this one is paid', () => {
    const topped = top(unsorted(), 4000)
    expect(payCover(topped, DEC, CLOSED)).toMatchObject({ covered: true, shortPence: 0 })
    expect(setAsideCheck(topped, 'amex', CLOSED)).toMatchObject({ shouldHoldPence: 20000, state: 'matches' })
    const paid = payDec(topped)
    expect(setAsideCheck(paid, 'amex', CLOSED)).toMatchObject({ shouldHoldPence: 0, holdsPence: 0, state: 'matches' })
    // January isn't asked for the same £40.00 again.
    const january = tickMove(add(paid, tx('january', '2026-12-26', 10000, pot('groceries'), JAN)), 'pot:groceries', 'ada', at('2026-12-29'), '2026-12-29')
    expect(billSum(january, JAN, '2026-12-29')).toMatchObject({ inPotPence: 10000, lentPence: 0 })
    // November's record keeps what was floated when it was paid.
    expect(paidRecord(topped, NOV)).toMatchObject({ floatedPence: 4000, topUpPence: 0 })
    // Once the £40.00 is in, the top-up goes back as extra.
    const settled = tickMove(place(paid, 'hat', pot('ada-treats'), 4000), TREATS, 'ada', at('2026-12-29'), '2026-12-29')
    expect(setAsideCheck(settled, 'amex', '2026-12-29')).toMatchObject({ gapPence: 4000, state: 'extra' })
    expect(taskOf(settled, 'amex-gap', '2026-12-29')?.title).toBe('Move £40.00 extra out of the Amex pot')
  })

  it('splits a top-up between the earlier bill, what the check found missing and this bill, and undoes it whole', () => {
    const before = add(unsorted(13000), tx('unknown', '2026-12-03', 1000, null, DEC))
    expect(payCover(before, DEC, CLOSED)).toMatchObject({ shortPence: 8000 })
    const topped = top(before, 8000)
    expect(payCover(topped, DEC, CLOSED)).toMatchObject({ covered: true, shortPence: 0 })
    expect(setAsideCheck(topped, 'amex', CLOSED)).toMatchObject({ state: 'matches' })
    expect(topped.card!.gapMoves!.map(row => row.pence)).toEqual([-4000, -3000, -1000])
    expect(undoPayTopUp(topped, 't')).toEqual(before)
    expect(undoPayTopUp(top(topped, 500, 'u'), 'u')).toEqual(topped)
  })

  it('gives a top-up back as extra when what it was for is refunded on a later bill', () => {
    const LATER = '2027-01-26', FEB = 'amex:2027-02-24'
    let document = checkPotBalance(pay(sortTransaction(household(hat()), 'hat', someGoingBackLines({ amountPence: 4000 }, pot('ada-treats')), at('2026-11-21'))), 'amex-pot', 16000, at('2026-12-27'))
    document = payDec(top(document, 4000))
    document = tickMove(add(document, tx('january', '2026-12-29', 10000, pot('groceries'), JAN)), 'pot:groceries', 'ada', at('2026-12-30'), '2026-12-30')
    document = linkRefund(add(document, tx('hat-back', '2027-01-05', -4000, null, JAN)), 'hat-back', 'hat', true, at('2027-01-06'))
    // January's £60.00 is all in, and the £40.00 put in at December's Pay can go back. Nothing is left to move.
    expect(movesModel(document, LATER).totalPence).toBe(0)
    expect(billSum(document, JAN, LATER)).toMatchObject({ billPence: 6000, inPotPence: 6000, toMovePence: 0, lentPence: 0, covered: true })
    expect(payCover(document, JAN, LATER)).toMatchObject({ covered: true, shortPence: 0 })
    expect(setAsideCheck(document, 'amex', LATER)).toMatchObject({ shouldHoldPence: 6000, holdsPence: 10000, gapPence: 4000 })
    expect(taskOf(document, 'amex-gap', LATER)?.title).toBe('Move £40.00 extra out of the Amex pot')
    // The same once January is paid.
    document = setSettleTick(settleWithoutFinal(document, JAN, at(LATER)), JAN, SETTLE_PAY_KEY, 6000, at(LATER, 11))
    document = tickMove(add(document, tx('february', '2027-01-27', 5000, pot('groceries'), FEB)), 'pot:groceries', 'ada', at('2027-01-28'), '2027-01-28')
    expect(billSum(document, FEB, '2027-02-26')).toMatchObject({ inPotPence: 5000, toMovePence: 0, covered: true })
    expect(setAsideCheck(document, 'amex', '2027-02-26')).toMatchObject({ gapPence: 4000 })
  })

  it('is covered after one top-up when the earlier bill also has a refund to move', () => {
    for (const check of [false, true]) {
      const paid = pay(household(hat(), tx('returned', '2026-11-22', -1500, pot('groceries'))))
      const document = check ? checkPotBalance(paid, 'amex-pot', 17500, at('2026-12-27')) : paid
      expect(payCover(document, DEC, CLOSED)).toMatchObject({ shortPence: 4000 })
      const topped = top(document, 4000)
      expect(payCover(topped, DEC, CLOSED)).toMatchObject({ shortPence: 0 })
      expect(shouldHold(topped, 'amex')).toBe(21500)
      if (check) expect(setAsideCheck(topped, 'amex', CLOSED)).toMatchObject({ state: 'matches' })
    }
  })

  it('names only what isn’t to move yet, and tops up only that', () => {
    const document = place(pay(household(hat(), tx('shoes', '2026-11-20', 2500, null))), 'shoes', pot('ada-treats'), 2500)
    expect(lentToPaidBills(document, card(document), CLOSED)).toMatchObject([{ statementKey: NOV, pence: 4000 }])
    const topped = top(document, 4000)
    expect(topped.card!.gapMoves!.map(row => row.pence)).toEqual([-4000])
    expect(billSum(topped, DEC, CLOSED)).toMatchObject({ toMovePence: 2500, lentPence: 0 })
    expect(payCover(topped, DEC, CLOSED)).toMatchObject({ toMovePence: 2500, shortPence: 0 })
  })

  it('leaves out what a stored Front covered', () => {
    const asked = markWaiting(household(hat(), tx('scarf', '2026-11-20', 2500, null)), 'hat', { kind: 'person', personId: 'ben' }, undefined, at('2026-11-21'))
    const front: Front = { id: `front:${NOV}`, cardId: 'amex', statementKey: NOV, at: at('2026-12-03').toISOString(), source: { kind: 'account', accountId: 'joint' }, transactions: [{ transactionId: 'hat', pence: 4000 }] }
    const document = pay({ ...asked, card: { ...asked.card!, fronts: [front] } })
    expect(taskOf(document, 'pay-bill')?.meta).toBe('£25.00 short: 1 from November to sort · due 18 January')
  })

  it('keeps an earlier bill’s record, whatever days it was paid and topped up', () => {
    const later = recordPayTopUp(unsorted(), DEC, 4000, at('2026-12-03', 15), 't', { kind: 'account', accountId: 'joint' }, CLOSED)
    expect(paidRecord(later, NOV)).toMatchObject({ floatedPence: 4000, topUpPence: 0 })
    // Its own top-up counts, even when the payment's row is dated earlier.
    const own = pay(recordPayTopUp(household(hat()), NOV, 4000, at('2026-12-04'), 't', { kind: 'account', accountId: 'joint' }, '2026-12-04'))
    expect(paidRecord(own, NOV)).toMatchObject({ floatedPence: 0, topUpPence: 4000 })
  })

  it('counts extra money the pot was checked to hold, and doesn’t ask for it to be moved out meanwhile', () => {
    const extra = unsorted(20000)
    expect(payCover(extra, DEC, CLOSED)).toMatchObject({ covered: true, shortPence: 0 })
    expect(taskOf(extra, 'amex-gap')).toBeUndefined()
    // Only what no bill needs is asked for.
    expect(taskOf(unsorted(20500), 'amex-gap')?.title).toBe('Move £5.00 extra out of the Amex pot')
    // The bill's own open rows need it too.
    const own = checkPotBalance(add(household(), tx('unknown', '2026-12-03', 1000, null, DEC)), 'amex-pot', 21000, at('2026-12-27'))
    expect(taskOf(pay(own), 'amex-gap')).toBeUndefined()
    // January's money could cover it instead, so the extra is free to go.
    const later = tickMove(add(unsorted(20000), tx('january', '2026-12-26', 10000, pot('groceries'), JAN)), 'pot:groceries', 'ada', at('2026-12-28'), '2026-12-28')
    expect(taskOf(later, 'amex-gap')?.title).toBe('Move £40.00 extra out of the Amex pot')
    // Paid with it: the pot is empty, and nothing asks for money that isn't there.
    expect(taskOf(payDec(extra), 'amex-gap')).toBeUndefined()
    expect(shouldHoldShown(payDec(extra))).toBe(0)
  })

  it('is short when the pot was checked to hold less, and counts moves since the check', () => {
    expect(payCover(unsorted(13000), DEC, CLOSED)).toMatchObject({ covered: false, shortPence: 7000 })
    const sound = pay(household())
    expect(payCover(checkPotBalance(sound, 'amex-pot', 19000, at('2026-12-27')), DEC, CLOSED)).toMatchObject({ covered: false, shortPence: 1000 })
    // Never checked: worked out from the moves.
    expect(payCover(sound, DEC, CLOSED)).toMatchObject({ covered: true })
  })

  it('says so on Home’s bill, Sort and Coming up', () => {
    const document = unsorted()
    expect(taskOf(document, 'pay-bill')?.meta).toBe('£40.00 short: 1 from November to sort · due 18 January')
    expect(taskOf(document, 'card-loop')?.meta).toBe('For the December bill · due 18 January')
    expect(taskOf(document, 'card-loop', CLOSED)?.meta).toBe('For the December bill · due 18 January')
    expect(shortIn(document)).toBe(true)
    expect(monthCalendar(document, WEEK, 'ada').rows.find(row => row.kind === 'card')).toMatchObject({ short: true })
    const waiting = pay(markWaiting(household(hat()), 'hat', { kind: 'person', personId: 'ben' }, undefined, at('2026-11-21')))
    expect(taskOf(waiting, 'pay-bill')?.meta).toBe('£40.00 short: waiting on Ben · due 18 January')
    const back = pay(sortTransaction(household(hat()), 'hat', someGoingBackLines({ amountPence: 4000 }, pot('ada-treats')), at('2026-11-21')))
    expect(taskOf(back, 'pay-bill')?.meta).toBe('£40.00 short: a refund is on its way · due 18 January')
    // The check alone found it short: there's nothing to name.
    expect(taskOf(checkPotBalance(pay(household()), 'amex-pot', 19000, at('2026-12-27')), 'pay-bill')?.meta).toBe('£10.00 short · due 18 January')
  })

  it('leaves Home as it was when the pot can pay', () => {
    const covered = pay(household())
    expect(taskOf(covered, 'pay-bill')?.meta).toBe('£200.00 from the Amex pot · due 18 January')
    expect(shortIn(covered)).toBe(false)
    const lent = tickMove(add(pay(household(hat())), tx('january', '2026-12-26', 10000, pot('groceries'), JAN)), 'pot:groceries', 'ada', at('2026-12-27'), '2026-12-27')
    expect(taskOf(lent, 'pay-bill')?.meta).toBe('£200.00 from the Amex pot · due 18 January')
    expect(taskOf(lent, 'card-loop')?.meta).toBe('Then move them into the Amex pot')
  })
})

describe('covered another way', () => {
  const dismissed = () => dismissMove(late(), 'shoes', TREATS, 'ada', at(TODAY), TODAY)

  it('leaves Moves and every figure, and comes back when undone', () => {
    const document = dismissed()
    expect(loopMoveRows(document, 'amex', TODAY)).toEqual([])
    agree(document, 0)
    addsUp(document)
    // The pot has it: it no longer counts as owed.
    expect(setAsideCheck(document, 'amex', TODAY)!.shouldHoldPence).toBe(20000)
    expect(dismissedMoves(document, TODAY)).toMatchObject([{ transaction: { id: 'shoes' }, pence: 4000, paidBill: '2026-11', by: 'ada' }])
    expect(undoDismissal(document, dismissedMoves(document, TODAY)[0]!.id)).toEqual(late())
  })

  it('doesn’t call the pot short until the pot is next checked', () => {
    const check = (document: BudgetDocument) => setAsideCheck(document, 'amex', TODAY)
    const dismiss = (document: BudgetDocument) => dismissMove(document, 'shoes', TREATS, 'ada', at(TODAY, 11), TODAY)
    // Checked before the £40.00 went in: North takes Ada's word for it.
    const before = dismiss(checkPotBalance(late(), 'amex-pot', 16000, at(TODAY)))
    expect(check(before)).toMatchObject({ shouldHoldPence: 20000, gapPence: 0, state: 'matches' })
    // The next check decides: it's there, or it isn't.
    expect(check(checkPotBalance(before, 'amex-pot', 20000, at(TODAY, 12)))).toMatchObject({ gapPence: 0, state: 'matches' })
    expect(check(checkPotBalance(before, 'amex-pot', 16000, at(TODAY, 12)))).toMatchObject({ gapPence: -4000, state: 'short' })
    // Checked once it was in: no longer extra, and not counted twice.
    const after = checkPotBalance(late(), 'amex-pot', 20000, at(TODAY))
    expect(check(after)).toMatchObject({ gapPence: 4000, state: 'extra' })
    expect(check(dismiss(after))).toMatchObject({ gapPence: 0, state: 'matches' })
    // A pot that was short anyway still is, by the same amount.
    expect(check(dismiss(checkPotBalance(late(), 'amex-pot', 15000, at(TODAY))))).toMatchObject({ gapPence: -1000, state: 'short' })
  })

  it('is only for a paid bill, and only what is still to move', () => {
    const open = household(tx('hat', '2026-12-05', 1000, pot('ada-treats'), DEC))
    expect(dismissMove(open, 'hat', TREATS, 'ada', at(TODAY), TODAY)).toBe(open)
    const document = dismissed()
    expect(dismissMove(document, 'shoes', TREATS, 'ada', at(TODAY), TODAY)).toBe(document)
    // Its bill unticked: the bill counts it again.
    const unpaid = setSettleTick(document, NOV, SETTLE_PAY_KEY, null, at(TODAY))
    expect(billSum(unpaid, NOV, TODAY)!.toMovePence).toBe(4000)
  })

  it('takes a dismissed purchase out of a row on screen, and puts it back', () => {
    const start = add(late(), tx('hat', '2026-12-05', 1000, pot('ada-treats'), DEC))
    const shown = holdRows(new Map(), movesModel(start, TODAY))
    const document = dismissMove(start, 'shoes', TREATS, 'ada', at(TODAY), TODAY)
    const model = movesModel(document, TODAY, shown)
    expect(model.accounts[0]!.rows).toMatchObject([{ pence: 1000, items: [{ transaction: { id: 'hat' } }] }])
    // The old row can't be recorded from a page that hasn't caught up.
    expect(tickMove(document, TREATS, 'ada', at(TODAY), TODAY, shown.get(TREATS))).toBe(document)
    const back = undoDismissal(document, dismissedMoves(document, TODAY)[0]!.id)
    expect(movesModel(back, TODAY, holdRows(shown, model)).totalPence).toBe(5000)
  })

  it('asks again when it is re-sorted to someone else, and never sends money back to who it was', () => {
    const document = place(dismissed(), 'shoes', pot('ben-treats'), 4000)
    expect(intoRows(document)).toEqual([['pot:ben-treats', 4000]])
    expect(backRows(document)).toEqual([])
  })

  it('stays covered when it is re-sorted within the same account, and can still be undone', () => {
    const document = place(dismissed(), 'shoes', pot('ada-main'), 4000)
    agree(document, 0)
    expect(potBalance(document, 'ada-main', TODAY).waitingPence).toBe(0)
    expect(dismissedMoves(document, TODAY)).toMatchObject([{ destination: pot('ada-main'), pence: 4000 }])
    expect(intoRows(undoDismissal(document, dismissedMoves(document, TODAY)[0]!.id))).toEqual([['pot:ada-main', 4000]])
    // Split across that account's pots, with Ben's share new: only Ben is asked.
    const split = sortTransaction(document, 'shoes', [{ amountPence: 1000, destination: pot('ada-main') }, { amountPence: 1000, destination: pot('ada-treats') }, { amountPence: 2000, destination: pot('ben-treats') }], at('2026-12-10'))
    expect(intoRows(split)).toEqual([['pot:ben-treats', 2000]])
    // Saved against the account itself, before its main balance was a pot.
    const old = { ...document, card: { ...document.card!, dismissedMoves: [{ ...document.card!.dismissedMoves![0]!, destination: { kind: 'account' as const, accountId: 'ada-own' } }] } }
    expect(intoRows(old)).toEqual([])
  })

  it('is forgotten once its bill is unticked and it moves', () => {
    let document = setSettleTick(dismissed(), NOV, SETTLE_PAY_KEY, null, at(TODAY))
    document = pay(tickMove(document, TREATS, 'ada', at(TODAY), TODAY))
    const unticked = untickMove(document, document.card!.moves!.at(-1)!.id)
    expect(intoRows(unticked)).toEqual([[TREATS, 4000]])
  })

  it('takes the word for a refund covered another way too, until the next check', () => {
    let document = household(tx('shoes', '2026-11-05', 4000, pot('ada-treats')), tx('shoes-back', '2026-11-20', -1500, null))
    document = pay(tickAllMoves(document, 'ada', at('2026-12-01'), '2026-12-01').document)
    document = checkPotBalance(place(document, 'shoes-back', pot('ada-treats'), -1500), 'amex-pot', 21500, at(TODAY))
    expect(backRows(document)).toEqual([[TREATS, 1500]])
    expect(setAsideCheck(document, 'amex', TODAY)).toMatchObject({ state: 'matches' })
    expect(setAsideCheck(dismissMove(document, 'shoes-back', TREATS, 'ada', at(TODAY, 11), TODAY), 'amex', TODAY)).toMatchObject({ shouldHoldPence: 20000, gapPence: 0, state: 'matches' })
  })

  it('is saved with the budget, and older budgets load without it', () => {
    const document = dismissed()
    const load = (value: BudgetDocument) => decodeBudgetDocument(JSON.parse(JSON.stringify(value)))
    expect(load(document)?.card?.dismissedMoves).toEqual(document.card!.dismissedMoves)
    expect(load(late())?.card).not.toHaveProperty('dismissedMoves')
    const broken = (change: object) => load({ ...document, card: { ...document.card!, dismissedMoves: [{ ...document.card!.dismissedMoves![0]!, ...change }] } })
    expect(broken({ amountPence: 1.5 })).toBeNull()
    expect(broken({ cardId: 'gone' })).toBeNull()
    expect(broken({ destination: pot('gone') })).toBeNull()
    // Its pot can't be deleted from under it.
    expect(potReferences(place(document, 'shoes', pot('groceries'), 4000), 'ada-treats').other).toBe(1)
  })
})

describe('a £40.00 purchase with £15.00 coming back on the next bill', () => {
  const refund = (document: BudgetDocument, pence = 1500) => linkRefund(add(document, tx('shoes-back', '2026-12-10', -pence, null, DEC)), 'shoes-back', 'shoes', true, at('2026-12-11'))
  const start = (lines: Parameters<typeof sortTransaction>[2]) => sortTransaction(household(tx('shoes', '2026-11-20', 4000, null)), 'shoes', lines, at('2026-11-21'))
  const send = (document: BudgetDocument, date: string) => tickAllMoves(document, 'ada', at(date), date).document

  it('all of it sent first: the refund goes back', () => {
    const document = add(pay(send(start([{ amountPence: 4000, destination: pot('ada-treats') }]), '2026-12-01')), tx('shoes-back', '2026-12-10', -1500, pot('ada-treats'), DEC))
    expect([intoRows(document), backRows(document)]).toEqual([[], [[TREATS, 1500]]])
  })

  it('waiting for the refund: nothing is asked for, then the net', () => {
    const document = pay(start(someGoingBackLines({ amountPence: 4000 }, pot('ada-treats'))))
    expect([intoRows(document), backRows(document)]).toEqual([[], []])
    expect([intoRows(refund(document)), backRows(refund(document))]).toEqual([[[TREATS, 2500]], []])
  })

  it.each(['before', 'after'])('only what is owed sent now, %s the bill is paid: the refund settles the rest', when => {
    const split = start([{ amountPence: 2500, destination: pot('ada-treats'), item: 'Kept' }, { amountPence: 1500, destination: pot('ada-treats'), item: 'Going back', expectingBack: true }])
    const document = when === 'before' ? split : pay(split)
    expect(intoRows(document)).toEqual([[TREATS, 2500]])
    const sent = when === 'before' ? pay(send(document, '2026-12-01')) : send(document, '2026-12-09')
    expect([intoRows(sent), backRows(sent)]).toEqual([[], []])
    expect([intoRows(refund(sent)), backRows(refund(sent))]).toEqual([[], []])
    // £12.00 came back, not £15.00: the £3.00 is asked for.
    expect([intoRows(refund(sent, 1200)), backRows(refund(sent, 1200))]).toEqual([[[TREATS, 300]], []])
  })
})
