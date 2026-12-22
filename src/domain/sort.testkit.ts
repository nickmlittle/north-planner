/** The household in docs/design/examples/sort, as a budget: what Sort's tests and visual checks open. */
import { newBudgetDocument, type BudgetDocument } from './budgetDocument'
import { markWaiting } from './cardSorting'
import { emptyCardTracker, type CardTransaction, type TransactionSort } from './cardTracker'
import { setMonth } from '../test/months'

export const TODAY = '2026-12-20'
export const pot = (potId: string) => ({ kind: 'pot' as const, potId })
const at = '2026-12-20T09:30:00.000Z'

export const tx = (id: string, date: string, description: string, amountPence: number, overrides: Partial<CardTransaction> = {}): CardTransaction => ({
  id, cardId: 'amex', date, description, merchant: description.toUpperCase(), amountPence, kind: amountPence < 0 ? 'refund' : 'purchase', cardSuffix: '41001', statementKey: 'amex:2026-12-24', personId: 'ada', importedAt: at, ...overrides,
})
export const ben = { personId: 'ben', cardSuffix: '41009' }
const placed = (potId: string, amountPence: number, how: Partial<TransactionSort> = {}): Partial<CardTransaction> => ({ sort: { lines: [{ amountPence, destination: pot(potId) }], by: 'person', at, ...how } })
/** Placed by North and not looked at yet. */
export const byRule = (potId: string, amountPence: number, ruleId?: string) => placed(potId, amountPence, { by: 'rule', ...ruleId ? { ruleId } : {} })
/** Placed by someone before this upload, so not part of today's Placed. */
export const byHand = (potId: string, amountPence: number) => placed(potId, amountPence, { at: '2026-12-09T20:00:00.000Z' })

/**
 * Ada and Ben on Sunday 20 December, the Amex uploaded this morning: four rows to sort, three North placed by rule or the
 * last time, and older rows sorted by hand. Eating out and Treats are each in Joint and in Ada's own account.
 */
export function sortHousehold({ waiting = false }: { waiting?: boolean } = {}): BudgetDocument {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  document.workflow.setupComplete = true
  document.budget.accounts = [
    { id: 'joint', name: 'Joint', provider: 'Monzo', ownerPersonIds: ['ada', 'ben'] },
    { id: 'ada-own', name: 'Ada', provider: 'Monzo', ownerPersonIds: ['ada'] },
    { id: 'ben-own', name: 'Ben', provider: 'Starling', ownerPersonIds: ['ben'] },
  ]
  document.budget.pots = [
    { id: 'amex-pot', name: 'Amex', accountId: 'joint' },
    { id: 'groceries', name: 'Groceries', accountId: 'joint' }, { id: 'eating-out', name: 'Eating out', accountId: 'joint' }, { id: 'household', name: 'Household', accountId: 'joint' },
    { id: 'bills', name: 'Bills', accountId: 'joint' }, { id: 'transport', name: 'Transport', accountId: 'joint' }, { id: 'joint-treats', name: 'Treats', accountId: 'joint' },
    { id: 'ada-treats', name: 'Treats', accountId: 'ada-own' }, { id: 'ada-eating', name: 'Eating out', accountId: 'ada-own' }, { id: 'clothes', name: 'Clothes', accountId: 'ada-own' },
    { id: 'climbing', name: 'Climbing', accountId: 'ben-own' },
  ]
  document.budget.categories = [{ id: 'spending', name: 'Spending' }]
  const item = (potId: string, pounds: number, name = potId) => ({ id: `item-${potId}`, name, categoryId: 'spending', entryAmountPence: pounds * 100, amountPence: pounds * 100, frequency: 'monthly' as const, destination: pot(potId), funding: 'equal' as const })
  const items = [item('groceries', 300), item('eating-out', 150), item('household', 100), item('transport', 80), item('bills', 900), item('ada-treats', 120), item('ada-eating', 60), item('climbing', 50)]
  setMonth(document.budget, '2026-11', items)
  setMonth(document.budget, '2026-12', items)
  document.card = {
    ...emptyCardTracker(),
    cards: [{ id: 'amex', name: 'Amex', closeDay: 24, dueDaysAfterClose: 25, payFromAccountId: 'joint', cardholders: [{ suffix: '41001', personId: 'ada' }, { suffix: '41009', personId: 'ben' }], setAside: { potId: 'amex-pot', fromCloseDate: '2026-12-24' } }],
    pots: { bills: { kind: 'carries-over' } },
    rules: [{ id: 'r-grocer', contains: 'GREEN GROCER', destination: pot('groceries'), createdAt: at }],
    imports: [{ at, cardId: 'amex', fileName: 'activity.xlsx', statementKey: 'amex:2026-12-24', rows: 34, added: 31, skipped: 3, sortedByRules: 1, latestDate: '2026-12-19', matchesSummary: true }],
    transactions: [
      tx('gardeners', '2026-12-19', 'The Gardener’s Arms', 6250),
      tx('pret', '2026-12-19', 'Pret A Manger', 480),
      tx('amazon', '2026-12-18', 'Amazon', 5299),
      tx('boots', '2026-12-15', 'Boots', 1800, ben),
      tx('grocer', '2026-12-17', 'Green Grocer', 8560, byRule('groceries', 8560, 'r-grocer')),
      tx('bakery', '2026-12-16', 'Corner Bakery', 1200, byRule('eating-out', 1200)),
      tx('tiles', '2026-12-14', 'Hudson Home', 3400, byRule('household', 3400)),
      tx('market', '2026-12-08', 'Market Hall', 14000, byHand('groceries', 14000)),
      tx('gardeners-old', '2026-12-05', 'The Gardener’s Arms', 8450, byHand('eating-out', 8450)),
      tx('boots-old', '2026-12-04', 'Boots', 4000, byHand('household', 4000)),
      tx('book', '2026-12-03', 'Book Nook', 4200, byHand('ada-treats', 4200)),
      tx('lunch', '2026-12-02', 'Corner Cafe', 2240, byHand('ada-eating', 2240)),
    ],
  }
  if (!waiting) return document
  document.card.transactions.push(tx('zara', '2026-12-13', 'Zara', 6800, ben), tx('lewis', '2026-12-12', 'John Lewis', 3800))
  const asked = markWaiting(document, 'zara', { kind: 'person', personId: 'ben' }, 'Keeping both?', new Date(at))
  return markWaiting(asked, 'lewis', { kind: 'discuss' }, undefined, new Date(at))
}
