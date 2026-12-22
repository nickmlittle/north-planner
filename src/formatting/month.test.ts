import { expect, it } from 'vitest'
import { defaultMonthlyBudget, editScopeOf, incomeEditScope, updateBudgetAtMonth, type BudgetItem, type IncomeSource } from '../domain/monthlyBudget'
import { editScopeLead, formatEditScope, monthName } from './month'
import { setMonths } from '../test/months'

it('labels how long an edit lasts: until the same detail of the same item next changes', () => {
  const rent: BudgetItem = { id: 'rent', name: 'Rent', categoryId: 'c', entryAmountPence: 10000, amountPence: 10000, frequency: 'monthly', destination: { kind: 'account', accountId: 'a' }, funding: 'equal' }
  const gym = { ...rent, id: 'gym', name: 'Gym' }, dearer = { entryAmountPence: 11000, amountPence: 11000 }, cheaper = { entryAmountPence: 9000, amountPence: 9000 }
  const budget = defaultMonthlyBudget()
  setMonths(budget, { '2026-11': [rent, gym], '2027-01': [rent, { ...gym, name: 'Swimming' }], '2027-03': [{ ...rent, ...dearer }, { ...gym, name: 'Swimming' }] })
  const label = (month: string, change: (items: BudgetItem[]) => BudgetItem[]) => formatEditScope(editScopeOf(budget, updateBudgetAtMonth(budget, month, change), month))
  const edit = (id: string, patch: Partial<BudgetItem>) => (items: BudgetItem[]) => items.map(item => item.id === id ? { ...item, ...patch } : item)
  expect(label('2026-12', edit('rent', cheaper))).toBe('December 2026–February 2027')
  expect(label('2027-02', edit('rent', cheaper))).toBe('February 2027')
  expect(label('2027-03', edit('rent', cheaper))).toBe('March 2027 onward')
  expect(label('2026-12', edit('rent', { name: 'Mortgage' }))).toBe('December 2026 onward')
  expect(label('2026-12', edit('gym', cheaper))).toBe('December 2026 onward')
  // The earliest end, when several details change.
  expect(label('2026-12', edit('gym', { ...cheaper, name: 'Climbing' }))).toBe('December 2026')
  expect(label('2026-12', items => items.filter(item => item.id !== 'rent'))).toBe('December 2026 onward')
  expect(label('2026-12', items => [...items, { ...rent, id: 'new' }])).toBe('December 2026 onward')
  expect(label('2026-12', items => items)).toBe('December 2026 onward')
})

it('handles January boundaries and income histories independently of budget dates', () => {
  const source: IncomeSource = { id: 'pay', personId: 'nick', name: 'Pay', type: 'employment', baseAmountPence: 100, changes: { '2026-11': 150, '2027-01': 200 } }
  expect(formatEditScope(incomeEditScope(source, '2026-11'))).toBe('November 2026–December 2026')
  expect(formatEditScope(incomeEditScope(source, '2027-01'))).toBe('January 2027 onward')
})

it('names a month, and leads a scope with what the edit really covers', () => {
  expect(monthName('2027-01')).toBe('January')
  expect(editScopeLead({ fromMonth: '2027-01', throughMonth: null })).toBe('From January')
  expect(editScopeLead({ fromMonth: '2027-01', throughMonth: '2027-01' })).toBe('January only')
  expect(editScopeLead({ fromMonth: '2027-01', throughMonth: '2027-02' })).toBe('January–February')
})
