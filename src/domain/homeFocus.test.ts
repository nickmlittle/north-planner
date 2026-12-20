import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, it } from 'vitest'
import { decodeBudgetDocument, newBudgetDocument } from './budgetDocument'
import { focusBehindDone, homeFocus } from './homeFocus'
import { householdState } from './householdState'
import { monthPaydayPlans } from './monthStages'
import { paydaySteps } from './transferTicks'

const seed = () => decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
const naming = { nameDestination: () => 'Pot', nameAccount: () => 'Joint' }
const focusOn = (document: ReturnType<typeof seed>, today: string, person = 'both') => homeFocus(householdState(document, today, person), document, today, person, naming)

it('puts a plan that costs more than the pay ahead of missing spending', () => {
  expect(focusOn(seed(), '2026-11-17').lead.kind).toBe('fit')
})

it('leads a shared device with payday once a pay has landed, ahead of the upload', () => {
  const document = seed()
  document.ticks = { ...document.ticks, '2026-11': Object.fromEntries(paydaySteps(monthPaydayPlans(document, '2026-11').plans).map(step => [step.key, { amountPence: step.amountPence, at: '2026-11-01T09:00:00Z' }])) }
  const focus = focusOn(document, '2026-11-27')
  expect(focus.lead).toMatchObject({ kind: 'task', task: { kind: 'send' } })
})

it('starts a first run with one card into the plan', () => {
  const focus = focusOn(newBudgetDocument(), '2026-11-11')
  expect(focus.lead).toEqual({ kind: 'first', month: 'November' })
  expect(focus.plan).toBeUndefined()
})

it('gives a pot running ahead something to press when there is nothing else to do', () => {
  const state = householdState(seed(), '2026-11-10', 'both')
  state.tasks.length = 0
  Object.assign(state.plan, { fits: true })
  const focus = homeFocus(state, seed(), '2026-11-10', 'both', naming)
  expect(focus.lead).toMatchObject({ kind: 'pot', name: 'Groceries' })
})

it('gives your moves only to you', () => {
  expect(focusOn(seed(), '2026-11-27').lead.kind).not.toBe('moves')
})

it('gives back what the card would have led with while it says a pot is covered', () => {
  const task = { key: 'upload:x' } as Parameters<typeof focusBehindDone>[0]['rest'][number]
  expect(focusBehindDone({ lead: { kind: 'task', task }, rest: [] }).rest).toEqual([task])
  expect(focusBehindDone({ lead: { kind: 'fit', month: 'December', over: 1 }, rest: [] }).plan).toBe('Make December fit')
  expect(focusBehindDone({ lead: { kind: 'quiet' }, rest: [] })).toEqual({ lead: { kind: 'quiet' }, rest: [] })
})
