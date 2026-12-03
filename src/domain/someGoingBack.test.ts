import { describe, expect, it } from 'vitest'
import { newBudgetDocument, type BudgetDocument } from './budgetDocument'
import { monthTransactions, spentByDestination } from './cardSpending'
import { SETTLE_PAY_KEY, setSettleTick, settleWithoutFinal } from './cardStatements'
import { cardTracker, emptyCardTracker, type CardTransaction } from './cardTracker'
import { sortTransaction } from './cardSorting'
import { expectingBack, heldOut, linkRefund, someGoingBack, someGoingBackLines } from './expectingBack'
import type { BudgetDestination } from './monthlyBudget'
import { floatParts } from './payFloat'
import { toMove } from './setAside'

const NOV = 'amex:2026-11-24', DEC = 'amex:2026-12-24'
const treats: BudgetDestination = { kind: 'pot', potId: 'treats' }
const at = (date: string) => new Date(`${date}T09:00:00Z`)
const tx = (id: string, date: string, amountPence: number, overrides: Partial<CardTransaction> = {}): CardTransaction => ({
  id, cardId: 'amex', date, description: id.toUpperCase(), merchant: id.toUpperCase(), amountPence, kind: amountPence < 0 ? 'refund' : 'purchase', cardSuffix: '41001', personId: 'ada', statementKey: NOV, importedAt: 'x', ...overrides,
})

/** Ada's ASOS order, £72.98 (example figures): she answers "Mine · some is going back". */
function household(): BudgetDocument {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  document.budget.accounts = [{ id: 'joint', name: 'Monzo Joint', provider: 'Monzo', ownerPersonIds: ['ada', 'ben'] }]
  document.budget.pots = [{ id: 'amex-pot', name: 'Amex', accountId: 'joint', kind: 'credit-card' }, { id: 'treats', name: 'Treats', accountId: 'joint' }]
  document.card = {
    ...emptyCardTracker(),
    cards: [{ id: 'amex', name: 'Amex', closeDay: 24, dueDaysAfterClose: 25, payFromAccountId: 'joint', cardholders: [{ suffix: '41001', personId: 'ada' }], setAside: { potId: 'amex-pot', fromCloseDate: '2026-11-24' } }],
    transactions: [tx('asos', '2026-11-05', 7298)],
  }
  return sortTransaction(document, 'asos', someGoingBackLines({ amountPence: 7298 }, treats), at('2026-11-06'))
}

describe('Mine · some is going back (sections F2)', () => {
  it('is expecting back with no amount: the whole purchase held, not spent, not moved, floated at Pay', () => {
    const document = household()
    const purchase = cardTracker(document).transactions[0]!
    expect(someGoingBack(purchase)).toBe(true)
    expect([...heldOut(cardTracker(document)).get('asos')!.values()].map(row => row.pence)).toEqual([7298])
    expect(expectingBack(cardTracker(document)).map(row => row.outPence)).toEqual([7298])
    expect(spentByDestination(monthTransactions(cardTracker(document), '2026-11'), heldOut(cardTracker(document))).get('pot:treats')?.pence ?? 0).toBe(0)
    expect(toMove(document, 'amex', undefined, '2026-11-30')).toEqual([])
    expect(floatParts(document, NOV)).toEqual([{ kind: 'return', key: 'return', count: 1, pence: 7298 }])
    // An item ticked Back by name isn't "some".
    expect(someGoingBack({ ...purchase, sort: { ...purchase.sort!, lines: [{ ...purchase.sort!.lines[0]!, item: 'Coat' }] } })).toBe(false)
  })

  it('shows the net once the refund is linked: the rest counts as spending and moves', () => {
    let document = setSettleTick(settleWithoutFinal(household(), NOV, at('2026-11-30')), NOV, SETTLE_PAY_KEY, 7298, at('2026-12-18'))
    document = { ...document, card: { ...document.card!, transactions: [...document.card!.transactions, tx('asos-back', '2026-12-10', -3000, { statementKey: DEC })] } }
    document = linkRefund(document, 'asos-back', 'asos', true, at('2026-12-11'))
    expect(expectingBack(cardTracker(document))).toEqual([])
    // £72.98 bought, £30.00 back: £42.98 net in Treats.
    const spent = (month: string) => spentByDestination(monthTransactions(cardTracker(document), month), heldOut(cardTracker(document))).get('pot:treats')?.pence ?? 0
    expect(spent('2026-11') + spent('2026-12')).toBe(4298)
    expect(toMove(document, 'amex', undefined, '2026-12-11').reduce((sum, row) => sum + row.pence, 0)).toBe(4298)
  })
})
