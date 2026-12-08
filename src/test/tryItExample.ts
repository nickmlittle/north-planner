import type { BudgetDocument } from '../domain/budgetDocument'
import type { BudgetItem } from '../domain/monthlyBudget'
import { checkPotBalance } from '../domain/potBalances'
import { savePotKind } from '../domain/potKinds'
import { planExample } from './planExample'

const item = (id: string, name: string, pence: number, destination: BudgetItem['destination'], funderId?: string, categoryId = 'home'): BudgetItem =>
  ({ id, name, categoryId, entryAmountPence: pence, amountPence: pence, frequency: 'monthly', destination, ...funderId ? { funding: 'single', singleFunderId: funderId } : { funding: 'proportional' } })
const pot = (potId: string) => ({ kind: 'pot' as const, potId })
const account = (accountId: string) => ({ kind: 'account' as const, accountId })

/**
 * The sections plan's §3 examples 8 and 9 (example figures): `planExample`'s household with December 2026 at £7,884.00
 * (Ben £9.11 and Ada £6.89 to spare), and Car deposit checked at £800.00.
 */
export function tryItExample(): BudgetDocument {
  const document = planExample()
  document.budget.pots = [
    { id: 'bills', name: 'Bills', accountId: 'joint' }, { id: 'groceries', name: 'Groceries', accountId: 'joint' },
    { id: 'going-out', name: 'Going out', accountId: 'joint' }, { id: 'holidays', name: 'Holidays', accountId: 'joint' },
    { id: 'car', name: 'Car deposit', accountId: 'joint', kind: 'savings' },
    { id: 'ben-treats', name: 'Treats', accountId: 'monzo-ben' }, { id: 'ada-treats', name: 'Treats', accountId: 'monzo-ada' },
  ]
  document.budget.snapshots = { '2026-12': { items: [
    item('bills', 'Bills', 478000, pot('bills')),
    item('groceries', 'Groceries', 45000, pot('groceries')),
    item('going-out', 'Going out', 40000, pot('going-out')),
    item('holidays', 'Holidays', 40000, pot('holidays')),
    item('car', 'Car deposit', 20000, pot('car')),
    item('ben-treats', 'Treats', 19000, pot('ben-treats'), 'ben', 'own'),
    item('ben-own', 'Ben’s spending', 75216, account('monzo-ben'), 'ben', 'own'),
    item('ada-treats', 'Treats', 12500, pot('ada-treats'), 'ada', 'own'),
    item('ada-own', 'Ada’s spending', 58684, account('monzo-ada'), 'ada', 'own'),
  ] } }
  return checkPotBalance(savePotKind(document, 'bills', 'carries-over'), 'car', 80000, new Date('2026-12-15T09:00:00Z'))
}

/** Example 8's January: Groceries +£30.00, a new Gym £36.00 and Photo album £68.00, so £118.00 more than pay. */
export function januaryOver(document: BudgetDocument): BudgetDocument {
  const items = document.budget.snapshots['2026-12']!.items.map(row => row.id === 'groceries' ? { ...row, amountPence: 48000, entryAmountPence: 48000 } : row)
  return { ...document, budget: { ...document.budget, snapshots: { ...document.budget.snapshots, '2027-01': { items: [...items, item('gym', 'Gym', 3600, pot('bills')), item('album', 'Photo album', 6800, pot('bills'))] } } } }
}
