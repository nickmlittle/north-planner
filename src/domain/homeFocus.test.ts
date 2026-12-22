import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, it } from 'vitest'
import { decodeBudgetDocument, newBudgetDocument } from './budgetDocument'
import { focusBehindDone, homeFocus } from './homeFocus'
import { householdState } from './householdState'
import { confirmPay } from './payConfirmation'
import { monthPaydayPlans } from './monthStages'
import { paydaySteps, setStepTick } from './transferTicks'
import { itemsIn, setMonth } from '../test/months'

const seed = () => decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
const focusOn = (document: ReturnType<typeof seed>, today: string, person = 'both') => homeFocus(householdState(document, today, person), document, today, person)

it('puts a plan that costs more than the pay ahead of missing spending', () => {
  expect(focusOn(seed(), '2026-11-17').lead.kind).toBe('fit')
})

it('leads a shared device with payday once a pay has landed, ahead of the upload', () => {
  const document = seed()
  document.ticks = { ...document.ticks, '2026-11': Object.fromEntries(paydaySteps(monthPaydayPlans(document, '2026-11').plans).map(step => [step.key, { amountPence: step.amountPence, at: '2026-11-01T09:00:00Z' }])) }
  const confirmed = document.household.adults.reduce((next, adult) => confirmPay(next, '2026-12', adult.id, new Date('2026-11-27T09:00:00Z'), adult.id), document)
  const focus = focusOn(confirmed, '2026-11-27')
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
  const focus = homeFocus(state, seed(), '2026-11-10', 'both')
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

it('leads with the pay question until your pay is confirmed, then with your moves', () => {
  const document = { ...seed(), payDates: { '2026-12': { ada: '2026-11-27', ben: '2026-11-28' } } }
  const ada = document.household.adults[0]!
  expect(focusOn(document, '2026-11-27', ada.id).lead).toMatchObject({ kind: 'pay', month: '2026-12', personId: ada.id, name: ada.name, date: '2026-11-27' })
  const confirmed = confirmPay(document, '2026-12', ada.id, new Date('2026-11-27T09:00:00Z'), ada.id)
  expect(focusOn(confirmed, '2026-11-27', ada.id).lead).toMatchObject({ kind: 'moves', month: '2026-12' })
})

it('does not count a joint row that is waiting for someone’s pay', () => {
  const document = { ...seed(), payDates: { '2026-12': { ada: '2026-11-27', ben: '2026-11-28' } } }
  const ada = document.household.adults[0]!
  const confirmed = confirmPay(document, '2026-12', ada.id, new Date('2026-11-27T09:00:00Z'), ada.id)
  const state = householdState(confirmed, '2026-11-27', ada.id)
  expect(state.tasks.find(task => task.kind === 'joint-moves')?.waitingFor).toBeTruthy()
  const focus = homeFocus(state, confirmed, '2026-11-27', ada.id)
  expect(focus.rest.some(task => task.waitingFor)).toBe(false)
  expect(focus.lead).not.toMatchObject({ kind: 'task', task: { kind: 'joint-moves' } })
})

const JANUARY = '2027-01'
const DAY = '2026-12-23'
const AT = new Date(`${DAY}T10:00:00Z`)
const january = (...confirmed: string[]) => confirmed.reduce((next, id) => confirmPay(next, JANUARY, id, new Date(`${DAY}T09:00:00Z`), id), { ...seed(), payDates: { [JANUARY]: { ada: DAY, ben: '2026-12-24' } } } as ReturnType<typeof seed>)
const januarySteps = paydaySteps(monthPaydayPlans(january(), JANUARY).plans)
/** Ticks these at the plan's amount, or `more` than it. */
const sent = (document: ReturnType<typeof seed>, which: (key: string) => boolean, more = 0) => januarySteps.filter(step => which(step.key)).reduce((next, step) => setStepTick(next, JANUARY, step.key, step.amountPence + more, AT), document)
const ofAda = (key: string) => key.startsWith('ada:')
const ofJoint = (key: string) => key.startsWith('household:')
const WAITS = 'joint pot moves wait for Ben’s pay'

it('says how many moves are left and what they come to, and whose pay the joint ones wait for', () => {
  const lead = (document: ReturnType<typeof seed>) => focusOn(document, DAY, 'ada').lead
  expect(lead(january('ada'))).toEqual({ kind: 'moves', month: JANUARY, left: { count: 5, pence: 556508, started: false }, joint: WAITS })
  const partWay = (document: ReturnType<typeof seed>) => sent(document, key => ofAda(key) && key !== 'ada:move:ada-spend')
  expect(lead(partWay(january('ada')))).toEqual({ kind: 'moves', month: JANUARY, left: { count: 1, pence: 113542, started: true }, joint: WAITS })
  expect(lead(partWay(january('ada', 'ben')))).toEqual({ kind: 'moves', month: JANUARY, left: { count: 1, pence: 113542, started: true } })
})

it('counts only what is left to send: the difference on a move that went up, and nothing on one that is covered', () => {
  const lead = (document: ReturnType<typeof seed>) => focusOn(document, DAY, 'ada').lead
  const joint = (key: string) => key === 'ada:fund:joint'
  expect(lead(sent(january('ada'), joint, -1000))).toMatchObject({ left: { count: 5, pence: 556508 - 221545 + 1000, started: true } })
  expect(lead(sent(january('ada'), joint, 1000))).toMatchObject({ left: { count: 4, pence: 556508 - 221545, started: true } })
  // Only that one left: it still leads there, but there's nothing to send.
  const covered = sent(sent(january('ada', 'ben'), ofAda), joint, 1000)
  expect(lead(covered)).toEqual({ kind: 'moves', month: JANUARY, left: { count: 0, pence: 0, check: 1, started: true } })
})

it('counts the joint pot moves as their page does', () => {
  const fact = (document: ReturnType<typeof seed>) => {
    const state = householdState(document, DAY, 'ada')
    Object.assign(state.plan, { fits: true })
    const { lead } = homeFocus(state, document, DAY, 'ada')
    return lead.kind === 'joint' ? lead.fact : lead.kind
  }
  const ready = sent(january('ada', 'ben'), ofAda)
  const bills = (key: string) => key === 'household:move:bills'
  expect(fact(ready)).toMatch(/^4 moves, £4,366\.64( ·|$)/)
  expect(fact(sent(ready, bills, -1000))).toMatch(/^4 moves left, £3,411\.06( ·|$)/)
  expect(fact(sent(ready, bills, 1000))).toMatch(/^3 moves left, £3,401\.06( ·|$)/)
  expect(fact(sent(sent(ready, ofJoint), bills, 1000))).toMatch(/^1 move has changed since it was sent( ·|$)/)
})

it('waits for the other person’s moves once yours and the joint ones are made, whether or not their pay is in', () => {
  for (const document of [january('ada', 'ben'), january('ada')]) {
    expect(focusOn(sent(document, key => ofAda(key) || ofJoint(key)), DAY, 'ada').lead).toMatchObject({ kind: 'moves', left: { count: 0 }, settled: 'Waiting for Ben’s moves.' })
  }
})

it('never offers the pages to someone with no pay date, who can’t confirm it', () => {
  const document = { ...sent(january(), key => key === 'ada:fund:joint'), payDates: {} }
  for (const source of document.budget.incomeSources) if (source.personId === 'ada') delete source.payday
  expect(focusOn(document, DAY, 'ada').lead.kind).not.toBe('moves')
  // Made on Payday, they are still done.
  expect(focusOn(sent(document, ofAda), DAY, 'ada').lead).toMatchObject({ kind: 'moves', left: { count: 0 }, settled: expect.any(String) })
})

it('leads someone with no pay date to the joint moves only once their own are made, and keeps the row until then', () => {
  const document = { ...january('ben'), payDates: { [JANUARY]: { ben: '2026-12-24' } } }
  for (const source of document.budget.incomeSources) if (source.personId === 'ada') delete source.payday
  const focus = (next: ReturnType<typeof seed>) => {
    const state = householdState(next, '2026-12-24', 'ada')
    Object.assign(state.plan, { fits: true })
    return homeFocus(state, next, '2026-12-24', 'ada')
  }
  const benSent = sent(document, key => key.startsWith('ben:'))
  for (const open of [benSent, sent(benSent, key => key === 'ada:fund:saving')]) {
    const { lead, rest } = focus(open)
    expect(lead).not.toMatchObject({ task: { kind: 'joint-moves' } })
    expect(rest.some(task => task.kind === 'joint-moves')).toBe(true)
  }
  expect(focus(sent(benSent, ofAda)).lead).toMatchObject({ kind: 'joint' })
})

it('leads with the joint moves once everyone has confirmed, even before the later pay is expected', () => {
  let document = { ...seed(), payDates: { '2027-01': { ada: '2026-12-23', ben: '2026-12-24' } } } as ReturnType<typeof seed>
  for (const id of ['ada', 'ben']) document = confirmPay(document, '2027-01', id, new Date('2026-12-23T09:00:00Z'), id)
  // Ada's own moves are made.
  document.ticks = { '2027-01': Object.fromEntries(paydaySteps(monthPaydayPlans(document, '2027-01').plans).filter(step => step.personId === 'ada').map(step => [step.key, { amountPence: step.amountPence, at: '2026-12-23T12:00:00Z' }])) }
  const state = householdState(document, '2026-12-23', 'ada')
  Object.assign(state.plan, { fits: true })
  const focus = homeFocus(state, document, '2026-12-23', 'ada')
  expect(focus.lead).toMatchObject({ kind: 'joint', task: { kind: 'joint-moves', due: '2026-12-24' } })
  expect(focus.rest.some(task => task.kind === 'joint-moves')).toBe(false)
  expect(focus.lead).toMatchObject({ fact: expect.stringMatching(/^4 moves, £4,366\.64( ·|$)/) })
  // A whole-pound total drops its pence, as the funded card does.
  state.tasks.find(task => task.kind === 'joint-moves')!.moves!.pence = 436600
  expect(homeFocus(state, document, '2026-12-23', 'ada').lead).toMatchObject({ fact: expect.stringMatching(/^4 moves, £4,366( ·|$)/) })
})

it('the done card names the date Ben’s pay lands while it is ahead, and drops it once it has passed', () => {
  // Ada ticks her last move on `today`: the done card shows that day.
  const settled = (today: string) => {
    let document = { ...seed(), payDates: { '2027-01': { ada: '2026-12-23', ben: '2026-12-24' } } } as ReturnType<typeof seed>
    document = confirmPay(document, '2027-01', 'ada', new Date(`${today}T09:00:00Z`), 'ada')
    document.ticks = { '2027-01': Object.fromEntries(paydaySteps(monthPaydayPlans(document, '2027-01').plans).filter(step => step.personId === 'ada').map(step => [step.key, { amountPence: step.amountPence, at: `${today}T12:00:00Z` }])) }
    const state = householdState(document, today, 'ada')
    Object.assign(state.plan, { fits: true })
    return homeFocus(state, document, today, 'ada').lead
  }
  expect(settled('2026-12-23')).toMatchObject({ kind: 'moves', settled: 'Joint pot moves wait for Ben’s pay on Thursday 24 December' })
  expect(settled('2026-12-24')).toMatchObject({ kind: 'moves', settled: 'Joint pot moves wait for Ben’s pay on Thursday 24 December' })
  expect(settled('2026-12-25')).toMatchObject({ kind: 'moves', settled: 'Joint pot moves wait for Ben’s pay' })
})

/** December funded on 30 November: everyone has confirmed and every move is ticked. `cy` adds a third adult. */
function funded(options: { cy?: boolean; wholePounds?: boolean } = {}) {
  let document = seed()
  if (options.cy) document = { ...document, household: { ...document.household, adults: [...document.household.adults, { id: 'cy', name: 'Cy' }] } }
  if (options.wholePounds) {
    // Ada's sends into the joint accounts come to £2,921.00 exactly.
    const items = itemsIn(document.budget, '2026-12')
    const item = items.find(row => row.funding === 'proportional' || row.funding === 'equal')!
    item.amountPence += 160
    item.entryAmountPence += 160
    setMonth(document.budget, '2026-12', items)
  }
  const tick = (month: string) => paydaySteps(monthPaydayPlans(document, month).plans).map(step => [step.key, { amountPence: step.amountPence, at: '2026-11-30T19:00:00Z' }])
  document = { ...document, ticks: { ...document.ticks, '2026-11': Object.fromEntries(tick('2026-11')), '2026-12': Object.fromEntries(tick('2026-12')) } }
  return document.household.adults.reduce((next, adult) => confirmPay(next, '2026-12', adult.id, new Date('2026-11-27T09:00:00Z'), adult.id), document)
}
const fundedFact = (document: ReturnType<typeof seed>, person: string) => { const lead = focusOn(document, '2026-11-30', person).lead; return lead.kind === 'funded' ? lead.fact : lead.kind }
const NEXT = 'next payday Thursday 24 December'

it('says whose shares are in the joint account once the month is funded', () => {
  expect(fundedFact(funded(), 'both')).toBe(`Ada’s and Ben’s shares are both in Joint · ${NEXT}`)
  expect(fundedFact(funded(), 'ada')).toBe(`Your £2,920.20 and Ben’s share are both in Joint · ${NEXT}`)
})

it('names three adults in one list', () => {
  expect(fundedFact(funded({ cy: true }), 'both')).toBe(`Ada’s, Ben’s and Cy’s shares are all in Joint · ${NEXT}`)
  expect(fundedFact(funded({ cy: true }), 'ada')).toBe(`Your £2,779.27, Ben’s and Cy’s shares are all in Joint · ${NEXT}`)
})

it('shows whole pounds without .00', () => {
  expect(fundedFact(funded({ wholePounds: true }), 'ada')).toMatch(/^Your £2,921 and /)
})

it('names the pay after the month just funded, even before its own last pay day', () => {
  // Ben's January pay is due on 24 December, but was confirmed and sent a day early.
  const document = { ...seed(), payDates: { '2027-01': { ada: '2026-12-23', ben: '2026-12-24' } } }
  const ticks = (month: string) => Object.fromEntries(paydaySteps(monthPaydayPlans(document, month).plans).map(step => [step.key, { amountPence: step.amountPence, at: '2026-12-23T10:00:00Z' }]))
  const { lead } = focusOn({ ...document, ticks: { '2026-12': ticks('2026-12'), '2027-01': ticks('2027-01') } }, '2026-12-23', 'ada')
  expect(lead).toEqual({ kind: 'funded', month: '2027-01', fact: 'Your £2,920.20 and Ben’s share are both in Joint · next payday Thursday 28 January' })
})
