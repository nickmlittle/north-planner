import { describe, expect, it } from 'vitest'
import { newBudgetDocument, type BudgetDocument } from './budgetDocument'
import { sortTransaction } from './cardSorting'
import { SETTLE_PAY_KEY, setSettleTick } from './cardStatements'
import { spentByDestination, monthTransactions } from './cardSpending'
import { cardTracker, emptyCardTracker, type CardTransaction } from './cardTracker'
import { heldOut, linkRefund, notComingBack } from './expectingBack'
import { frontOf, frontPlan, frontsOwed } from './fronts'
import type { BudgetDestination } from './monthlyBudget'
import { potBalance } from './potBalances'
import { recordMove, toMove } from './setAside'

/**
 * Returns held until the bill is paid (audit 8, D5). Ada and Ben, example figures: November's bill holds Tesco £120.00
 * (Groceries) and an ASOS order of £53.98 Ada is sending back (Treats, ticked Back). Joint's main balance is the buffer.
 */
const pot = (potId: string): BudgetDestination => ({ kind: 'pot', potId })
const NOV = 'amex:2026-11-24', DEC = 'amex:2026-12-24'
const at = (date: string, hour = 9) => new Date(`${date}T${String(hour).padStart(2, '0')}:00:00Z`)
const tx = (id: string, date: string, amountPence: number, overrides: Partial<CardTransaction> = {}): CardTransaction => ({
  id, cardId: 'amex', date, description: id.toUpperCase(), merchant: id.toUpperCase(), amountPence, kind: amountPence < 0 ? 'refund' : 'purchase', cardSuffix: '41001', personId: 'ada', statementKey: NOV, importedAt: 'x', ...overrides,
})

function household(): BudgetDocument {
  let document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  document.workflow.setupComplete = true
  document.budget.accounts = [{ id: 'joint', name: 'Monzo Joint', provider: 'Monzo', ownerPersonIds: ['ada', 'ben'] }]
  document.budget.pots = [{ id: 'amex-pot', name: 'Amex', accountId: 'joint', kind: 'credit-card' }, { id: 'groceries', name: 'Groceries', accountId: 'joint' }, { id: 'treats', name: 'Treats', accountId: 'joint' }]
  document.card = {
    ...emptyCardTracker(),
    cards: [{ id: 'amex', name: 'Amex', closeDay: 24, dueDaysAfterClose: 25, payFromAccountId: 'joint', cardholders: [{ suffix: '41001', personId: 'ada' }], setAside: { potId: 'amex-pot', fromCloseDate: '2026-10-24' } }],
    transactions: [tx('tesco', '2026-11-05', 12000), tx('asos', '2026-11-03', 5398)],
  }
  document = sortTransaction(document, 'tesco', [{ amountPence: 12000, destination: pot('groceries') }], at('2026-11-05'))
  document = sortTransaction(document, 'asos', [{ amountPence: 5398, destination: pot('treats'), expectingBack: true, item: 'Coat' }], at('2026-11-04'))
  // Everything not held moved into the Amex pot on Sat 21 Nov.
  return recordMove(document, 'amex', ['tesco', 'asos'], at('2026-11-21'), 'move-1')
}
const pay = (document: BudgetDocument, date = '2026-12-18') => setSettleTick(document, NOV, SETTLE_PAY_KEY, 17398, at(date, 19))
const heldIn = (document: BudgetDocument, id: string) => [...heldOut(cardTracker(document)).get(id)?.values() ?? []].reduce((sum, row) => sum + row.pence, 0)
const refund = (document: BudgetDocument, statementKey: string, date: string): BudgetDocument => ({ ...document, card: { ...document.card!, transactions: [...document.card!.transactions, tx('asos-back', date, -5398, { statementKey })] } })

