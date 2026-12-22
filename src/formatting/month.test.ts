import { expect, it } from 'vitest'
import { budgetEditScope, defaultMonthlyBudget, incomeEditScope, type IncomeSource } from '../domain/monthlyBudget'
import { editScopeLead, formatEditScope, monthName } from './month'
import { setMonths } from '../test/months'

it('labels the inclusive edit range and excludes the next saved budget', () => {
  const budget = defaultMonthlyBudget()
  setMonths(budget, { '2026-11': [], '2027-03': [] })
  expect(budgetEditScope(budget, '2026-12')).toEqual({ fromMonth: '2026-12', throughMonth: '2027-02' })
  expect(formatEditScope(budgetEditScope(budget, '2026-12'))).toBe('December 2026–February 2027')
  expect(formatEditScope(budgetEditScope(budget, '2027-02'))).toBe('February 2027')
  expect(formatEditScope(budgetEditScope(budget, '2027-03'))).toBe('March 2027 onward')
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
