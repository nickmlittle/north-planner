import { expect, it } from 'vitest'
import { newBudgetDocument, type BudgetDocument } from './budgetDocument'
import { foldMainBalance } from './mainBalance'
import { noting, sameValue, undoing, type Press } from './undo'
import { itemsIn, plannedMonths, savedPlan } from '../test/months'

it('compares values however their keys are ordered, but not lists', () => {
  expect(sameValue({ a: 1, b: { c: [1, { d: 2, e: 3 }] } }, { b: { c: [1, { e: 3, d: 2 }] }, a: 1 })).toBe(true)
  expect(sameValue({ a: 1, b: undefined }, { a: 1 })).toBe(true)
  expect(sameValue([1, 2], [2, 1])).toBe(false)
  expect(sameValue({ a: 1 }, { a: 1, b: 2 })).toBe(false)
  expect(sameValue(undefined, { a: 1 })).toBe(false)
})

it('undoes one record, on whatever the budget is by then, only while it’s as the press left it', () => {
  const name = (value: string) => (document: BudgetDocument): BudgetDocument => ({ ...document, household: { ...document.household, name: value } })
  const read = (document: BudgetDocument) => document.household.name
  const start = name('Before')(newBudgetDocument()), press: Press = {}
  const undo = undoing(press, read, (current, before) => name(read(before))(current))
  // Nothing was done, so there's nothing to undo.
  expect(undo(start)).toBe(start)
  const after = noting(press, name('Pressed'))(start)
  const since: BudgetDocument = { ...after, workflow: { ...after.workflow, setupComplete: true } }
  expect(undo(since)).toEqual({ ...since, household: { ...since.household, name: 'Before' } })
  const theirs = name('Theirs')(since)
  expect(undo(theirs)).toBe(theirs)
})

it('undoes a record that saving wrote another way: one that names an account goes to its main pot', () => {
  const start = newBudgetDocument()
  start.budget.accounts = [{ id: 'joint', name: 'Joint', ownerPersonIds: [] }]
  start.budget.pots = [{ id: 'spending', name: 'Spending', accountId: 'joint', main: true }]
  const rent = { id: 'rent', name: 'Rent', categoryId: 'home', funding: 'equal', frequency: 'monthly', entryAmountPence: 100, amountPence: 100, destination: { kind: 'account', accountId: 'joint' } } as const
  const read = (document: BudgetDocument) => savedPlan(document.budget)
  const press: Press = {}, change = (document: BudgetDocument): BudgetDocument => ({ ...document, budget: { ...document.budget, ...plannedMonths({ '2026-12': [rent] }) } })
  noting(press, change)(start)
  const saved = foldMainBalance(change(start))
  expect(itemsIn(saved.budget, '2026-12')[0]!.destination).toEqual({ kind: 'pot', potId: 'spending' })
  expect(undoing(press, read, (current, before) => ({ ...current, budget: { ...current.budget, ...read(before) } }))(saved)).toEqual(start)
})
