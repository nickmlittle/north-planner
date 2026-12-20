import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, it } from 'vitest'
import { decodeBudgetDocument, newBudgetDocument } from './budgetDocument'
import { homeFocus } from './homeFocus'
import { householdState } from './householdState'

const seed = () => decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
const naming = { nameDestination: () => 'Pot', nameAccount: () => 'Joint' }
const focusOn = (document: ReturnType<typeof seed>, today: string, person = 'both') => homeFocus(householdState(document, today, person), document, today, person, naming)

it('puts a plan that costs more than the pay ahead of missing spending, and still says what is missing', () => {
  const focus = focusOn(seed(), '2026-11-27')
  expect(focus.headline).toBe('December is £1,141.87 more than your pay.')
  expect(focus.support).toMatch(/^19 days of Amex spending aren’t in yet/)
})

it('claims nothing is on track with no pots, and names nobody on a shared device', () => {
  const empty = focusOn(newBudgetDocument(), '2026-11-11')
  expect(empty.headline).toBe('Nothing planned for November.')
  expect(focusOn(seed(), '2026-11-10').headline).not.toMatch(/Ada|Ben/)
})

it('gives your moves only to you', () => {
  expect(focusOn(seed(), '2026-11-27').lead.kind).not.toBe('moves')
})
