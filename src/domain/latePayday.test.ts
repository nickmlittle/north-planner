import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, it } from 'vitest'
import { decodeBudgetDocument, type BudgetDocument } from './budgetDocument'
import { homeFocus } from './homeFocus'
import { householdState } from './householdState'
import { monthPaydayPlans } from './monthStages'
import { confirmPay } from './payConfirmation'
import { canSend } from './transfersRun'
import { paydaySteps, setStepTick } from './transferTicks'

/** January's pay lands on 23 and 24 December. No move is made. */
const MONTH = '2027-01', AT = new Date('2026-12-24T10:00:00Z')
const seed = (payDates: BudgetDocument['payDates'] = { [MONTH]: { ada: '2026-12-23', ben: '2026-12-24' } }): BudgetDocument => {
  const document = decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
  // Enough pay for the plan: one that's over it leads Home instead.
  for (const source of document.budget.incomeSources) source.baseAmountPence += 100000
  return ['ada', 'ben'].reduce<BudgetDocument>((next, id) => confirmPay(next, MONTH, id, AT, id), { ...document, payDates })
}
const ownMade = (document: BudgetDocument) => paydaySteps(monthPaydayPlans(document, MONTH).plans).filter(step => step.personId !== 'household')
  .reduce((next, step) => setStepTick(next, MONTH, step.key, step.amountPence, AT, step.personId), document)
const tasks = (document: BudgetDocument, today: string, person = 'both') => householdState(document, today, person).tasks.map(task => task.key).filter(key => key.startsWith(`send:${MONTH}`) || key.startsWith(`joint:${MONTH}`)).sort()
const lead = (document: BudgetDocument, today: string) => homeFocus(householdState(document, today, 'ada'), document, today, 'ada').lead

it.each(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-05'])('keeps a payday on Home and in Do my transfers on %s, though the month has turned', today => {
  expect(tasks(seed(), today)).toEqual([`joint:${MONTH}`, `send:${MONTH}:ada`, `send:${MONTH}:ben`])
  expect(lead(seed(), today)).toMatchObject({ kind: 'moves', month: MONTH, left: { count: 5 } })
  expect(canSend(seed(), MONTH, 'ada', today)).toBe(true)
  // Your own made, and the joint ones not.
  expect(lead(ownMade(seed()), today)).toMatchObject({ kind: 'joint', task: { key: `joint:${MONTH}` } })
})

it('goes whole, 14 days after the last pay landed', () => {
  // The 6th is 14 days after Ada's pay and 13 after Ben's: while his part and the joint moves are open, so is hers.
  expect(tasks(seed(), '2027-01-06')).toEqual([`joint:${MONTH}`, `send:${MONTH}:ada`, `send:${MONTH}:ben`])
  expect(canSend(seed(), MONTH, 'ada', '2027-01-06')).toBe(true)
  expect(tasks(seed(), '2027-01-07')).toEqual([])
  expect(canSend(seed(), MONTH, 'ada', '2027-01-07')).toBe(false)
  expect(tasks(ownMade(seed()), '2027-01-06')).toEqual([`joint:${MONTH}`])
  expect(tasks(ownMade(seed()), '2027-01-07')).toEqual([])
})

it('goes on Ada’s 14th day when only hers are left', () => {
  const document = paydaySteps(monthPaydayPlans(seed(), MONTH).plans).filter(step => step.personId !== 'ada')
    .reduce((next, step) => setStepTick(next, MONTH, step.key, step.amountPence, AT, 'ben'), seed())
  expect(tasks(document, '2027-01-05')).toEqual([`send:${MONTH}:ada`])
  expect(tasks(document, '2027-01-06')).toEqual([])
})

it('goes sooner when the next pay lands first', () => {
  const document = seed({ [MONTH]: { ada: '2026-12-23', ben: '2026-12-24' }, '2027-02': { ada: '2027-01-04', ben: '2027-01-04' } })
  expect(tasks(document, '2027-01-03')).toEqual([`joint:${MONTH}`, `send:${MONTH}:ada`, `send:${MONTH}:ben`])
  expect(tasks(document, '2027-01-04')).toEqual([])
})
