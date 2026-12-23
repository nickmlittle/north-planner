import { linked, reading } from '../test/bank'
import { setMonth } from '../test/months'
import { applyBank } from './bankRecords'
import { newBudgetDocument, type BudgetDocument } from './budgetDocument'
import { emptyCardTracker, type CardTransaction } from './cardTracker'
import { recordMove } from './setAside'

export const TODAY = '2026-12-09', MONTH = '2026-12'
export const pot = (potId: string) => ({ kind: 'pot' as const, potId })
export const tx = (id: string, date: string, amountPence: number, potId?: string): CardTransaction => ({
  id, cardId: 'amex', date, description: id, merchant: id.toUpperCase(), amountPence, kind: amountPence < 0 ? 'refund' : 'purchase', cardSuffix: '41001', statementKey: 'amex:2026-12-24', importedAt: '2026-12-09T07:00:00.000Z',
  ...potId ? { sort: { lines: [{ amountPence, destination: pot(potId) }], by: 'person' as const, at: '2026-12-09T07:00:00.000Z' } } : {},
})

/** Groceries: £400 planned and £150 of purchases, £70 of it already in the Amex pot and £80 still to move. */
export function household(main = false): BudgetDocument {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  document.workflow.setupComplete = true
  document.budget.categories = [{ id: 'c', name: 'Spending' }]
  document.budget.accounts = [{ id: 'joint', name: 'Joint', provider: 'Made-up bank', ownerPersonIds: ['ada', 'ben'] }]
  document.budget.pots = [{ id: 'amex-pot', name: 'Amex', accountId: 'joint' }, { id: 'groceries', name: 'Groceries', accountId: 'joint', ...main ? { main } : {} }, { id: 'bills', name: 'Bills', accountId: 'joint' }]
  const item = (potId: string, pence: number) => ({ id: `item-${potId}`, name: potId, categoryId: 'c', entryAmountPence: pence, amountPence: pence, frequency: 'monthly' as const, destination: pot(potId), funding: 'equal' as const })
  setMonth(document.budget, MONTH, [item('groceries', 40000), item('bills', 15000)])
  document.card = {
    ...emptyCardTracker(),
    cards: [{ id: 'amex', name: 'Amex', closeDay: 24, dueDaysAfterClose: 25, payFromAccountId: 'joint', cardholders: [], setAside: { potId: 'amex-pot', fromCloseDate: '2026-12-24' } }],
    pots: { bills: { kind: 'carries-over' } },
    imports: [{ at: '2026-12-09T07:00:00.000Z', cardId: 'amex', fileName: 'activity.xlsx', statementKey: 'amex:2026-12-24', rows: 3, added: 3, skipped: 0, sortedByRules: 0, latestDate: '2026-12-08', matchesSummary: true }],
    transactions: [tx('market', '2026-12-03', 7000, 'groceries'), tx('grocer', '2026-12-05', 8000, 'groceries'), tx('bakery', '2026-12-08', 3000)],
  }
  return recordMove(document, 'amex', ['market'], new Date('2026-12-04T09:00:00.000Z'), 'm1')
}
/** The household with a reading of the Groceries pot from the bank. */
export const holding = (pence: number, document = household(), at = '2026-12-09T08:00:00.000Z') => applyBank(document, linked({ groceries: reading(pence, at) }), TODAY)

/** Ada's own Treats, £120 planned and nothing spent, so the month doesn't list it yet. */
export function withTreats(): BudgetDocument {
  const document = household()
  document.budget.accounts.push({ id: 'ada-own', name: 'Ada', provider: 'Made-up bank', ownerPersonIds: ['ada'] })
  document.budget.pots.push({ id: 'treats', name: 'Treats', accountId: 'ada-own' })
  setMonth(document.budget, MONTH, [{ id: 'item-treats', name: 'treats', categoryId: 'c', entryAmountPence: 12000, amountPence: 12000, frequency: 'monthly', destination: pot('treats'), funding: 'equal' }])
  return document
}
/** The same with £50 in Treats, by the bank's reading. */
export const holdingTreats = (): BudgetDocument => applyBank(withTreats(), linked({ treats: reading(5000, '2026-12-09T08:00:00.000Z') }), TODAY)
