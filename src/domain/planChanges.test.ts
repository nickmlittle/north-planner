import { describe, expect, it } from 'vitest'
import { decodeBudgetDocument, newBudgetDocument, type BudgetDocument } from './budgetDocument'
import { checkPlan, itemsHash, planChanges, planCheckState, restorePlanCheck } from './planChanges'
import type { BudgetItem } from './monthlyBudget'

const pot = (potId: string) => ({ kind: 'pot' as const, potId })
const item = (id: string, amountPence: number, extra: Partial<BudgetItem> = {}): BudgetItem => ({ id, name: id, categoryId: 'c', entryAmountPence: amountPence, amountPence, frequency: 'monthly', destination: pot('bills'), funding: 'proportional', ...extra })

function household(): BudgetDocument {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  document.budget.categories = [{ id: 'c', name: 'Bills' }]
  document.budget.accounts = [{ id: 'joint', name: 'Joint', ownerPersonIds: ['ada', 'ben'] }]
  document.budget.pots = [{ id: 'bills', name: 'Bills', accountId: 'joint' }, { id: 'treats', name: 'Treats', accountId: 'joint' }]
  document.budget.incomeSources = [
    { id: 'a', personId: 'ada', name: 'Job', type: 'employment', baseAmountPence: 400000, changes: {} },
    { id: 'b', personId: 'ben', name: 'Job', type: 'employment', baseAmountPence: 350000, changes: {} },
  ]
  document.budget.snapshots['2026-11'] = { items: [item('energy', 15000), item('streaming', 1000), item('car', 5000), item('gym', 4000)] }
  return document
}

describe('planChanges', () => {
  it('has nothing to say when the month runs on from the one before', () => {
    expect(planChanges(household(), '2026-11', '2026-12')).toMatchObject({ items: [], income: [], balance: { beforePence: 750000 - 25000, afterPence: 750000 - 25000 } })
  })

  it('lists new, changed and gone items, and income that changed', () => {
    const document = household()
    document.budget.snapshots['2026-12'] = { items: [
      item('energy', 17200),
      item('streaming', 1000, { destination: pot('treats') }),
      item('car', 5000, { funding: 'single', singleFunderId: 'ada' }),
      item('claude', 1800),
    ] }
    document.budget.incomeSources[1]!.changes['2026-12'] = 360000
    const changes = planChanges(document, '2026-11', '2026-12')
    expect(changes.items.map(row => [row.kind, row.item.id, row.kind === 'changed' ? row.fields : []])).toEqual([
      ['added', 'claude', []],
      ['changed', 'energy', ['amount']],
      ['changed', 'streaming', ['destination']],
      ['changed', 'car', ['funding']],
      ['removed', 'gym', []],
    ])
    expect(changes.items.find(row => row.item.id === 'energy')).toMatchObject({ before: { amountPence: 15000 } })
    expect(changes.income).toEqual([{ sourceId: 'b', personId: 'ben', name: 'Job', beforePence: 350000, afterPence: 360000 }])
    expect(changes.balance).toEqual({ beforePence: 750000 - 25000, afterPence: 760000 - 25000 })
    expect(changes).toMatchObject({ plannedPence: 25000, availablePence: 760000 })
  })
})

describe('Looks right (MP1)', () => {
  it('stores when and a hash of the month’s items, reads changed once they differ, and undoes', () => {
    const document = household()
    expect(planCheckState(document, '2026-12')).toEqual({ state: 'unchecked' })
    const checked = checkPlan(document, '2026-12', new Date('2026-11-30T09:00:00.000Z'))
    expect(checked.planChecks).toEqual({ '2026-12': { at: '2026-11-30T09:00:00.000Z', itemsHash: itemsHash(document.budget, '2026-12') } })
    expect(planCheckState(checked, '2026-12')).toEqual({ state: 'checked', at: '2026-11-30T09:00:00.000Z' })
    // Same items in a new order: still checked.
    const reordered = { ...checked, budget: { ...checked.budget, snapshots: { ...checked.budget.snapshots, '2026-12': { items: [...checked.budget.snapshots['2026-11']!.items].reverse() } } } }
    expect(planCheckState(reordered, '2026-12').state).toBe('checked')
    const edited = { ...checked, budget: { ...checked.budget, snapshots: { ...checked.budget.snapshots, '2026-12': { items: [item('energy', 15100)] } } } }
    expect(planCheckState(edited, '2026-12').state).toBe('changed')
    expect(restorePlanCheck(checked, '2026-12', undefined)).not.toHaveProperty('planChecks')
  })

  it('is validated, and an older document without it still loads', () => {
    const document = household()
    expect(decodeBudgetDocument(JSON.parse(JSON.stringify(document)))).toEqual(document)
    const checked = checkPlan(document, '2026-12', new Date('2026-11-30T09:00:00.000Z'))
    expect(decodeBudgetDocument(JSON.parse(JSON.stringify(checked)))).toEqual(checked)
    for (const bad of [{ '2026-13': { at: '2026-11-30T09:00:00.000Z', itemsHash: 'x' } }, { '2026-12': { at: 'soon', itemsHash: 'x' } }, { '2026-12': { at: '2026-11-30T09:00:00.000Z', itemsHash: '' } }, []]) {
      expect(decodeBudgetDocument({ ...JSON.parse(JSON.stringify(document)), planChecks: bad })).toBeNull()
    }
  })
})
