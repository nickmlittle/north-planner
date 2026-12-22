import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { BudgetItem } from './budgetItem'
import { itemsAt, type DatedItem } from './datedItems'
import { laterPrices, removePriceChange, setItemPrice, setLaterPrices } from './itemPrices'
import { defaultMonthlyBudget, updateBudgetAtMonth, validMonthlyBudget, type MonthlyBudget } from './monthlyBudget'

const pot = (potId: string) => ({ kind: 'pot' as const, potId })
const film: BudgetItem = { id: 'film', name: 'Film club', categoryId: 'c', entryAmountPence: 1000, amountPence: 1000, frequency: 'monthly', destination: pot('subs'), funding: 'equal' }
const plan = (extra: Partial<BudgetItem> = {}): MonthlyBudget => {
  const budget = { ...defaultMonthlyBudget(), accounts: [{ id: 'joint', name: 'Joint', provider: 'Monzo', accountTypeId: 'current-account' as const, ownerPersonIds: ['ada', 'ben'] }],
    pots: [{ id: 'subs', name: 'Subscriptions', accountId: 'joint' }, { id: 'bills', name: 'Bills', accountId: 'joint' }], categories: [{ id: 'c', name: 'Home' }] }
  return updateBudgetAtMonth(budget, '2026-10', () => [{ ...film, ...extra }])
}
const set = (budget: MonthlyBudget, from: string, pence: number | null, replaces?: string) => setItemPrice(budget, 'film', { from, pence }, replaces)
const at = (budget: MonthlyBudget, month: string) => itemsAt(budget.items, month).find(row => row.id === 'film')
const prices = (budget: MonthlyBudget, ...months: string[]) => months.map(month => at(budget, month)?.entryAmountPence ?? null)
const later = (budget: MonthlyBudget, month = '2026-12') => laterPrices(budget.items[0]!, month)

describe('setItemPrice', () => {
  it('runs until the next change', () => {
    const budget = set(set(plan(), '2027-06', 1500), '2027-01', 1200)
    expect(prices(budget, '2026-12', '2027-01', '2027-05', '2027-06')).toEqual([1000, 1200, 1200, 1500])
    expect(later(budget)).toEqual([{ from: '2027-01', pence: 1200 }, { from: '2027-06', pence: 1500 }])
    expect(validMonthlyBudget(budget)).toBe(true)
  })
  it('moves a change without leaving a copy', () => {
    const budget = set(set(plan(), '2027-06', 1500), '2027-03', 1500, '2027-06')
    expect(later(budget)).toEqual([{ from: '2027-03', pence: 1500 }])
    expect(budget.items[0]!.spans[0]!.changes['2027-06']).toBeUndefined()
  })
  it('moves a stop later without leaving a copy', () => {
    const budget = set(set(plan(), '2027-01', null), '2027-04', null, '2027-01')
    expect(prices(budget, '2027-03', '2027-04')).toEqual([1000, null])
    expect(later(budget)).toEqual([{ from: '2027-04', pence: null }])
  })
  it('stops, and removing the stop brings it back as it was', () => {
    const budget = plan(), stopped = set(budget, '2027-01', null)
    expect(prices(stopped, '2026-12', '2027-01', '2028-01')).toEqual([1000, null, null])
    expect(validMonthlyBudget(stopped)).toBe(true)
    expect(removePriceChange(stopped, 'film', '2027-01')).toEqual(budget)
  })
  it('a price after the stop brings it back with its last pot and split', () => {
    const moved = updateBudgetAtMonth(plan(), '2026-11', rows => rows.map(row => ({ ...row, destination: pot('bills'), funding: 'single' as const, singleFunderId: 'ada' })))
    const budget = set(set(moved, '2027-01', null), '2027-03', 1100)
    expect(prices(budget, '2026-12', '2027-02', '2027-03')).toEqual([1000, null, 1100])
    expect(at(budget, '2027-03')).toMatchObject({ destination: pot('bills'), funding: 'single', singleFunderId: 'ada' })
    expect(later(budget)).toEqual([{ from: '2027-01', pence: null }, { from: '2027-03', pence: 1100 }])
    expect(validMonthlyBudget(budget)).toBe(true)
    expect(later(removePriceChange(budget, 'film', '2027-03'))).toEqual([{ from: '2027-01', pence: null }])
  })
  it('a price in place of a stop runs on as one item, so later edits reach it', () => {
    const budget = set(set(plan(), '2027-03', null), '2027-03', 499, '2027-03')
    expect(later(budget)).toEqual([{ from: '2027-03', pence: 499 }])
    expect(budget.items[0]!.spans).toHaveLength(1)
    const edited = updateBudgetAtMonth(budget, '2026-12', rows => rows.map(row => ({ ...row, name: 'Cinema club', destination: pot('bills') })))
    expect(at(edited, '2027-03')).toMatchObject({ name: 'Cinema club', destination: pot('bills'), entryAmountPence: 499 })
    expect(removePriceChange(budget, 'film', '2027-03')).toEqual(plan())
  })
  it('a price equal to the one before it saves no change', () => {
    const budget = plan()
    expect(set(budget, '2027-01', 1000)).toBe(budget)
  })
  it('keeps other details planned for that month', () => {
    const planned = updateBudgetAtMonth(plan(), '2027-01', rows => rows.map(row => ({ ...row, destination: pot('bills') })))
    const budget = set(planned, '2027-01', 1200)
    expect(at(budget, '2027-01')).toMatchObject({ entryAmountPence: 1200, destination: pot('bills') })
    expect(removePriceChange(budget, 'film', '2027-01')).toEqual(planned)
  })
  it('takes a yearly price as entered', () => {
    const budget = set(plan({ frequency: 'annually', entryAmountPence: 12000, amountPence: 1000 }), '2027-01', 14400)
    expect(at(budget, '2027-01')).toMatchObject({ entryAmountPence: 14400, amountPence: 1200 })
  })
  it('leaves fixed amounts alone, as they add up to their own price', () => {
    const budget = plan({ funding: 'fixed', contributions: [{ personId: 'ada', amountPence: 600 }, { personId: 'ben', amountPence: 400 }] })
    expect(set(budget, '2027-01', 1200)).toBe(budget)
    expect(prices(set(budget, '2027-01', null), '2027-01')).toEqual([null])
  })
  it('takes a fixed price and its split away together', () => {
    const budget = plan({ funding: 'fixed', contributions: [{ personId: 'ada', amountPence: 600 }, { personId: 'ben', amountPence: 400 }] })
    const changed = updateBudgetAtMonth(budget, '2027-01', rows => rows.map(row => ({ ...row, entryAmountPence: 1200, amountPence: 1200, contributions: [{ personId: 'ada', amountPence: 700 }, { personId: 'ben', amountPence: 500 }] })))
    expect(removePriceChange(changed, 'film', '2027-01')).toEqual(budget)
  })
})

