import { expect, it } from 'vitest'
import { decodeBudgetDocument } from './budgetDocument'
import { deleteScenario, saveScenario, type Scenario } from './scenarios'
import { tryItExample } from '../test/tryItExample'

const wedding: Scenario = { id: 's1', name: 'Wedding', savedAt: '2026-12-14T09:00:00.000Z', kind: 'cut', cuts: [{ potId: 'going-out', pence: 10000 }], months: 6, from: '2027-02', into: { newPot: { name: 'Wedding', accountId: 'joint' } } }
const car: Scenario = { id: 's2', name: 'Car', savedAt: '2026-12-15T09:00:00.000Z', kind: 'want', goal: { amount: 300000, potId: 'car', by: '2027-08', pots: ['going-out'] } }

it('saves newest first, replaces the same one, and deletes', () => {
  const document = tryItExample()
  const saved = saveScenario(saveScenario(document, wedding), car)
  expect(saved.scenarios).toEqual([car, wedding])
  expect(saveScenario(saved, { ...wedding, name: 'Big day' }).scenarios!.map(row => row.name)).toEqual(['Big day', 'Car'])
  expect(deleteScenario(deleteScenario(saved, 's1'), 's2').scenarios).toBeUndefined()
})

it('touches neither the plan nor payday', () => {
  const document = { ...tryItExample(), ticks: {} }
  const saved = saveScenario(document, wedding)
  expect(saved.budget).toBe(document.budget)
  expect(saved.ticks).toBe(document.ticks)
})

it('loads with a pot that has gone, and not with a broken shape', () => {
  const document = tryItExample()
  const gone: Scenario = { ...car, goal: { amount: 300000, potId: 'deleted-pot', by: '2027-08', pots: ['also-gone'] } }
  expect(decodeBudgetDocument(saveScenario(saveScenario(document, gone), wedding))!.scenarios).toHaveLength(2)
  expect(decodeBudgetDocument({ ...document, scenarios: [{ id: 1 }] })).toBeNull()
  expect(decodeBudgetDocument({ ...document, scenarios: [{ ...wedding, cuts: [{ potId: 'going-out' }] }] })).toBeNull()
})
