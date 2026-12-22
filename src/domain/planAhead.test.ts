import { describe, expect, it } from 'vitest'
import { newBudgetDocument, type BudgetDocument } from './budgetDocument'
import type { BudgetItem } from './budgetItem'
import { setItemPrice } from './itemPrices'
import { updateBudgetAtMonth, updateIncomeAtMonth } from './monthlyBudget'
import { itemFrom, itemNow, planAhead } from './planAhead'

const row = (id: string, pence: number, extra: Partial<BudgetItem> = {}): BudgetItem => ({ id, name: id, categoryId: 'c', entryAmountPence: pence, amountPence: pence, frequency: 'monthly', destination: { kind: 'pot', potId: 'subs' }, funding: 'equal', ...extra })
const plan = (...items: BudgetItem[]): BudgetDocument => {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  document.budget = { ...document.budget, accounts: [{ id: 'joint', name: 'Joint', provider: 'Monzo', accountTypeId: 'current-account', ownerPersonIds: ['ada', 'ben'] }],
    pots: [{ id: 'subs', name: 'Subscriptions', accountId: 'joint' }, { id: 'bills', name: 'Bills', accountId: 'joint' }], categories: [{ id: 'c', name: 'Home' }],
    incomeSources: [{ id: 'pay-ada', personId: 'ada', name: 'Salary', type: 'employment', baseAmountPence: 5000, changes: {} }, { id: 'pay-ben', personId: 'ben', name: 'Salary', type: 'employment', baseAmountPence: 5000, changes: {} }] }
  return { ...document, budget: updateBudgetAtMonth(document.budget, '2026-10', () => items) }
}
const price = (document: BudgetDocument, id: string, from: string, pence: number | null) => ({ ...document, budget: setItemPrice(document.budget, id, { from, pence }) })
const film = (document: BudgetDocument) => document.budget.items.find(item => item.id === 'film')!
const NOW = '2026-12'

describe('itemNow', () => {
  it('says the next price and how many follow', () => {
    const document = price(price(plan(row('film', 299)), 'film', '2027-06', 899), 'film', '2027-09', 999)
    expect(itemNow(film(document), NOW)).toMatchObject({ now: { amountPence: 299 }, next: { from: '2027-06', kind: 'price', amountPence: 899, more: 1 } })
  })
  it('an item that starts later has no price now', () => {
    const document = plan(row('energy', 100))
    const later = { ...document, budget: updateBudgetAtMonth(document.budget, '2027-01', items => [...items, row('film', 299)]) }
    expect(itemNow(film(later), NOW)).toEqual({ now: null, next: { from: '2027-01', kind: 'starts', amountPence: 299, more: 0 } })
  })
  it('an item that ends says when it stops', () => {
    expect(itemNow(film(price(plan(row('film', 299)), 'film', '2027-02', null)), NOW).next).toEqual({ from: '2027-02', kind: 'stops', more: 0 })
  })
  it('gives a yearly item’s next price by the month, like its price now', () => {
    const document = price(plan(row('film', 1000, { frequency: 'annually', entryAmountPence: 12000 })), 'film', '2027-02', 14400)
    expect(itemNow(film(document), NOW).next).toMatchObject({ amountPence: 1200 })
  })
  it('has nothing next when the price runs on, and nothing at all once it has stopped', () => {
    expect(itemNow(film(plan(row('film', 299))), NOW).next).toBeUndefined()
    expect(itemNow(film(price(plan(row('film', 299)), 'film', '2026-11', null)), NOW)).toEqual({ now: null })
  })
})

describe('planAhead', () => {
  it('lists only later months with a change, in order, each with what it leaves', () => {
    const document = price(price(price(plan(row('film', 299), row('energy', 1000)), 'energy', '2027-06', 2000), 'film', '2027-01', 899), 'film', '2026-11', 399)
    const months = planAhead(document, NOW)
    expect(months.map(month => month.month)).toEqual(['2027-01', '2027-06'])
    expect(months[0]).toMatchObject({ fit: { fits: true, spare: 10000 - 899 - 1000 }, changes: [{ kind: 'changed', item: { id: 'film', amountPence: 899 }, before: { amountPence: 399 }, fields: ['amount'] }] })
  })
  it('lists a pay change', () => {
    const document = plan(row('film', 299))
    const months = planAhead({ ...document, budget: updateIncomeAtMonth(document.budget, '2027-03', 'pay-ada', 6000) }, NOW)
    expect(months).toMatchObject([{ month: '2027-03', changes: [{ kind: 'pay', sourceId: 'pay-ada', personId: 'ada', beforePence: 5000, afterPence: 6000 }] }])
  })
  it('lists a pot, split or name change with its fields', () => {
    const document = plan(row('film', 299), row('energy', 1000))
    const budget = updateBudgetAtMonth(document.budget, '2027-01', items => items.map(item => item.id === 'film' ? { ...item, destination: { kind: 'pot', potId: 'bills' }, name: 'Films' } : { ...item, funding: 'proportional' }))
    const [month] = planAhead({ ...document, budget }, NOW)
    expect(month!.changes.map(change => change.kind === 'changed' && [change.item.id, change.fields])).toEqual([['energy', ['funding']], ['film', ['destination', 'name']]])
  })
  it('includes a linked month with nothing in it, once', () => {
    const document = price(plan(row('film', 299)), 'film', '2027-06', 899)
    expect(planAhead(document, NOW, '2027-02').map(month => [month.month, month.changes.length])).toEqual([['2027-02', 0], ['2027-06', 1]])
    expect(planAhead(document, NOW, '2027-06')).toHaveLength(1)
  })
  it('a month over the pay doesn’t fit', () => {
    expect(planAhead(price(plan(row('film', 299)), 'film', '2027-01', 12000), NOW)[0]!.fit).toMatchObject({ fits: false, over: 2000 })
  })
  it('leaves out a date where nothing differs in what’s planned, paid or named', () => {
    const document = plan(row('film', 299, { bill: { paidBy: 'direct-debit', day: 3 } }))
    const budget = updateBudgetAtMonth(document.budget, '2027-01', items => items.map(item => ({ ...item, bill: { paidBy: 'direct-debit' as const, day: 9 } })))
    expect(planAhead({ ...document, budget }, NOW)).toEqual([])
  })
})

describe('itemFrom', () => {
  it('is the item now, or as it starts when it hasn’t', () => {
    const document = plan(row('film', 299)), later = { ...document, budget: updateBudgetAtMonth(document.budget, '2027-02', items => [...items, row('gym', 1000)]) }
    expect(itemFrom(later.budget, 'film', NOW)).toMatchObject({ month: NOW, item: { id: 'film' } })
    expect(itemFrom(later.budget, 'gym', NOW)).toMatchObject({ month: '2027-02', item: { id: 'gym' } })
    expect(itemFrom(later.budget, 'gone', NOW)).toBeUndefined()
  })
})
