import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, it } from 'vitest'
import { decodeBudgetDocument, type BudgetDocument } from './budgetDocument'
import type { BudgetItem } from './budgetItem'
import { comingUp } from './comingUp'
import { coverNeed } from './coverNeed'
import { homeFocus } from './homeFocus'
import { householdState } from './householdState'
import { updateBudgetAtMonth } from './monthlyBudget'
import { monthPaydayPlans } from './monthStages'
import { confirmPay } from './payConfirmation'
import { paydayMonths, paydayPassed } from './sectionsModel'
import { canSend, transfersEnd } from './transfersRun'
import { paydaySteps, setStepTick } from './transferTicks'
import { liveOnExample } from '../test/liveOnExample'
import { setMonth } from '../test/months'

/** January's pay lands on 23 and 24 December, and February's on 27 and 28 January. */
const MONTH = '2027-01'
const PAY_DATES = { [MONTH]: { ada: '2026-12-23', ben: '2026-12-24' }, '2027-02': { ada: '2027-01-27', ben: '2027-01-28' } }
const LATE = ['2026-12-31', '2027-01-01', '2027-01-15', '2027-01-26']
const AT = new Date('2026-12-24T10:00:00Z')

const seed = (payDates: BudgetDocument['payDates'] = PAY_DATES): BudgetDocument => {
  const document = decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
  // Enough pay for the plan: one that's over it leads Home instead.
  for (const source of document.budget.incomeSources) source.baseAmountPence += 100000
  return { ...document, payDates }
}
const confirm = (document: BudgetDocument, ...ids: string[]) => ids.reduce((next, id) => confirmPay(next, MONTH, id, AT, id), document)
const steps = (document: BudgetDocument) => paydaySteps(monthPaydayPlans(document, MONTH).plans)
const tick = (document: BudgetDocument, which: (step: ReturnType<typeof steps>[number]) => boolean, at = AT) =>
  steps(document).filter(which).reduce((next, step) => setStepTick(next, MONTH, step.key, step.amountPence, at, 'ada'), document)
const tasks = (document: BudgetDocument, today: string, person = 'both') => householdState(document, today, person).tasks.map(task => task.key).filter(key => /^(send|joint|confirm-pay|extra):/.test(key)).sort()
const lead = (document: BudgetDocument, today: string, person: string) => homeFocus(householdState(document, today, person), document, today, person).lead

it.each(LATE)('keeps a payday whose moves aren’t made on Home and in Do my transfers on %s', today => {
  const document = confirm(seed(), 'ada', 'ben')
  expect(tasks(document, today)).toEqual(expect.arrayContaining([`joint:${MONTH}`, `send:${MONTH}:ada`, `send:${MONTH}:ben`]))
  expect(lead(document, today, 'ada')).toMatchObject({ kind: 'moves', month: MONTH, left: { count: 5 } })
  expect(canSend(document, MONTH, 'ada', today)).toBe(true)
  expect(paydayMonths(document, today).live.month).toBe(MONTH)
})

it.each(LATE)('keeps the joint pot moves on %s once your own are made', today => {
  const document = tick(confirm(seed(), 'ada', 'ben'), step => step.personId !== 'household')
  expect(tasks(document, today, 'ada')).toContain(`joint:${MONTH}`)
  expect(lead(document, today, 'ada')).toMatchObject({ kind: 'joint', task: { key: `joint:${MONTH}` } })
  expect(transfersEnd(document, MONTH, 'ada', today)).toMatchObject({ yoursLeft: 0, joint: 'ready', behind: false })
})

it('keeps asking whether pay is in, and keeps the joint pot moves waiting for it', () => {
  expect(lead(seed(), '2027-01-02', 'ada')).toMatchObject({ kind: 'pay', month: MONTH, personId: 'ada' })
  const document = confirm(seed(), 'ada')
  expect(transfersEnd(document, MONTH, 'ada', '2027-01-02')).toMatchObject({ joint: 'waiting', waitingOn: ['ben'] })
  // Coming up has the pay that's waited for, not the one after it.
  expect(comingUp(document, '2027-01-02', 'ada').find(row => row.kind === 'pay' && row.personId === 'ben')).toMatchObject({ month: MONTH, due: true })
})

it('lets it go for both adults on the first day of the next payday', () => {
  const document = confirm(seed(), 'ada', 'ben')
  expect(tasks(document, '2027-01-27', 'ada')).toEqual(['confirm-pay:2027-02:ada'])
  expect(tasks(document, '2027-01-27', 'ben')).toEqual([])
  expect(canSend(document, MONTH, 'ada', '2027-01-27')).toBe(false)
  expect(canSend(document, MONTH, 'ben', '2027-01-27')).toBe(false)
  expect(paydayMonths(document, '2027-01-27').live.month).toBe('2027-02')
})

