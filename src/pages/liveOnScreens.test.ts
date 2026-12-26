import { describe, expect, it } from 'vitest'
import { draftChanges } from '../components/draftChanges'
import { destinationGroups, sortDestinationGroups } from './cardLabels'
import { LIVE_ON_RULE, liveOnExample } from '../test/liveOnExample'
import { decodeBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { monthSpending } from '../domain/cardSpending'
import { homeFocus } from '../domain/homeFocus'
import { homeSections } from '../domain/homeSections'
import { householdState } from '../domain/householdState'
import { extraSteps, goalLeft, liveOn, payInNeeds, saveLiveOn } from '../domain/liveOn'
import { confirmPay, snoozePay } from '../domain/payConfirmation'
import { potBalance } from '../domain/potBalances'
import { planFit, potLines, sectionTarget } from '../domain/sectionsModel'
import { topUpSources } from '../domain/topUp'
import { setStepTick, paydaySteps } from '../domain/transferTicks'
import { monthPaydayPlans } from '../domain/monthStages'

const jan = '2027-01', feb = '2027-02', today = '2026-12-23', at = new Date('2026-12-23T09:41:00Z')
const paid = (document: BudgetDocument, pence?: number, month = jan) => confirmPay(document, month, 'ada', at, 'ada', pence)
const makeExtras = (document: BudgetDocument, month = jan, count = 9) => extraSteps(document, month, 'ada', today).filter(step => step.amountPence).slice(0, count)
  .reduce((next, step) => setStepTick(next, month, step.key, step.recordPence, at, 'ada'), document)
/** Everyone's usual moves, or one person's. */
const makeUsual = (document: BudgetDocument, who = ['ada', 'ben', 'household']) => paydaySteps(monthPaydayPlans(document, jan).plans).filter(step => who.includes(step.personId))
  .reduce((next, step) => setStepTick(next, jan, step.key, step.amountPence, at, 'ada'), document)
const focusOf = (document: BudgetDocument, person = 'ada', day = today) => { const state = householdState(document, day, person); return { state, focus: homeFocus(state, document, day, person) } }
const extraTask = (document: BudgetDocument, person = 'ada', day = today) => householdState(document, day, person).tasks.find(task => task.kind === 'extra-moves')

describe('what the pay step still needs', () => {
  it('is the amount once the pay is due, then the moves, then nothing', () => {
    const document = liveOnExample()
    expect(payInNeeds(document, jan, 'ada', '2026-12-22')).toBeUndefined()
    expect(payInNeeds(document, jan, 'ada', today)).toBe('amount')
    expect(payInNeeds(snoozePay(document, jan, 'ada', today), jan, 'ada', today)).toBe('amount')
    expect(payInNeeds(paid(document), jan, 'ada', today)).toBe('amount')
    expect(payInNeeds(paid(document, 560000), jan, 'ada', today)).toBe('moves')
    expect(payInNeeds(makeExtras(paid(document, 560000)), jan, 'ada', today)).toBeUndefined()
  })
  it('is nothing for exactly the set amount, or for someone who doesn’t live on one', () => {
    expect(payInNeeds(paid(liveOnExample(), 310000), jan, 'ada', today)).toBeUndefined()
    expect(payInNeeds(liveOnExample(), jan, 'ben', '2026-12-24')).toBeUndefined()
    expect(payInNeeds(liveOnExample(null), jan, 'ada', today)).toBeUndefined()
  })
})

describe('Home', () => {
  it('keeps skipped moves to do, after the usual ones are made and after the month is funded, until they’re made', () => {
    const skipped = paid(liveOnExample(), 560000)
    expect(extraTask(skipped)).toMatchObject({ title: 'Move the rest of your pay', meta: '3 moves to make', due: today })
    expect(extraTask(makeUsual(skipped, ['ada']))).toBeDefined()
    const funded = makeUsual(skipped)
    expect(focusOf(funded).focus.lead).toMatchObject({ kind: 'task', task: { kind: 'extra-moves' } })
    expect(extraTask(makeExtras(funded, jan, 1))!.meta).toBe('2 moves left')
    expect(extraTask(funded, 'ada', '2027-02-20')).toMatchObject({ meta: 'From January · 3 moves to make' })
    const all = makeExtras(funded)
    expect(extraTask(all)).toBeUndefined()
    expect(focusOf(all).focus.lead.kind).toBe('funded')
  })
  it('leads with them once your own usual moves are made, not with “done”', () => {
    const { lead } = focusOf(makeUsual(paid(liveOnExample(), 560000), ['ada'])).focus
    expect(lead).toMatchObject({ kind: 'task', task: { kind: 'extra-moves' } })
  })
  it('asks for the amount when the pay was confirmed without one, only while that payday is', () => {
    expect(extraTask(paid(liveOnExample()))).toMatchObject({ title: 'How much came in?', meta: 'You live on £3,100.00' })
    expect(extraTask(liveOnExample())).toBeUndefined()
    expect(extraTask(paid(liveOnExample()), 'ada', '2027-01-20')).toBeUndefined()
    // With moves the plan had in December too, it's asked for as long as any is still to make.
    const standing = liveOnExample()
    for (const item of standing.budget.items) item.spans[0]!.from = '2026-12'
    expect(extraTask(paid(standing), 'ada', '2027-01-20')).toBeDefined()
    expect(extraTask(makeUsual(paid(standing)), 'ada', '2027-01-20')).toBeUndefined()
    expect(extraTask(paid(liveOnExample()), 'ada', '2027-02-10')).toBeUndefined()
  })
  it('says a low payday makes your pay up', () => {
    expect(extraTask(paid(liveOnExample(), 275000))).toMatchObject({ title: 'Make up your pay', meta: '2 moves to make' })
  })
  it('opens your own pay, and shows nobody else’s', () => {
    expect(sectionTarget(extraTask(paid(liveOnExample(), 560000))!, jan)).toEqual({ flow: 'transfers', month: jan, person: 'ada' })
    expect(extraTask(paid(liveOnExample(), 560000), 'ben')).toBeUndefined()
  })
})

describe('the extra never counts as money to use', () => {
  const before = paid(liveOnExample(), 310000), after = makeExtras(paid(liveOnExample(), 560000))
  it('leaves Plan, Spending and Home’s pots as they’d be with only the set amount', () => {
    expect(planFit(after, jan)).toEqual(planFit(before, jan))
    expect(monthSpending(after, jan, today)).toEqual(monthSpending(before, jan, today))
    const pots = (document: BudgetDocument) => { const { state, focus } = focusOf(document); return homeSections(state, document, focus, today, 'ada').map(section => section.pots) }
    expect(pots(after)).toEqual(pots(before))
    expect(potLines(after, jan, today).map(line => line.potId)).toEqual(['rent', 'fun'])
  })
  it('isn’t offered to top up another pot or to sort spending to, until the plan uses the pot', () => {
    const offered = (document: BudgetDocument) => topUpSources(document, { kind: 'pot', potId: 'fun' }, today).flatMap(row => row.source.kind === 'pot' ? [row.source.potId] : [])
    expect(offered(after)).toEqual(['rent'])
    const sorts = JSON.stringify(sortDestinationGroups(after))
    expect(sorts).not.toContain('contractor')
    expect(sorts).toContain('fun')
    expect(JSON.stringify(destinationGroups(after))).toContain('contractor')
    expect(offered(liveOnExample(null))).toContain('contractor')
  })
})

describe('the goal across paydays', () => {
  it('counts a later payday’s move, so an earlier one made late can’t save too much', () => {
    let document = liveOnExample({ ...LIVE_ON_RULE, goal: { ...LIVE_ON_RULE.goal!, leftPence: 80000 } })
    document = makeExtras(paid(paid(document, 560000), 560000, feb), feb)
    expect(extraSteps(document, jan, 'ada', today).filter(step => step.potId === 'course')).toEqual([])
    expect(goalLeft(document, 'ada', jan)).toBe(0)
  })
})

describe('saving it from the income form', () => {
  const rest = (heldPence?: number) => ({ pot: { id: 'contractor', name: 'Contractor savings', accountId: 'monzo' }, ...heldPence !== undefined ? { heldPence } : {} })
  const goal = (leftPence: number, eachPence = 80000, id = 'course') => ({ pot: { id, name: 'Course fees', accountId: 'monzo' }, leftPence, eachPence })
  it('adds new pots, the rule and what the pot holds', () => {
    const base = liveOnExample(null)
    const document = saveLiveOn(base, jan, 'ada', { rest: { pot: { id: 'new', name: 'Rainy days', accountId: 'monzo', kind: 'savings' }, heldPence: 5000 }, goal: goal(100000) }, at)
    expect(liveOn(document.budget, 'ada', jan)).toEqual({ liveOnPence: 310000, restPotId: 'new', goal: { potId: 'course', leftPence: 100000, eachPence: 80000, from: jan } })
    expect(potBalance(document, 'new', today).balancePence).toBe(5000)
    expect(decodeBudgetDocument(JSON.parse(JSON.stringify(document)))!.budget).toEqual(document.budget)
  })
  it('changes nothing when saved as it was, even part way through the goal', () => {
    const document = makeExtras(paid(liveOnExample(), 560000))
    expect(goalLeft(document, 'ada', jan)).toBe(160000)
    expect(saveLiveOn(document, feb, 'ada', { rest: rest(), goal: goal(160000) }, at)).toBe(document)
    const changed = saveLiveOn(document, feb, 'ada', { rest: rest(), goal: goal(120000) }, at)
    expect(goalLeft(changed, 'ada', feb)).toBe(120000)
    expect(liveOn(changed.budget, 'ada', jan)).toEqual(liveOn(document.budget, 'ada', jan))
  })
  it('stops', () => {
    expect(liveOn(saveLiveOn(liveOnExample(), jan, 'ada', null, at).budget, 'ada', jan)).toBeUndefined()
    const none = liveOnExample(null)
    expect(saveLiveOn(none, jan, 'ada', null, at)).toBe(none)
  })
})

it('names the extra moves’ pots in what a draft changed', () => {
  const base = paid(liveOnExample(), 560000), text = JSON.stringify(draftChanges(base, makeExtras(base)))
  expect(text).toContain('Ada · Contractor savings')
  expect(text).not.toMatch(/extra:|contractor"/)
  const set = JSON.stringify(draftChanges(liveOnExample(null), liveOnExample()))
  expect(set).toContain('Goal Course fees, Left to save £2,400.00, Each payday £800.00, From January 2027')
})
