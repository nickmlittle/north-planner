import { describe, expect, it } from 'vitest'
import { decodeBudgetDocument, newBudgetDocument, type BudgetDocument } from './budgetDocument'
import { planChanges } from './planChanges'
import { renewalsInView } from './recurringBills'
import type { BudgetItem } from './monthlyBudget'
import { itemsIn, editIn, setMonth } from '../test/months'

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
  setMonth(document.budget, '2026-11', [item('energy', 15000), item('streaming', 1000), item('car', 5000), item('gym', 4000)])
  return document
}

describe('planChanges', () => {
  it('has nothing to say when the month runs on from the one before', () => {
    expect(planChanges(household(), '2026-11', '2026-12')).toMatchObject({ items: [], income: [], balance: { beforePence: 750000 - 25000, afterPence: 750000 - 25000 } })
  })

  it('lists new, changed and gone items, and income that changed', () => {
    const document = household()
    setMonth(document.budget, '2026-12', [
      item('energy', 17200),
      item('streaming', 1000, { destination: pot('treats') }),
      item('car', 5000, { funding: 'single', singleFunderId: 'ada' }),
      item('claude', 1800),
    ])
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

describe('replaced items and tidy-ups', () => {
  /** November as Ada and Ben had it; December re-added Prime, renamed Joint's Spending, and moved Ada's to a new pot. */
  function reorganised() {
    const document = household()
    document.budget.accounts.push({ id: 'ada-own', name: 'Ada', ownerPersonIds: ['ada'] })
    document.budget.pots.push({ id: 'subs', name: 'Subscriptions', accountId: 'joint' }, { id: 'spending', name: 'Spending', accountId: 'joint' }, { id: 'going-out', name: 'Going out', accountId: 'joint' },
      { id: 'ada-spend', name: 'Spending', accountId: 'ada-own' }, { id: 'ada-going', name: 'Going out', accountId: 'ada-own' })
    const ada = { funding: 'single' as const, singleFunderId: 'ada' }
    setMonth(document.budget, '2026-11', [item('energy', 21000), item('prime', 900, { name: 'Amazon Prime', destination: pot('subs') }), item('spend', 40000, { name: 'Spending', destination: pot('spending') }), item('ada-out', 20000, { name: 'Going out', destination: pot('ada-spend'), ...ada })])
    setMonth(document.budget, '2026-12', [item('energy', 17200), item('prime-2', 900, { name: 'Amazon Prime', destination: pot('subs') }), item('going', 40000, { name: 'Going out', destination: pot('going-out') }), item('ada-out', 20000, { name: 'Going out', destination: pot('ada-going'), ...ada }), item('claude', 1800, { name: 'Claude Code' })])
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
    editIn(document.budget, '2026-12', items => { items[1] = item('prime-2', 999, { name: 'Amazon Prime', destination: pot('subs') }) })
    expect(planChanges(document, '2026-11', '2026-12').items.find(row => row.item.name === 'Amazon Prime')).toMatchObject({ kind: 'changed', fields: ['amount'], replaced: true, before: { id: 'prime' } })
  })

  it('keeps a removal and an addition apart when nothing ties them', () => {
    const document = reorganised()
    editIn(document.budget, '2026-12', items => { items[2] = item('going', 35000, { name: 'Going out', destination: pot('going-out') }) })
    const changes = planChanges(document, '2026-11', '2026-12')
    expect(changes.items.map(row => [row.kind, row.item.name])).toEqual([['added', 'Going out'], ['added', 'Claude Code'], ['changed', 'energy'], ['removed', 'Spending']])
  })
})

describe('documents containing monthly plan checks', () => {
  it('a document that stored monthly checks still loads, without them, and a renewal stays unanswered', () => {
    const document = household()
    const yearly = item('breakdown', 10000, { name: 'Breakdown cover', entryAmountPence: 120000, frequency: 'annually', bill: { day: 6, month: 12, paidBy: 'direct-debit' } })
    setMonth(document.budget, '2026-11', [...itemsIn(document.budget, '2026-11'), yearly])
    expect(decodeBudgetDocument(JSON.parse(JSON.stringify(document)))).toEqual(document)
    // Whatever was stored, valid or not, is ignored.
    for (const stored of [{ '2026-12': { at: '2026-11-30T09:00:00.000Z', itemsHash: 'abc:3' } }, { '2026-13': 'x' }, []]) {
      const loaded = decodeBudgetDocument({ ...JSON.parse(JSON.stringify(document)), planChecks: stored })
      expect(loaded).toEqual(document)
      expect(loaded).not.toHaveProperty('planChecks')
      expect(renewalsInView(loaded!, '2026-12-01').map(row => [row.item.name, row.answered])).toEqual([['Breakdown cover', false]])
    }
  })
})
