import { describe, expect, it } from 'vitest'
import { newBudgetDocument, type BudgetDocument } from './budgetDocument'
import { markWaiting, sortTransaction } from './cardSorting'
import { SETTLE_PAY_KEY, setSettleTick, settleWithoutFinal, tickPaidFromPayments } from './cardStatements'
import { emptyCardTracker, type CardTransaction } from './cardTracker'
import { checkBuffer } from './buffer'
import { householdState } from './householdState'
import { linkRefund } from './expectingBack'
import type { BudgetDestination } from './monthlyBudget'
import { billOutstanding, floatOutstanding, floatParts, floatTopUpId, paidRecord } from './payFloat'
import { checkPotBalance, potBalance } from './potBalances'
import { payCover } from './sectionsModel'
import { recordMove, toMove } from './setAside'
import { recordGapMove, setAsideCheck, shouldHold } from './setAsideCheck'

const pot = (potId: string): BudgetDestination => ({ kind: 'pot', potId })
const NOV = 'amex:2026-11-24', DEC = 'amex:2026-12-24'
const at = (date: string, hour = 9) => new Date(`${date}T${String(hour).padStart(2, '0')}:00:00Z`)
const tx = (id: string, date: string, amountPence: number, destination: BudgetDestination | null, overrides: Partial<CardTransaction> = {}): CardTransaction => ({
  id, cardId: 'amex', date, description: id.toUpperCase(), merchant: id.toUpperCase(), amountPence, kind: amountPence < 0 ? 'refund' : 'purchase', cardSuffix: '41001', personId: 'ada', statementKey: NOV, importedAt: 'x',
  ...destination ? { sort: { lines: [{ amountPence, destination }], by: 'person' as const, at: 'x' } } : {}, ...overrides,
})

/**
 * §3 example 4 (Ada and Ben, example figures). The November bill is £1,250.00: Tesco £1,160.00 (moved in), Ada's
 * question £36.00 (waiting on Ada) and a return of £54.00 on its way back. December so far is £412.30, moved in.
 */
function household(decemberPence = 41230): BudgetDocument {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  document.workflow.setupComplete = true
  document.budget.categories = [{ id: 'c', name: 'Spending' }]
  document.budget.accounts = [{ id: 'joint', name: 'Monzo Joint', provider: 'Monzo', ownerPersonIds: ['ada', 'ben'] }]
  document.budget.pots = [
    { id: 'amex-pot', name: 'Amex', accountId: 'joint', kind: 'credit-card' }, { id: 'groceries', name: 'Groceries', accountId: 'joint' },
    { id: 'going-out', name: 'Going out', accountId: 'joint' },
  ]
  document.card = {
    ...emptyCardTracker(),
    cards: [{ id: 'amex', name: 'Amex', closeDay: 24, dueDaysAfterClose: 25, payFromAccountId: 'joint', cardholders: [{ suffix: '41001', personId: 'ada' }], setAside: { potId: 'amex-pot', fromCloseDate: '2026-11-24' } }],
    transactions: [
      tx('tesco', '2026-11-03', 116000, pot('groceries')),
      tx('question', '2026-11-12', 3600, null),
      tx('shoes', '2026-11-14', 5400, null, { sort: { lines: [{ amountPence: 5400, destination: pot('going-out'), expectingBack: true }], by: 'person', at: '2026-11-14T09:00:00.000Z' } }),
      tx('sainsburys', '2026-12-02', decemberPence, pot('groceries'), { statementKey: DEC }),
    ],
  }
  let next = recordMove(document, 'amex', ['tesco', 'sainsburys'], at('2026-12-10'), 'm1')
  next = markWaiting(next, 'question', { kind: 'person', personId: 'ada' }, undefined, at('2026-11-21'))
  return settleWithoutFinal(next, NOV, at('2026-11-30'))
}
const pay = (document: BudgetDocument) => setSettleTick(document, NOV, SETTLE_PAY_KEY, 125000, at('2026-12-18', 11))
const checked = (document: BudgetDocument, pence: number) => checkPotBalance(document, 'amex-pot', pence, at('2026-12-18'))