it('lets it go once every move is made', () => {
  const document = tick(confirm(seed(), 'ada', 'ben'), () => true)
  expect(tasks(document, '2027-01-02')).toEqual([])
})

it('doesn’t bring a finished payday back when the plan changes later in the month', () => {
  // Every move was made, and one now needs £10 more.
  const made = tick(confirm(seed(), 'ada', 'ben'), () => true), step = steps(made).find(row => row.key === 'ada:fund:joint')!
  const document = setStepTick(made, MONTH, step.key, step.amountPence - 1000, AT, 'ada')
  expect(tasks(document, '2026-12-29')).toEqual([`send:${MONTH}:ada`])
  expect(tasks(document, '2027-01-10')).toEqual([])
  expect(paydayMonths(document, '2027-01-10').live.month).toBe('2027-02')
})

/** An item starting this month, for a pot nothing went to: how one added part-way through January is saved. */
const added = (document: BudgetDocument): BudgetDocument => {
  const next = structuredClone(document)
  next.budget.pots.push({ id: 'garden', name: 'Garden', accountId: 'joint' })
  next.budget = updateBudgetAtMonth(next.budget, MONTH, items => [...items, GARDEN])
  return next
}
const GARDEN: BudgetItem = { id: 'garden', name: 'Garden', categoryId: 'c0', entryAmountPence: 4000, amountPence: 4000, frequency: 'monthly', destination: { kind: 'pot', potId: 'garden' }, funding: 'single', singleFunderId: 'ada' }

it('doesn’t bring a finished payday back when an item is added to a pot that had no move, and still asks where the money comes from', () => {
  const made = tick(confirm(seed(), 'ada', 'ben'), () => true), document = added(made)
  expect(steps(document).map(step => step.key)).toContain('household:move:garden')
  // In the first week the payday asks for it, as it does now.
  expect(tasks(document, '2026-12-29')).toContain(`joint:${MONTH}`)
  for (const today of ['2027-01-01', '2027-01-10', '2027-01-26']) {
    expect(tasks(document, today)).toEqual([])
    expect(canSend(document, MONTH, 'ada', today)).toBe(false)
  }
  expect(coverNeed(made, document, GARDEN, '2027-01-10', '2027-01-10')).toMatchObject({ potId: 'garden', pence: 4000 })
})

it('nor on the day its last move is made', () => {
  const late = new Date('2027-01-10T09:00:00Z')
  const document = added(tick(confirm(seed(), 'ada', 'ben'), () => true, late))
  expect(tasks(document, '2027-01-10')).toEqual([])
})

it('keeps an unfinished payday when an item is added, with the new move in it', () => {
  const document = added(tick(confirm(seed(), 'ada', 'ben'), step => step.key !== 'household:move:bills'))
  expect(tasks(document, '2027-01-10')).toContain(`joint:${MONTH}`)
  expect(coverNeed(document, document, GARDEN, '2027-01-10', '2027-01-10')).toBeNull()
})

it('keeps a payday for a move North has in a saved list, to a pot with nothing the month before', () => {
  const document = added(tick(confirm(seed(), 'ada', 'ben'), () => true))
  const row = { id: 'm1', key: 'household:move:garden', from: { kind: 'account' as const, sourceId: 'a' }, to: { kind: 'pot' as const, sourceId: 'p' }, pence: 4000 }
  expect(tasks({ ...document, paydayMoves: { [MONTH]: { 'household:joint:joint': [row] } } }, '2027-01-10')).toEqual([`joint:${MONTH}`, `send:${MONTH}:ada`])
})

it('gives someone paid just before the next payday begins the week they have now', () => {
  // Ben is paid on the 1st and Ada on the 28th: February's payday begins four days after Ada's January pay.
  const document = confirm(seed({ [MONTH]: { ada: '2026-12-28', ben: '2026-12-01' }, '2027-02': { ada: '2027-01-28', ben: '2027-01-01' } }), 'ada', 'ben')
  expect(tasks(document, '2027-01-03', 'ada')).toContain(`send:${MONTH}:ada`)
  expect(tasks(document, '2027-01-04', 'ada')).not.toContain(`send:${MONTH}:ada`)
})

