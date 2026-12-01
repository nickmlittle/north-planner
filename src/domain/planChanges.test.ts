import { describe, expect, it } from 'vitest'
import { decodeBudgetDocument, newBudgetDocument, type BudgetDocument } from './budgetDocument'
import { checkPlan, itemsHash, planChanges, planCheckState, restorePlanCheck, undoCheckPlan } from './planChanges'
import { planRenewals } from './recurringBills'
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
      ['changed', 'car', ['funding']],
      ['removed', 'gym', []],
    ])
    expect(changes.items.find(row => row.item.id === 'energy')).toMatchObject({ before: { amountPence: 15000 } })
    // Moving it to another pot changes no amount: a tidy-up, not a change.
    expect(changes.tidyUps.map(row => [row.item.id, row.fields])).toEqual([['streaming', ['destination']]])
    expect(changes.income).toEqual([{ sourceId: 'b', personId: 'ben', name: 'Job', beforePence: 350000, afterPence: 360000 }])
    expect(changes.balance).toEqual({ beforePence: 750000 - 25000, afterPence: 760000 - 25000 })
    expect(changes).toMatchObject({ plannedPence: 25000, availablePence: 760000 })
  })
})

describe('replaced items and tidy-ups (audit 8 follow-up)', () => {
  /** November as Ada and Ben had it; December re-added Prime, renamed Joint's Spending, and moved Ada's to a new pot. */
  function reorganised() {
    const document = household()
    document.budget.accounts.push({ id: 'ada-own', name: 'Ada', ownerPersonIds: ['ada'] })
    document.budget.pots.push({ id: 'subs', name: 'Subscriptions', accountId: 'joint' }, { id: 'spending', name: 'Spending', accountId: 'joint' }, { id: 'going-out', name: 'Going out', accountId: 'joint' },
      { id: 'ada-spend', name: 'Spending', accountId: 'ada-own' }, { id: 'ada-going', name: 'Going out', accountId: 'ada-own' })
    const ada = { funding: 'single' as const, singleFunderId: 'ada' }
    document.budget.snapshots['2026-11'] = { items: [item('energy', 21000), item('prime', 900, { name: 'Amazon Prime', destination: pot('subs') }), item('spend', 40000, { name: 'Spending', destination: pot('spending') }), item('ada-out', 20000, { name: 'Going out', destination: pot('ada-spend'), ...ada })] }
    document.budget.snapshots['2026-12'] = { items: [item('energy', 17200), item('prime-2', 900, { name: 'Amazon Prime', destination: pot('subs') }), item('going', 40000, { name: 'Going out', destination: pot('going-out') }), item('ada-out', 20000, { name: 'Going out', destination: pot('ada-going'), ...ada }), item('claude', 1800, { name: 'Claude Code' })] }
    return document
  }

  it('counts only real changes: the same item added again isn’t one, and moves and renames are tidy-ups', () => {
    const changes = planChanges(reorganised(), '2026-11', '2026-12')
    expect(changes.items.map(row => [row.kind, row.item.name])).toEqual([['added', 'Claude Code'], ['changed', 'energy']])
    expect(changes.tidyUps.map(row => [row.item.name, row.before.name, row.fields, !!row.replaced])).toEqual([
      ['Going out', 'Spending', ['destination', 'name'], true],
      ['Going out', 'Going out', ['destination'], false],
    ])
  })

  it('shows an item added again at a new price as changed', () => {
    const document = reorganised()
    document.budget.snapshots['2026-12']!.items[1] = item('prime-2', 999, { name: 'Amazon Prime', destination: pot('subs') })
    expect(planChanges(document, '2026-11', '2026-12').items.find(row => row.item.name === 'Amazon Prime')).toMatchObject({ kind: 'changed', fields: ['amount'], replaced: true, before: { id: 'prime' } })
  })

  it('keeps a removal and an addition apart when nothing ties them', () => {
    const document = reorganised()
    document.budget.snapshots['2026-12']!.items[2] = item('going', 35000, { name: 'Going out', destination: pot('going-out') })
    const changes = planChanges(document, '2026-11', '2026-12')
    expect(changes.items.map(row => [row.kind, row.item.name])).toEqual([['added', 'Going out'], ['added', 'Claude Code'], ['changed', 'energy'], ['removed', 'Spending']])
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

  it('answers the month’s unanswered renewals as Same price, and Undo puts both back (audit 9, D4)', () => {
    const document = household()
    const yearly = (id: string, name: string, month: number, day: number) => item(id, 10000, { name, entryAmountPence: 120000, frequency: 'annually', bill: { day, month, paidBy: 'direct-debit' } })
    document.budget.snapshots['2026-11']!.items.push(yearly('breakdown', 'Breakdown cover', 12, 6), yearly('tv', 'TV licence', 12, 20), yearly('home', 'Home insurance', 1, 14))
    // TV licence was answered already, at an earlier date; Home insurance renews in January, so December's check leaves it.
    document.bills = { renewals: { tv: '2026-12-18' } }
    expect(planRenewals(document, '2026-12').map(row => [row.name, row.answered])).toEqual([['Breakdown cover', false], ['TV licence', true]])
    const checked = checkPlan(document, '2026-12', new Date('2026-11-30T09:00:00.000Z'))
    expect(checked.bills).toEqual({ renewals: { tv: '2026-12-18', breakdown: '2026-12-06' } })
    expect(planRenewals(checked, '2026-12').every(row => row.answered)).toBe(true)
    // Undo, after something else changed: the check and Breakdown cover's answer go; TV licence's stays as it was.
    const later = { ...checked, bills: { renewals: { ...checked.bills!.renewals, home: '2027-01-14' } } }
    const undone = undoCheckPlan(document, '2026-12')(later)
    expect(undone.planChecks).toBeUndefined()
    expect(undone.bills).toEqual({ renewals: { tv: '2026-12-18', home: '2027-01-14' } })
    // A month with no renewals leaves bills alone.
    expect(checkPlan(household(), '2026-12', new Date('2026-11-30T09:00:00.000Z'))).not.toHaveProperty('bills')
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