describe('Pay with the Amex pot as the float (§1.3, F1)', () => {
  it('§3 example 4 end to end: covered with £90.00 floated, the check, Pay, and what it leaves', () => {
    const before = checked(household(), 157230)
    // The pot floats Ada's question and the return from December's money.
    expect(payCover(before, NOV, '2026-12-18')).toEqual({ covered: true, toMovePence: 0, floatPence: 9000, bufferPence: 0, shortPence: 0 })
    expect(floatParts(before, NOV)).toEqual([
      { kind: 'waiting', key: 'waiting:ada', count: 1, pence: 3600, on: { kind: 'person', personId: 'ada' } },
      { kind: 'return', key: 'return', count: 1, pence: 5400 },
    ])
    // The month's one check: £1,160.00 for November + £412.30 for December → ✓ Matches.
    expect(setAsideCheck(before, 'amex', '2026-12-18')).toMatchObject({ shouldHoldPence: 157230, holdsPence: 157230, state: 'matches' })

    // Paid it: the whole bill from the pot, no Front, nothing to pay back.
    const after = pay(before)
    expect(after.card?.fronts).toBeUndefined()
    expect(potBalance(after, 'amex-pot', '2026-12-18').balancePence).toBe(32230)
    // £322.30 for December: £90.00 under its £412.30 until Ada answers and the refund lands. Still a match.
    expect(billOutstanding(after, NOV)).toBe(9000)
    expect(setAsideCheck(after, 'amex', '2026-12-18')).toMatchObject({ shouldHoldPence: 32230, state: 'matches' })
    expect(paidRecord(after, NOV)).toEqual({ at: at('2026-12-18', 11).toISOString(), pence: 125000, floatedPence: 9000, topUpPence: 0 })
    // There's no "Pay the buffer back", and the return stays held after Pay.
    expect(householdState(after, '2026-12-19').tasks.map(task => task.kind)).not.toContain('pay-back')
    expect(toMove(after, 'amex', NOV, '2026-12-19')).toEqual([])
  })

  it('the record after settling a floated part: Ada answers, then the refund lands and is linked', () => {
    let document = pay(checked(household(), 157230))
    // Ada answers: it moves into the Amex pot like any other row, and the pot is £36.00 less under.
    document = sortTransaction(document, 'question', [{ amountPence: 3600, destination: pot('going-out') }], at('2026-12-20'))
    expect(toMove(document, 'amex', NOV, '2026-12-20').map(row => [row.transaction.id, row.pence])).toEqual([['question', 3600]])
    document = recordMove(document, 'amex', ['question'], at('2026-12-20', 10), 'm2')
    expect(floatOutstanding(document, 'amex')).toBe(5400)
    expect(setAsideCheck(document, 'amex', '2026-12-20')).toMatchObject({ shouldHoldPence: 35830, holdsPence: 35830, state: 'matches' })

    // The refund lands on December's bill and is linked: the return moves in and the refund out, netting to nothing.
    document = { ...document, card: { ...document.card!, transactions: [...document.card!.transactions, tx('refund', '2026-12-21', -5400, null, { statementKey: DEC })] } }
    document = linkRefund(document, 'refund', 'shoes', true, at('2026-12-22'))
    const moving = toMove(document, 'amex', undefined, '2026-12-22')
    expect(moving.reduce((sum, row) => sum + row.pence, 0)).toBe(0)
    document = recordMove(document, 'amex', moving.map(row => row.transaction.id), at('2026-12-22', 10), 'm3')
    expect(floatOutstanding(document, 'amex')).toBe(0)
    expect(setAsideCheck(document, 'amex', '2026-12-22')).toMatchObject({ shouldHoldPence: 35830, holdsPence: 35830, state: 'matches' })
    // The record keeps what was floated at Pay.
    expect(paidRecord(document, NOV)).toMatchObject({ pence: 125000, floatedPence: 9000 })
  })

  it('the float can’t cover → the buffer → short', () => {
    // December has only £30.00 in the pot so far.
    const thin = checked(household(3000), 119000)
    expect(payCover(thin, NOV, '2026-12-18')).toMatchObject({ covered: false, floatPence: 3000, bufferPence: 0, shortPence: 6000 })
    // The buffer, checked, can cover the rest.
    const buffered = checkBuffer(thin, { kind: 'account', accountId: 'joint' }, 50000, at('2026-12-18'))
    expect(payCover(buffered, NOV, '2026-12-18')).toEqual({ covered: true, toMovePence: 0, floatPence: 3000, bufferPence: 6000, shortPence: 0 })
    // Only £6.06 in the buffer: £53.94 short.
    expect(payCover(checkBuffer(thin, { kind: 'account', accountId: 'joint' }, 606, at('2026-12-18')), NOV, '2026-12-18')).toMatchObject({ covered: false, bufferPence: 606, shortPence: 5394 })

    // Moved £60.00 from the buffer into the Amex pot for the bill: it counts towards the bill, and the check still matches.
    const topped = recordGapMove(buffered, 'amex', -6000, at('2026-12-18', 10), floatTopUpId(NOV, 't1'))
    expect(payCover(topped, NOV, '2026-12-18')).toEqual({ covered: true, toMovePence: 0, floatPence: 3000, bufferPence: 0, shortPence: 0 })
    expect(setAsideCheck(topped, 'amex', '2026-12-18')).toMatchObject({ shouldHoldPence: 125000, holdsPence: 125000, state: 'matches' })
    // Paid: the pot is empty and matches; only £30.00 is outstanding (the buffer topped up the rest).
    const paid = pay(topped)
    expect(billOutstanding(paid, NOV)).toBe(3000)
    expect(setAsideCheck(paid, 'amex', '2026-12-18')).toMatchObject({ shouldHoldPence: 0, holdsPence: 0, state: 'matches' })
    expect(paidRecord(paid, NOV)).toMatchObject({ pence: 125000, floatedPence: 3000, topUpPence: 6000 })
    // Ada answers and it moves in: the buffer's £60.00 is now extra in the pot, and goes back through the pot's extra.
    const answered = recordMove(sortTransaction(paid, 'question', [{ amountPence: 3600, destination: pot('going-out') }], at('2026-12-20')), 'amex', ['question'], at('2026-12-20', 10), 'm2')
    expect(shouldHold(answered, 'amex')).toBe(3000)
    expect(setAsideCheck(answered, 'amex', '2026-12-20')).toMatchObject({ holdsPence: 3600, gapPence: 600 })
  })

  it('a payment row brought in ticks Paid itself, on the payment’s day', () => {
    const payment = tx('payment', '2026-12-18', -125000, null, { kind: 'payment', statementKey: DEC })
    const ticked = tickPaidFromPayments(checked(household(), 157230), [payment], at('2026-12-21'))
    expect(ticked.card?.statements[NOV]?.ticks?.[SETTLE_PAY_KEY]).toMatchObject({ amountPence: 125000 })
    expect(paidRecord(ticked, NOV)?.at.slice(0, 10)).toBe('2026-12-18')
    // Another amount, or a payment before the bill closed, ticks nothing.
    expect(tickPaidFromPayments(household(), [{ ...payment, amountPence: -100000 }], at('2026-12-21')).card?.statements[NOV]?.ticks?.[SETTLE_PAY_KEY]).toBeUndefined()
    expect(tickPaidFromPayments(household(), [{ ...payment, date: '2026-11-20' }], at('2026-12-21')).card?.statements[NOV]?.ticks?.[SETTLE_PAY_KEY]).toBeUndefined()
  })
})
