import { expect, it } from 'vitest'
import { defaultMonthlyBudget, type BudgetItem } from '../domain/monthlyBudget'
import { removalNote } from './removalNote'
import { setMonths } from '../test/months'

const film: BudgetItem = { id: 'film', name: 'Film club', categoryId: 'c', entryAmountPence: 299, amountPence: 299, frequency: 'monthly', destination: { kind: 'account', accountId: 'a' }, funding: 'equal' }
const price = (pence: number) => ({ ...film, entryAmountPence: pence, amountPence: pence })
const note = (months: Record<string, BudgetItem[]>, month = '2027-01') => {
  const budget = defaultMonthlyBudget()
  setMonths(budget, { '2026-10': [film], ...months })
  return removalNote(budget, film, month)
}

it('says nothing when nothing is planned for the item later', () => {
  expect(note({})).toBeUndefined()
  // A change already made, and one in the month it's removed from.
  expect(note({ '2026-12': [price(399)], '2027-01': [price(499)] })).toBeUndefined()
})

it('names what else goes', () => {
  expect(note({ '2027-06': [price(899)] })).toBe('This also removes the change to £8.99 in June 2027.')
  expect(note({ '2027-06': [{ ...film, name: 'Film night' }] })).toBe('This also removes its change in June 2027.')
  expect(note({ '2027-06': [price(899)], '2027-09': [price(999)] })).toBe('This also removes what’s planned for it in June 2027 and September 2027.')
  expect(note({ '2027-03': [price(899)], '2027-06': [price(999)], '2027-09': [film] })).toBe('This also removes what’s planned for it in March 2027, June 2027 and September 2027.')
  expect(note({ '2027-03': [], '2027-06': [film] })).toBe('This also removes what’s planned for it in June 2027.')
})
