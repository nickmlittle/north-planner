import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, it } from 'vitest'
import { decodeBudgetDocument, newBudgetDocument } from './budgetDocument'
import { homeFocus } from './homeFocus'
import { householdState } from './householdState'
import { monthPaydayPlans } from './monthStages'
import { paydaySteps } from './transferTicks'

const seed = () => decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
const naming = { nameDestination: () => 'Pot', nameAccount: () => 'Joint' }
const focusOn = (document: ReturnType<typeof seed>, today: string, person = 'both') => homeFocus(householdState(document, today, person), document, today, person, naming)

it('puts a plan that costs more than the pay ahead of missing spending, and still says what is missing', () => {
  const focus = focusOn(seed(), '2026-11-17')
  expect(focus.headline).toBe('November is £1,141.87 more than your pay.')
  expect(focus.support).toMatch(/^No Amex spending since 8 November/)
})

it('claims nothing is on track with no pots, and names nobody on a shared device', () => {
  const empty = focusOn(newBudgetDocument(), '2026-11-11')
  expect(empty.headline).toBe('Nothing planned for November.')
  expect(focusOn(seed(), '2026-11-10').headline).not.toMatch(/Ada|Ben/)
})

it('leads a shared device with payday once a pay has landed, ahead of the upload', () => {
  const document = seed()
  document.ticks = { ...document.ticks, '2026-11': Object.fromEntries(paydaySteps(monthPaydayPlans(document, '2026-11').plans).map(step => [step.key, { amountPence: step.amountPence, at: '2026-11-01T09:00:00Z' }])) }
  const focus = focusOn(document, '2026-11-27')
  expect(focus.headline).toBe('Payday.')
  expect(focus.lead).toMatchObject({ kind: 'task', task: { kind: 'send' } })
})

it('starts a first run with one card into the plan', () => {
  const focus = focusOn(newBudgetDocument(), '2026-11-11')
  expect(focus).toMatchObject({ lead: { kind: 'first', month: 'November' }, support: 'Add your income and costs to see your pots here.' })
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
