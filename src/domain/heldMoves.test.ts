import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, it } from 'vitest'
import { decodeBudgetDocument, type BudgetDocument } from './budgetDocument'
import { heldMonth, holdMoves } from './heldMoves'
import { resolveBudget, updateBudgetAtMonth } from './monthlyBudget'
import { paydayMonth } from './sectionsModel'
import { tickSteps } from './transfersRun'
import { setStepTick } from './transferTicks'

const MONTH = '2027-01', BILLS = 'household:move:bills', MINE = 'ada:fund:joint'
const AT = new Date('2026-12-23T10:00:00Z')
const seed = () => decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
const month = (document: BudgetDocument) => paydayMonth(document, MONTH, '2026-12-23')
const plan = (document: BudgetDocument, pence: number) => {
  const { id } = resolveBudget(document.budget, MONTH).items.find(item => item.destination.kind === 'pot' && item.destination.potId === 'bills' && item.funding === 'proportional')!
  return { ...document, budget: updateBudgetAtMonth(document.budget, MONTH, items => items.map(item => item.id === id ? { ...item, entryAmountPence: item.entryAmountPence + pence, amountPence: item.amountPence + pence } : item)) }
}
const amounts = (state: ReturnType<typeof month>) => [state.people.flatMap(row => row.steps).find(step => step.id === MINE)!.amount, state.joint.steps.find(step => step.id === BILLS)!.amount]

it('holds only what was shown, and is the same map until something changes', () => {
  const start = seed(), held = holdMoves(new Map(), month(start), [BILLS])
  expect([...held.keys()]).toEqual([BILLS])
  expect(holdMoves(held, month(start), [BILLS])).toBe(held)
  const raised = month(plan(start, 20000))
  expect(holdMoves(held, raised, [BILLS])).toBe(held)
  expect(amounts(heldMonth(raised, held))).toEqual([233853, 96558])
  // Nothing held: the month itself.
  expect(heldMonth(raised, new Map())).toBe(raised)
})

it('says how a held move differs from last month as it did when it was shown', () => {
  const start = seed(), held = holdMoves(new Map(), month(start), [BILLS]), raised = month(plan(start, 20000))
  expect(raised.changed.map(row => row.stepId)).toContain(BILLS)
  expect(heldMonth(raised, held).changed.map(row => row.stepId)).not.toContain(BILLS)
})

it('lets go when the tick changes, even one with the same time', () => {
  const start = setStepTick(seed(), MONTH, BILLS, 90000, AT, 'ada'), held = holdMoves(new Map(), month(start), [BILLS])
  const sent = month(setStepTick(plan(start, 20000), MONTH, BILLS, 96558, AT, 'ada'))
  expect(heldMonth(sent, held)).toBe(sent)
  expect(holdMoves(held, sent, []).size).toBe(0)
  expect(holdMoves(held, sent, [BILLS]).get(BILLS)!.step).toMatchObject({ amount: 116558, changedFrom: 96558 })
})

it('never holds a move that is made, or one with nothing left to send', () => {
  const made = setStepTick(seed(), MONTH, BILLS, 96558, AT), covered = setStepTick(seed(), MONTH, BILLS, 97558, AT)
  for (const document of [made, covered]) expect(holdMoves(new Map(), month(document), [BILLS]).size).toBe(0)
})

it('keeps a held move open when the plan comes back to what had gone', () => {
  const start = setStepTick(seed(), MONTH, BILLS, 91558, AT, 'ada'), held = holdMoves(new Map(), month(start), [BILLS])
  const lowered = month(plan(start, -5000))
  expect(lowered.joint.done).toBe(1)
  const shown = heldMonth(lowered, held).joint
  expect(shown.done).toBe(0)
  expect(shown.steps.find(step => step.id === BILLS)).toMatchObject({ amount: 96558, changedFrom: 91558 })
})

it('records nothing for a move that isn’t in the plan', () => {
  const start = seed(), gone = tickSteps(start, MONTH, [{ id: 'household:move:gone', amount: 100 }], AT)
  expect(gone).toEqual({ document: start, ticked: [] })
})