describe('laterPrices', () => {
  it('lists the start of an item that hasn’t started', () => {
    const budget = updateBudgetAtMonth({ ...plan(), items: [] }, '2027-02', () => [film])
    expect(later(budget)).toEqual([{ from: '2027-02', pence: 1000 }])
  })
  it('leaves out a change that isn’t to the price', () => {
    expect(later(updateBudgetAtMonth(plan(), '2027-01', rows => rows.map(row => ({ ...row, name: 'Films' }))))).toEqual([])
  })
})

it('keeps every item in the dated fixture valid', () => {
  const { budget } = JSON.parse(readFileSync('docs/fixtures/plan-dated-items.json', 'utf8')) as { budget: MonthlyBudget }
  expect(validMonthlyBudget(budget)).toBe(true)
  for (const item of budget.items as DatedItem[]) for (const month of ['2026-10', '2026-12', '2027-01', '2027-06']) {
    for (const change of [{ from: month, pence: 1234 }, { from: month, pence: null }]) {
      const next = setItemPrice(budget, item.id, change)
      expect(validMonthlyBudget(next), `${item.id} ${month} ${change.pence}`).toBe(true)
      for (const row of laterPrices(next.items.find(entry => entry.id === item.id) ?? item, '2026-10'))
        expect(validMonthlyBudget(removePriceChange(next, item.id, row.from)), `${item.id} without ${row.from}`).toBe(true)
    }
  }
})

describe('setLaterPrices', () => {
  const setAll = (budget: MonthlyBudget, list: { from: string; pence: number | null }[], frequency?: 'monthly' | 'annually') => setLaterPrices(budget, 'film', '2026-12', list, frequency)

  it('saves the list as given, and nothing when it’s already so', () => {
    const list = [{ from: '2027-01', pence: 299 }, { from: '2027-04', pence: null }]
    const budget = setAll(plan(), list)
    expect(later(budget)).toEqual(list)
    expect(prices(budget, '2026-12', '2027-01', '2027-03', '2027-04')).toEqual([1000, 299, 299, null])
    expect(setAll(budget, list)).toBe(budget)
    expect(validMonthlyBudget(budget)).toBe(true)
  })
  it('takes away what isn’t in the list', () => {
    const budget = setAll(plan(), [{ from: '2027-01', pence: 299 }, { from: '2027-04', pence: null }])
    expect(setAll(budget, [])).toEqual(plan())
  })
  it('moving a stop later keeps the return after it', () => {
    const budget = setAll(plan(), [{ from: '2027-01', pence: null }, { from: '2027-06', pence: 1100 }])
    const moved = setAll(budget, [{ from: '2027-03', pence: null }, { from: '2027-06', pence: 1100 }])
    expect(prices(moved, '2027-02', '2027-03', '2027-05', '2027-06')).toEqual([1000, null, null, 1100])
    expect(validMonthlyBudget(moved)).toBe(true)
  })
  it('a new how often reaches every later price', () => {
    const yearly = updateBudgetAtMonth(set(plan(), '2027-06', 1500), '2026-12', rows => rows.map(row => ({ ...row, frequency: 'annually' as const, amountPence: 83 })))
    const budget = setAll(yearly, [{ from: '2027-06', pence: 12000 }], 'annually')
    expect(at(budget, '2027-06')).toMatchObject({ frequency: 'annually', entryAmountPence: 12000, amountPence: 1000 })
  })
  it('a new how often takes the bill’s new date with it', () => {
    const bill = { paidBy: 'direct-debit' as const, day: 8 }, yearly = { ...bill, month: 12, remindWeeks: 4 as const }
    const before = updateBudgetAtMonth(set(plan({ bill }), '2027-06', 1500), '2026-12', rows => rows.map(row => ({ ...row, frequency: 'annually' as const, amountPence: 83, bill: yearly })))
    const budget = setAll(before, [{ from: '2027-06', pence: 12000 }], 'annually')
    expect(at(budget, '2027-06')).toMatchObject({ frequency: 'annually', entryAmountPence: 12000, bill: yearly })
    expect(validMonthlyBudget(budget)).toBe(true)
  })
})
