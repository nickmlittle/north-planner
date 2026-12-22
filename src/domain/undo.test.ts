import { expect, it } from 'vitest'
import { newBudgetDocument, type BudgetDocument } from './budgetDocument'
import { noting, sameValue, undoing, type Press } from './undo'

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