describe('returns held until the bill is paid (D5)', () => {
  it('stays held after the bill closes, until Pay: not spent, not to move', () => {
    const document = household()
    expect(heldIn(document, 'asos')).toBe(5398)
    // Fri 4 Dec: November has closed, but nothing's paid yet.
    expect(toMove(document, 'amex', undefined, '2026-12-04').map(row => row.transaction.id)).toEqual([])
    expect(spentByDestination(monthTransactions(cardTracker(document), '2026-11'), heldOut(cardTracker(document))).get('pot:treats')).toBeUndefined()
    expect(frontPlan(document, NOV)).toMatchObject({ pence: 5398, rows: [{ transaction: { id: 'asos' }, pence: 5398, held: true }] })
  })

  it('the refund lands before Pay: on the same bill it cancels, and the buffer covers nothing', () => {
    const document = linkRefund(refund(household(), NOV, '2026-11-20'), 'asos-back', 'asos', true, at('2026-11-21', 10))
    expect(frontPlan(document, NOV)).toBeNull()
    expect(heldIn(document, 'asos')).toBe(5398)
    expect(heldIn(document, 'asos-back')).toBe(-5398)
    expect(frontOf(cardTracker(pay(document)), NOV)).toBeUndefined()
  })

  it('the refund lands before Pay on the next bill: the Front is smaller, and it’s an ordinary refund', () => {
    const document = linkRefund(refund(household(), DEC, '2026-12-02'), 'asos-back', 'asos', true, at('2026-12-03'))
    expect(frontPlan(document, NOV)).toBeNull()
    expect(toMove(document, 'amex', undefined, '2026-12-03').map(row => [row.transaction.id, row.pence])).toEqual([['asos-back', -5398], ['asos', 5398]])
  })

  it('Pay comes first: the Front covers the return, it stays held, and the refund releases it to pay the buffer back', () => {
    let document = pay(household())
    const front = frontOf(cardTracker(document), NOV)!
    expect(front.transactions).toEqual([{ transactionId: 'asos', pence: 5398 }])
    // Still held in Treats: nothing to move while it's on its way back.
    expect(heldIn(document, 'asos')).toBe(5398)
    expect(toMove(document, 'amex', undefined, '2026-12-20')).toEqual([])
    expect(frontsOwed(document, '2026-12-20')).toMatchObject([{ owedPence: 5398, toMove: [], returns: 1, returnsPence: 5398 }])
    // The refund lands on December's bill and is linked: Treats gets it back from the Amex pot and pays the buffer back.
    document = linkRefund(refund(document, DEC, '2026-12-22'), 'asos-back', 'asos', true, at('2026-12-23'))
    expect(heldIn(document, 'asos')).toBe(0)
    const rows = toMove(document, 'amex', undefined, '2026-12-23')
    expect(rows.map(row => [row.transaction.id, row.pence, !!row.front])).toEqual([['asos-back', -5398, false], ['asos', 5398, true]])
    expect(frontsOwed(document, '2026-12-23')).toMatchObject([{ owedPence: 5398, toMovePence: 5398, returns: 0 }])
    document = recordMove(document, 'amex', ['asos-back', 'asos'], at('2026-12-23', 12), 'move-2')
    expect(frontsOwed(document, '2026-12-23')).toEqual([])
    // Treats is back where it started: −£53.98 to the buffer, +£53.98 from the Amex pot.
    expect(potBalance(document, 'treats', '2026-12-23').since).toEqual([])
  })

  it('Not coming back after Pay: the purchase counts in its pot, which pays the buffer back', () => {
    let document = notComingBack(pay(household()), 'asos', at('2026-12-21'))
    expect(heldIn(document, 'asos')).toBe(0)
    expect(spentByDestination(monthTransactions(cardTracker(document), '2026-11'), heldOut(cardTracker(document))).get('pot:treats')?.pence).toBe(5398)
    expect(frontsOwed(document, '2026-12-21')).toMatchObject([{ owedPence: 5398, toMovePence: 5398, returns: 0 }])
    document = recordMove(document, 'amex', ['asos'], at('2026-12-21', 12), 'move-2')
    expect(frontsOwed(document, '2026-12-21')).toEqual([])
  })

  it('a bill paid before D5 without a Front: held stops at Pay, as it did at close', () => {
    const document = household()
    const paid = { ...document, card: { ...document.card!, statements: { [NOV]: { cardId: 'amex', closeDate: '2026-11-24', ticks: { [SETTLE_PAY_KEY]: { amountPence: 17398, at: '2026-12-18T19:00:00.000Z' } } } } } }
    expect(heldIn(paid, 'asos')).toBe(0)
  })
})
