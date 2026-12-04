import { newBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import type { BudgetItem } from '../domain/monthlyBudget'

const item = (id: string, name: string, pence: number, destination: BudgetItem['destination'], funding: Pick<BudgetItem, 'funding' | 'singleFunderId'>, categoryId = 'home'): BudgetItem =>
  ({ id, name, categoryId, entryAmountPence: pence, amountPence: pence, frequency: 'monthly', destination, ...funding })

/**
 * The sections plan's §3 examples 8 and 10 (example figures): Ben £4,500.00 on the 30th into Nationwide Ben, Ada
 * £3,400.00 on the 28th into Starling Ada, and £7,884.00 planned, of which £6,230.00 is joint and split by income
 * (Ben 56.96%). So January fits with £16.00 to spare: Ben £9.11 and Ada £6.89.
 */
export function planExample(): BudgetDocument {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ben', name: 'Ben' }, { id: 'ada', name: 'Ada' }] }
  document.budget.accounts = [
    { id: 'joint', name: 'Monzo Joint', provider: 'Monzo', accountTypeId: 'current-account', ownerPersonIds: ['ben', 'ada'] },
    { id: 'nationwide-ben', name: 'Nationwide Ben', provider: 'Nationwide', accountTypeId: 'current-account', ownerPersonIds: ['ben'] },
    { id: 'starling-ada', name: 'Starling Ada', provider: 'Starling', accountTypeId: 'current-account', ownerPersonIds: ['ada'] },
    { id: 'monzo-ben', name: 'Monzo Ben', provider: 'Monzo', accountTypeId: 'current-account', ownerPersonIds: ['ben'] },
    { id: 'monzo-ada', name: 'Monzo Ada', provider: 'Monzo', accountTypeId: 'current-account', ownerPersonIds: ['ada'] },
  ]
  document.budget.pots = [{ id: 'bills', name: 'Bills', accountId: 'joint' }, { id: 'groceries', name: 'Groceries', accountId: 'joint' }]
  document.budget.categories = [{ id: 'home', name: 'Home' }, { id: 'own', name: 'Own spending' }]
  document.budget.incomeSources = [
    { id: 'ben-pay', personId: 'ben', name: 'Salary', type: 'employment', baseAmountPence: 450000, changes: {}, payday: { day: 30, ifNotWorkingDay: 'previous' }, landsInAccountId: 'nationwide-ben' },
    { id: 'ada-pay', personId: 'ada', name: 'Salary', type: 'employment', baseAmountPence: 340000, changes: {}, payday: { day: 28, ifNotWorkingDay: 'previous' }, landsInAccountId: 'starling-ada' },
  ]
  document.budget.snapshots = { '2027-01': { items: [
    item('bills', 'Bills', 311500, { kind: 'pot', potId: 'bills' }, { funding: 'proportional' }),
    item('groceries', 'Groceries', 311500, { kind: 'pot', potId: 'groceries' }, { funding: 'proportional' }),
    item('ben-own', 'Ben’s spending', 94215, { kind: 'account', accountId: 'monzo-ben' }, { funding: 'single', singleFunderId: 'ben' }, 'own'),
    item('ada-own', 'Ada’s spending', 71185, { kind: 'account', accountId: 'monzo-ada' }, { funding: 'single', singleFunderId: 'ada' }, 'own'),
  ] } }
  return document
}
