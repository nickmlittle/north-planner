import { newBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { setLiveOn, type LiveOnRule } from '../domain/liveOn'
import { checkPotBalance } from '../domain/potBalances'
import { setMonth } from './months'

export const LIVE_ON_RULE: LiveOnRule = { restPotId: 'contractor', goal: { potId: 'course', leftPence: 240000, eachPence: 80000, from: '2027-01' } }

/**
 * Ada is paid into Barclays on 23 December for January and lives on £3,100; Ben is paid £2,000 on 24 December. They split
 * £1,020 of rent by income, and Ada has £400 of spending money in Monzo. The Contractor savings pot holds £1,900.
 */
export function liveOnExample(rule: LiveOnRule | null = LIVE_ON_RULE): BudgetDocument {
  const document = newBudgetDocument()
  document.workflow = { ...document.workflow, setupComplete: true }
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  document.budget.categories = [{ id: 'home', name: 'Home' }]
  document.budget.accounts = [
    { id: 'joint', name: 'Joint account', provider: 'Monzo', ownerPersonIds: ['ada', 'ben'] },
    { id: 'pay', name: 'Current account', provider: 'Barclays', ownerPersonIds: ['ada'] },
    { id: 'monzo', name: 'Current account', provider: 'Monzo', ownerPersonIds: ['ada'] },
    { id: 'bens', name: 'Current account', provider: 'Starling', ownerPersonIds: ['ben'] },
  ]
  document.budget.pots = [
    { id: 'rent', name: 'Rent', accountId: 'joint' }, { id: 'fun', name: 'Spending', accountId: 'monzo' },
    { id: 'course', name: 'Course fees', accountId: 'monzo', kind: 'savings' }, { id: 'contractor', name: 'Contractor savings', accountId: 'monzo', kind: 'savings' },
  ]
  document.budget.incomeSources = [
    { id: 'a', personId: 'ada', name: 'Salary', type: 'employment', baseAmountPence: 310000, changes: {}, payday: { day: 23, ifNotWorkingDay: 'previous' }, landsInAccountId: 'pay' },
    { id: 'b', personId: 'ben', name: 'Salary', type: 'employment', baseAmountPence: 200000, changes: {}, payday: { day: 24, ifNotWorkingDay: 'previous' }, landsInAccountId: 'bens' },
  ]
  setMonth(document.budget, '2027-01', [
    { id: 'rent', name: 'Rent', categoryId: 'home', entryAmountPence: 102000, amountPence: 102000, frequency: 'monthly', funding: 'proportional', destination: { kind: 'pot', potId: 'rent' } },
    { id: 'fun', name: 'Spending', categoryId: 'home', entryAmountPence: 40000, amountPence: 40000, frequency: 'monthly', funding: 'single', singleFunderId: 'ada', destination: { kind: 'pot', potId: 'fun' } },
  ])
  if (rule) document.budget = setLiveOn(document.budget, '2027-01', 'ada', rule)
  return checkPotBalance(document, 'contractor', 190000, new Date('2026-12-20T09:00:00Z'))
}
