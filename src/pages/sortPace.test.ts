import { expect, it } from 'vitest'
import type { BudgetDocument } from '../domain/budgetDocument'
import { holding, holdingTreats, household, MONTH, pot, TODAY, tx, withTreats } from '../domain/potLeft.testkit'
import { pickerPace, placeImpact } from './sortPace'

const placing = (document: BudgetDocument, potId: string) => {
  const snack = tx('snack', '2026-12-08', 500)
  document.card = { ...document.card!, transactions: [...document.card!.transactions, snack] }
  return placeImpact(document, snack, pot(potId), TODAY).text
}
const option = (document: BudgetDocument, potId: string) => pickerPace(document, MONTH, TODAY)(pot(potId)).text

it('says no more is left than a linked pot holds, before and after a placement', () => {
  expect([option(household(), 'groceries'), option(holding(18000), 'groceries'), option(holding(5000), 'groceries')]).toEqual(['£250.00 left', '£100.00 left', '£0.00 left'])
  expect(placing(household(), 'groceries')).toBe('Groceries: £250.00 left → £245.00 left')
  expect(placing(holding(18000), 'groceries')).toBe('Groceries: £100.00 left → £95.00 left')
})

it('does the same for a pot with nothing spent from it yet', () => {
  expect(placing(withTreats(), 'treats')).toBe('Treats: £120.00 left → £115.00 left')
  expect(placing(holdingTreats(), 'treats')).toBe('Treats: £50.00 left → £45.00 left')
})