/** Ada pays £50 into Ben's account and Ben £40 into Ada's, so one £10 send stands for both, and they share a joint pot. */
const netted = (): BudgetDocument => {
  const document = liveOnExample(null), own = { categoryId: 'home', frequency: 'monthly', funding: 'single' } as const
  document.budget.items = []
  setMonth(document.budget, '2026-12', [
    { id: 'rent', name: 'Rent', categoryId: 'home', entryAmountPence: 100000, amountPence: 100000, frequency: 'monthly', funding: 'fixed', contributions: [{ personId: 'ada', amountPence: 60000 }, { personId: 'ben', amountPence: 40000 }], destination: { kind: 'pot', potId: 'rent' } },
    { id: 'phone', name: 'Phone', entryAmountPence: 5000, amountPence: 5000, singleFunderId: 'ada', destination: { kind: 'account', accountId: 'bens' }, ...own },
    { id: 'club', name: 'Club', entryAmountPence: 4000, amountPence: 4000, singleFunderId: 'ben', destination: { kind: 'account', accountId: 'pay' }, ...own },
  ])
  return confirm({ ...document, payDates: PAY_DATES }, 'ada', 'ben')
}
const fromJanuary = (document: BudgetDocument, id: string, change: Partial<BudgetItem>) => ({ ...document, budget: updateBudgetAtMonth(document.budget, MONTH, items => items.map(item => item.id === id ? { ...item, ...change } : item)) })

it('doesn’t bring a finished payday back when a new price turns a send between the two of you round', () => {
  const made = tick(netted(), () => true), document = fromJanuary(made, 'club', { entryAmountPence: 7000, amountPence: 7000 })
  expect(steps(made).map(step => step.key)).toContain('ada:fund:bens')
  expect(steps(document).map(step => step.key)).toContain('ben:fund:pay')
  expect(tasks(document, '2027-01-10')).toEqual([])
})

it.each<[string, (document: BudgetDocument) => BudgetDocument]>([
  ['an item is removed', document => ({ ...document, budget: updateBudgetAtMonth(document.budget, MONTH, items => items.filter(item => item.id !== 'phone')) })],
  ['an item goes somewhere else', document => fromJanuary(document, 'phone', { destination: { kind: 'account', accountId: 'pay' } })],
])('nor when %s and that turns it round', (_, change) => {
  const document = change(tick(netted(), () => true))
  expect(steps(document).map(step => step.key)).toContain('ben:fund:pay')
  expect(tasks(document, '2027-01-10')).toEqual([])
  expect(canSend(document, MONTH, 'ben', '2027-01-10')).toBe(false)
})

it('keeps the joint moves when December was ticked with each person moving their own share', () => {
  const made = tick(netted(), step => step.personId !== 'household')
  const document = { ...made, ticks: { ...made.ticks, '2026-12': { 'ada:move:rent': { amountPence: 60000, at: '2026-11-24T09:00:00.000Z' } } } }
  // That month's moves are each person's, and this month's are the household's.
  expect(paydaySteps(monthPaydayPlans(document, '2026-12').plans).map(step => step.key)).not.toContain('household:move:rent')
  expect(tasks(document, '2027-01-02')).toEqual([`joint:${MONTH}`])
})

it.each<[string, Partial<BudgetItem>]>([
  ['fixed amounts go up', { entryAmountPence: 105000, amountPence: 105000, contributions: [{ personId: 'ada', amountPence: 65000 }, { personId: 'ben', amountPence: 40000 }] }],
  ['it’s split another way', { funding: 'proportional', contributions: undefined }],
])('keeps a payday nobody has made when %s from its month', (_, change) => {
  // Only the joint pot, so nothing else keeps it.
  const document = fromJanuary(netted(), 'rent', change)
  document.budget.items = document.budget.items.filter(item => item.id === 'rent')
  expect(tasks(document, '2027-01-02')).toEqual([`joint:${MONTH}`, `send:${MONTH}:ada`, `send:${MONTH}:ben`])
})

it('doesn’t bring a finished payday back when it’s split another way after', () => {
  const alone = netted()
  alone.budget = updateBudgetAtMonth(alone.budget, '2026-12', items => items.map(item => item.id === 'rent' ? { ...item, funding: 'single', singleFunderId: 'ada', contributions: undefined } : item))
  const document = fromJanuary(tick(alone, () => true), 'rent', { funding: 'equal', singleFunderId: undefined })
  expect(steps(document).map(step => step.key)).toContain('ben:fund:joint')
  expect(tasks(document, '2027-01-10')).toEqual([])
})

it('is behind once the next pay lands, though the plan has no moves that month', () => {
  const document = netted()
  for (const item of document.budget.items) item.spans.at(-1)!.to = MONTH
  const passed = (today: string) => ['ada', 'ben', 'household'].map(who => paydayPassed(document, MONTH, who, today))
  expect(passed('2027-01-26')).toEqual([false, false, false])
  expect(passed('2027-01-27')).toEqual([true, true, true])
})

it('doesn’t keep the pay of someone with no moves in Coming up', () => {
  const document = netted()
  document.budget.items = document.budget.items.filter(item => item.id === 'phone')
  delete document.payConfirmations![MONTH]!.ben
  expect(steps(document).some(step => step.personId === 'ben')).toBe(false)
  expect(comingUp(document, '2027-01-10', 'ada').find(row => row.kind === 'pay' && row.personId === 'ben')).toMatchObject({ month: '2027-02' })
})
