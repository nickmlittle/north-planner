import { expect, it } from 'vitest'
import { decodeBudgetDocument, newBudgetDocument, type Scenario } from './budgetDocument'

const wedding: Scenario = { id: 's1', name: 'Wedding', savedAt: '2026-12-14T09:00:00.000Z', kind: 'cut', cuts: [{ potId: 'going-out', pence: 10000 }], months: 6, from: '2027-02', into: { newPot: { name: 'Wedding', accountId: 'joint' } } }
const car: Scenario = { id: 's2', name: 'Car', savedAt: '2026-12-15T09:00:00.000Z', kind: 'want', goal: { amount: 300000, potId: 'car', by: '2027-08', pots: ['going-out'] } }

it('decodes saved scenarios even when the pot no longer exists', () => {
  const document = newBudgetDocument()
  const gone: Scenario = { ...car, goal: { amount: 300000, potId: 'deleted-pot', by: '2027-08', pots: ['also-gone'] } }
  expect(decodeBudgetDocument({ ...document, scenarios: [gone, wedding] })?.scenarios).toStrictEqual([gone, wedding])
  expect(decodeBudgetDocument({ ...document, scenarios: [{ id: 1 }] })).toBeNull()
  expect(decodeBudgetDocument({ ...document, scenarios: [{ ...wedding, cuts: [{ potId: 'going-out' }] }] })).toBeNull()
})
