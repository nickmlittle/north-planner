import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { decodeBudgetDocument, type BudgetDocument } from './budgetDocument'
import { checkBuffer } from './buffer'
import { billSum } from './billSum'
import { allSettleSteps, SETTLE_PAY_KEY, setSettleTick, settleSteps } from './cardStatements'
import { checkRuleSorts, markWaiting } from './cardSorting'
import { bufferOf, type CardTransaction, type MonthRecord } from './cardTracker'
import { confirmPay } from './payConfirmation'
import { billSentence, homeBadge, householdState, monthFunded, nowMonth, rankTasks, type HouseholdState, type HouseholdTask, type Owner } from './householdState'
import { monthPaydayPlans } from './monthStages'
import { setItemPrice } from './itemPrices'
import { resolveBudget, updateBudgetAtMonth, type BudgetItem } from './monthlyBudget'
import { setPriceReminder } from './priceReminders'
import { checkPotBalance, potBalance } from './potBalances'
import { weeklyPace } from './potSum'
import { answerRenewal, nextRenewal } from './recurringBills'
import { recordMove, toMove } from './setAside'
import { checkMatching, checksFor, potChecks } from './potChecks'
import { potLines, sectionTarget } from './sectionsModel'
import { setAsideCheck } from './setAsideCheck'
import { paydaySteps } from './transferTicks'
import { editEveryMonth, itemsIn, setMonth, setMonths } from '../test/months'

/**
 * Home's model, on Ada and Ben's baseline with example figures. `quiet()` represents 8 December, December funded, October and November closed, November's bill all in the Amex pot.
 */

/** Stored Close records, as an earlier Close wrote them: nothing writes one now, and they still count in Carried over. */
const OCTOBER_CLOSED: MonthRecord = {
  closedAt: '2026-11-04T08:30:00.000Z',
  covers: [{ potId: 'groceries', amountPence: 8858, source: { kind: 'account', accountId: 'joint' } }],
  leftovers: { holidays: 140636 },
  closedSpent: { 'pot:groceries': 41405, 'pot:ben-spend': 12630, 'pot:bills': 3499, 'pot:ada-spend': 2739, 'pot:holidays': 18000, 'account:joint': 4500 },
}
const NOVEMBER_CLOSED: MonthRecord = {
  closedAt: '2026-12-03T08:30:00.000Z',
  covers: [{ potId: 'groceries', amountPence: 5222, source: { kind: 'account', accountId: 'joint' } }],
  leftovers: { holidays: 158636 },
  closedSpent: { 'pot:groceries': 37769, 'pot:ada-spend': 1250, 'pot:bills': 1999, 'pot:ben-spend': 5820 },
}
const withRecord = (doc: BudgetDocument, month: string, record: MonthRecord): BudgetDocument =>
  ({ ...doc, card: { ...doc.card!, months: { ...doc.card!.months, [month]: structuredClone(record) } } })

/** The baseline as it is: £1,141.87 more than its pay. */
const overPlan = () => {
  const doc = decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
  for (const source of doc.budget.incomeSources) source.landsInAccountId = source.personId
  return doc
}
/** The same with 30% more pay each, so the plan fits (and the income split is unchanged). */
const base = () => {
  const doc = overPlan()
  for (const source of doc.budget.incomeSources) source.baseAmountPence = source.baseAmountPence * 13 / 10
  return doc
}
const at = (iso: string) => new Date(iso)
let n = 0
const tx = (date: string, merchant: string, pence: number, personId: string, potId?: string, extra: Partial<CardTransaction> = {}): CardTransaction => ({
  id: `AT26920000000000000${String(++n).padStart(4, '0')}`, cardId: 'amex', date, description: `${merchant} LONDON`, merchant, amountPence: pence, kind: 'purchase',
  cardSuffix: personId === 'ada' ? '41001' : '41009', statementKey: date > '2026-12-24' ? 'amex:2027-01-24' : date > '2026-11-24' ? 'amex:2026-12-24' : 'amex:2026-11-24', personId, importedAt: `${date}T20:00:00.000Z`,
  ...potId ? { sort: { lines: [{ amountPence: pence, destination: { kind: 'pot', potId } }], by: 'person', at: `${date}T21:00:00.000Z` } } : {}, ...extra,
})
const tickMonth = (doc: BudgetDocument, month: string, iso: string, keep: (step: { personId: string; key: string }) => boolean = () => true): BudgetDocument => {
  const steps = paydaySteps(monthPaydayPlans(doc, month).plans).filter(keep)
  return { ...doc, ticks: { ...doc.ticks, [month]: { ...doc.ticks?.[month], ...Object.fromEntries(steps.map(step => [step.key, { amountPence: step.amountPence, at: iso }])) } } }
}
const imported = (doc: BudgetDocument, iso: string, latestDate: string, added: number): BudgetDocument =>
  ({ ...doc, card: { ...doc.card!, imports: [...doc.card!.imports, { ...doc.card!.imports.at(-1)!, at: iso, fileName: `activity-${iso.slice(0, 10)}.xlsx`, added, rows: added, latestDate, statementKey: 'amex:2026-12-24' }] } })
/** Move what's sorted (or some of it) into the Amex pot, then check the pot: it matches. */
const moveAndCheck = (doc: BudgetDocument, iso: string, only?: (row: CardTransaction) => boolean) => {
  const today = iso.slice(0, 10)
  const rows = toMove(doc, 'amex', undefined, today).filter(row => !only || only(row.transaction))
  const moved = recordMove(doc, 'amex', rows.map(row => row.transaction.id), at(iso), `move-${iso}`)
  return checkPotBalance(moved, 'amex-pot', setAsideCheck(moved, 'amex', today)!.shouldHoldPence, new Date(Date.parse(iso) + 5 * 60_000))
}

/** A month's renewals, answered "Same price" on their own Home task. */
const answerRenewals = (doc: BudgetDocument, month: string, now: Date) => resolveBudget(doc.budget, month).items.reduce((next, item) => {
  if (!item.bill || item.frequency !== 'annually' || item.bill.month === undefined) return next
  const date = nextRenewal(item.bill, `${month}-01`)
  return date.startsWith(month) ? answerRenewal(next, item.id, date, undefined, now) : next
}, doc)

/** 8 December, a quiet day. */
function quiet(): BudgetDocument {
  let doc = base()
  for (const row of doc.card!.transactions) if (!row.sort && row.kind !== 'payment') row.sort = { lines: [{ amountPence: row.amountPence, destination: { kind: 'pot', potId: 'groceries' } }], by: 'person', at: '2026-11-10T09:00:00.000Z' }
  doc = checkRuleSorts(doc, doc.card!.transactions.filter(row => row.sort?.by === 'rule').map(row => row.id), at('2026-11-10T09:00:00.000Z'))
  // October's statement (settled once, before the Amex pot) was paid in November.
  for (const step of allSettleSteps(settleSteps(doc, 'amex:2026-10-24')!)) doc = setSettleTick(doc, 'amex:2026-10-24', step.key, step.amountPence, at('2026-11-18T09:00:00.000Z'))
  doc = tickMonth(doc, '2026-11', '2026-10-28T09:00:00.000Z')
  doc = tickMonth(doc, '2026-12', '2026-11-30T19:00:00.000Z')
  doc = answerRenewals(doc, '2026-12', at('2026-11-30T18:00:00.000Z'))
  doc = withRecord(doc, '2026-10', OCTOBER_CLOSED)
  doc.card!.statements['amex:2026-11-24'] = { ...doc.card!.statements['amex:2026-11-24']!, finalImportAt: '2026-12-03T08:00:00.000Z' }
  doc = moveAndCheck(doc, '2026-12-03T08:10:00.000Z')
  doc = withRecord(doc, '2026-11', NOVEMBER_CLOSED)
  doc.card!.transactions.push(tx('2026-12-02', 'TESCO', 2420, 'ben', 'groceries'), tx('2026-12-05', 'SAINSBURYS', 1815, 'ada', 'groceries'), tx('2026-12-07', 'LIDL', 1605, 'ada', 'groceries'))
  doc = imported(doc, '2026-12-08T07:30:00.000Z', '2026-12-07', 3)
  return moveAndCheck(doc, '2026-12-08T07:40:00.000Z')
}

/** Both adults have said January's pay is in. */
const paid = (doc: BudgetDocument, month = '2027-01') => doc.household.adults.reduce((next, adult) => confirmPay(next, month, adult.id, at('2026-12-01T09:00:00.000Z'), adult.id), doc)
const state = (doc: BudgetDocument, today: string, person = 'both') => householdState(doc, today, person)
const kinds = (tasks: readonly HouseholdTask[]) => tasks.map(task => task.kind)
const task = (result: HouseholdState, kind: HouseholdTask['kind']) => [...result.tasks, ...result.upcoming].find(row => row.kind === kind)

/** 24 December: Ben's pay landed today, Ada's lands 30 December; January's plan has 2 changes and fits. */
function payday() {
  const doc = quiet()
  for (const source of doc.budget.incomeSources) source.payday = source.personId === 'ben' ? { day: 24, ifNotWorkingDay: 'previous' } : { day: 30, ifNotWorkingDay: 'previous' }
  const items = structuredClone(itemsIn(doc.budget, '2026-12') ?? itemsIn(doc.budget, '2026-10')) as BudgetItem[]
  const up = items.find(item => item.name === 'Broadband')!
  up.amountPence += 1200; up.entryAmountPence += 1200
  items.push({ ...items[0]!, id: 'item-new-jan', name: 'Swimming lessons', entryAmountPence: 3600, amountPence: 3600, frequency: 'monthly' })
  delete (items.at(-1) as BudgetItem).bill
  setMonth(doc.budget, '2027-01', items)
  // The November bill was paid on 18 December.
  doc.card!.statements['amex:2026-11-24'] = { ...doc.card!.statements['amex:2026-11-24']!, ticks: { [SETTLE_PAY_KEY]: { amountPence: billSum(doc, 'amex:2026-11-24', '2026-12-18')!.billPence, at: '2026-12-18T09:00:00.000Z' } } }
  return moveAndCheck(imported(doc, '2026-12-23T07:30:00.000Z', '2026-12-07', 0), '2026-12-23T07:40:00.000Z')
}

describe('now', () => {
  it('is the calendar month until the next month’s payday is all ticked, then the next month (turned early)', () => {
    let doc = tickMonth(base(), '2026-11', '2026-10-28T09:00:00.000Z')
    expect(nowMonth(doc, '2026-11-30')).toBe('2026-11')
    // Part way through December's steps: still November.
    let ada = 0
    doc = tickMonth(doc, '2026-12', '2026-11-30T19:00:00.000Z', step => step.personId === 'ada' && ada++ < 2)
    expect(nowMonth(doc, '2026-11-30')).toBe('2026-11')
    doc = tickMonth(doc, '2026-12', '2026-11-30T19:00:00.000Z')
    expect(monthFunded(doc, '2026-12')).toBe(true)
    expect(nowMonth(doc, '2026-11-30')).toBe('2026-12')
    expect(state(doc, '2026-11-30')).toMatchObject({ month: '2026-12', turnedEarly: true })
    expect(state(doc, '2026-12-01')).toMatchObject({ month: '2026-12', turnedEarly: false })
  })
})

describe('worked examples', () => {
  it('Spending carries the shared card loop and every tracked pot for both people', () => {
    const result = state(base(), '2026-12-09')
    expect(result.spending?.loop).toEqual(result.loop)
    expect(result.spending?.loop).toEqual({ toSort: 4, toMovePence: 14059 })
    expect(result.spending?.pots.map(pot => pot.potId)).toEqual(expect.arrayContaining(['ada-spend', 'ben-spend']))
  })

  it('freshness says Up to the newest card date and turns behind after three days', () => {
    expect(state(quiet(), '2026-12-08').spending?.fresh).toEqual({ text: 'Up to 7 December', stale: false, through: '2026-12-07', source: 'Amex' })
    expect(state(quiet(), '2026-12-11').spending?.fresh).toEqual({ text: 'Up to 7 December · may be behind', stale: true, through: '2026-12-07', source: 'Amex' })
  })

  it('keeps the checked spent-outside shortfall on its tracked pot', () => {
    const doc = quiet()
    const expected = state(doc, '2026-12-08').spending!.pots.find(row => row.potId === 'groceries')!.figure.pence
    const checked = checkPotBalance(doc, 'groceries', expected - 1200, at('2026-12-08T09:00:00.000Z'), { reason: 'spent-outside' })
    expect(state(checked, '2026-12-08').spending?.pots.find(row => row.potId === 'groceries')?.outsidePence).toBe(1200)
  })

  it('1 · 8 December, a quiet day: up to date, Next is paying the November bill', () => {
    const result = state(quiet(), '2026-12-08', 'ada')
    expect(result.status).toEqual({ upToDate: true, count: 0, next: 'Next: pay the November bill by 19 December' })
    expect(homeBadge(result, 'ada', '2026-12-08')).toBe(0)
    expect(result.spending?.fresh).toEqual({ text: 'Up to 7 December', stale: false, through: '2026-12-07', source: 'Amex' })
    expect(result.spending?.pots.map(pot => [pot.name, pot.tone, pot.guidance.split(' · ')[0]])).toEqual([['Groceries', 'on-track', 'On track'], ['Holidays', 'on-track', 'Nothing spent yet'], ['Spending', 'on-track', 'On track'], ['Spending', 'on-track', 'On track']])
    // Holidays has no spending this month or last, so it has no weekly figure.
    expect(result.spending?.pots.find(pot => pot.name === 'Holidays')?.weeklyPence).toBeUndefined()
    expect(result.rows.plan).toMatchObject({ state: 'ok', lines: [expect.stringMatching(/^December fits · £[\d,.]+ to spare$/), expect.stringMatching(/^Ada £[\d,.]+ · Ben £[\d,.]+ to spare$/)] })
    expect(result.rows.payday).toMatchObject({ state: 'ok', lines: ['December funded', expect.stringMatching(/^All \d+ moves ticked 30 November$/)] })
    expect(result.rows.amex?.state).toBe('ok')
    // One status line, then one row per bill in play.
    expect(result.rows.amex?.lines).toEqual(['Nothing to do', expect.stringMatching(/^November · £[\d,.]+ in the pot$/), expect.stringMatching(/^December · £[\d,.]+ in the pot$/)])
    expect(result.rows.amex?.short).toBe('Nothing to do')
  })

  /** 16 December: 15 new brought in (4 to sort, 11 North sorted), and 2 questions waiting on Ben. */
  function afterBringIn() {
    let doc = quiet()
    const rows = Array.from({ length: 15 }, (_, index) => tx(`2026-12-${String(9 + Math.floor(index / 3)).padStart(2, '0')}`, `SHOP ${index}`, 1000 + index * 37, index % 2 ? 'ada' : 'ben'))
    rows.slice(4).forEach(row => { row.sort = { lines: [{ amountPence: row.amountPence, destination: { kind: 'pot', potId: 'groceries' } }], by: 'rule', at: '2026-12-16T08:00:00.000Z' } })
    const questions = [tx('2026-12-11', 'AMAZON', 4199, 'ben'), tx('2026-12-12', 'BOOTS', 2299, 'ben')]
    doc.card!.transactions.push(...rows, ...questions)
    for (const row of questions) doc = markWaiting(doc, row.id, { kind: 'person', personId: 'ben' }, undefined, at('2026-12-12T20:00:00.000Z'))
    return imported(doc, '2026-12-16T07:30:00.000Z', '2026-12-15', 15)
  }

  it('2 · 16 December, just after a bring-in: 4 things to do, the bill due in 3 days first', () => {
    const result = state(afterBringIn(), '2026-12-16', 'ada')
    expect(result.status).toMatchObject({ upToDate: false, count: 4, urgency: { text: '1 due in 3 days', tone: 'warning' } })
    expect(result.tasks.map(row => [row.kind, row.owner, row.title, row.meta])).toEqual([
      ['pay-bill', { kind: 'either' }, 'Pay the November bill', expect.stringMatching(/^£[\d,.]+ from the Amex pot · due 19 December$/)],
      // A renewal shows through its reminder window.
      ['renewal', { kind: 'either' }, 'Home insurance’s price', 'Renews 12 January · now £1,224.48 a year'],
      ['card-loop', { kind: 'either' }, 'Sort 4 new transactions', 'Then move them into the Amex pot: £146.63 so far'],
      ['questions', { kind: 'person', personId: 'ben' }, 'Answer 2 Amex questions', '£64.98 · waiting since 12 December'],
    ])
    expect(result.tasks.find(row => row.kind === 'questions')?.action).toBe('Answer them')
    // The badge counts my tasks and Either of you's, undated or due within 3 days: Ada has the bill and the card loop, Ben those and his questions.
    expect(homeBadge(result, 'ada', '2026-12-16')).toBe(2)
    expect(homeBadge(result, 'ben', '2026-12-16')).toBe(3)
    expect(homeBadge(result, 'both', '2026-12-16')).toBe(3)
  })

  it('3 · 24 December, payday: Ben’s sends first, with no plan task as January fits; Ada’s and the joint moves are due 30 December', () => {
    const result = state(paid(payday()), '2026-12-24', 'both')
    expect(kinds(result.tasks).filter(kind => kind !== 'renewal')).toEqual(['send', 'send', 'joint-moves'])
    // Ada’s own Home shows the household and her own moves, not Ben’s.
    expect(kinds(state(paid(payday()), '2026-12-24', 'ada').tasks).filter(kind => kind !== 'renewal')).toEqual(['send', 'joint-moves'])
    expect(result.tasks[0]).toMatchObject({ owner: { kind: 'person', personId: 'ben' }, title: 'Send January’s money', meta: expect.stringMatching(/^\d moves · £[\d,.]+$/), due: '2026-12-24' })
    // Both are due because Ben's pay landed today: the line says so, in amber.
    expect(result.status.urgency).toEqual({ text: 'Ben’s pay has landed', tone: 'warning' })
    expect(state(paid(payday()), '2026-12-24', 'ben').status.urgency).toEqual({ text: 'Your pay has landed', tone: 'warning' })
    // Not sent the next day: overdue.
    expect(state(paid(payday()), '2026-12-25', 'both').status.urgency).toEqual({ text: '1 overdue', tone: 'warning' })
    // Ben’s overdue moves are not on Ada’s Home.
    expect(state(paid(payday()), '2026-12-25', 'ada').status.urgency).toBeUndefined()
    expect(result.tasks[1]).toMatchObject({ owner: { kind: 'person', personId: 'ada' }, due: '2026-12-30' })
    expect(result.month).toBe('2026-12')
    expect(result.rows.plan).toMatchObject({ state: 'ok', lines: [expect.stringMatching(/^January fits · /), expect.any(String)] })
    expect(result.rows.payday).toMatchObject({ state: 'wait', lines: [expect.stringMatching(/^January · 0 of \d+ moves$/), 'Ben’s pay landed today · Ada’s lands 30 December'] })
  })

  it('3 · on Ben’s own device his next step leads: “Send £… to …”', () => {
    const result = state(paid(payday()), '2026-12-24', 'ben')
    expect(result.tasks[0]).toMatchObject({ kind: 'send', owner: { kind: 'person', personId: 'ben' }, title: expect.stringMatching(/^Send £[\d,.]+ to .+$/), meta: expect.stringMatching(/^1 of \d January moves · then /) })
    expect(homeBadge(result, 'ben', '2026-12-24')).toBe(1)
    expect(homeBadge(result, 'ada', '2026-12-24')).toBe(0)
  })

  it('payday sends and joint moves show only once pay is confirmed, however early or late', () => {
    // Ben's January pay lands 24 December, Ada's 30 December: nothing shows before they say so, and Next doesn't name it.
    const payKinds = (doc: BudgetDocument, today: string) => state(doc, today).tasks.filter(row => row.kind === 'send' || row.kind === 'joint-moves')
    expect(payKinds(payday(), '2026-12-21')).toEqual([])
    expect(state(payday(), '2026-12-21').upcoming.some(row => row.kind === 'send' || row.kind === 'joint-moves')).toBe(false)
    const shown = payKinds(paid(payday()), '2026-12-21')
    expect(shown.map(row => [row.kind, row.owner, row.due])).toEqual([
      ['send', { kind: 'person', personId: 'ben' }, '2026-12-24'],
      ['send', { kind: 'person', personId: 'ada' }, '2026-12-30'],
      ['joint-moves', { kind: 'either' }, '2026-12-30'],
    ])
  })

  /** 18 December: Groceries over, and £140.59 of November's bill still to move, due tomorrow. */
  function overAndDue(buffer = 50000) {
    let doc = quiet()
    doc.card!.transactions.push(tx('2026-12-10', 'TESCO', 12890, 'ben', 'groceries'), tx('2026-12-13', 'WAITROSE', 15440, 'ada', 'groceries'), tx('2026-12-15', 'M AND S', 9875, 'ada', 'groceries'), tx('2026-12-17', 'TESCO', 8120, 'ben', 'groceries'))
    doc.card!.transactions.push(tx('2026-11-23', 'JOHN LEWIS', 14059, 'ben', 'ben-spend'))
    doc = imported(doc, '2026-12-18T07:30:00.000Z', '2026-12-17', 5)
    doc = moveAndCheck(doc, '2026-12-18T07:40:00.000Z', row => row.statementKey === 'amex:2026-12-24')
    return checkBuffer(doc, bufferOf(doc.card!.cards[0]!), buffer, at('2026-12-18T07:50:00.000Z'))
  }

  it('4 · 18 December: “Both due tomorrow”, the move first; the pot over is Spending, not a task', () => {
    const result = state(overAndDue(), '2026-12-18')
    expect(result.status).toMatchObject({ count: 3, urgency: { text: 'Both due tomorrow', tone: 'warning' } })
    expect(result.tasks.map(row => [row.title, row.action, row.due])).toEqual([
      ['Move £140.59 into the Amex pot', 'Make the moves', '2026-12-19'],
      ['Pay the November bill', 'Open', '2026-12-19'],
      ['Home insurance’s price', 'Same price', '2027-01-12'],
    ])
    expect(result.tasks[1]!.meta).toBe('£140.59 to move first · due tomorrow, 19 December')
    const groceries = result.spending!.pots.find(pot => pot.name === 'Groceries')!
    expect(groceries).toMatchObject({ figure: { kind: 'over' }, tone: 'over', guidance: '' })
    expect(groceries.spentPence - groceries.plannedPence).toBe(groceries.figure.pence)
    expect(result.rows.amex).toMatchObject({ state: 'warn', lines: ['Move £140.59 into the Amex pot', expect.stringMatching(/^November · £[\d,.]+ in the pot · £140\.59 to move$/), expect.stringMatching(/^December · £[\d,.]+ in the pot$/)] })
  })

  it('4 · a pot over is never a task, and nothing covers it quietly', () => {
    const result = state(overAndDue(5000), '2026-12-18')
    const groceries = result.spending!.pots.find(pot => pot.name === 'Groceries')!
    expect(groceries).toMatchObject({ figure: { kind: 'over' }, guidance: '' })
    expect([...result.tasks, ...result.upcoming].some(row => /over/.test(row.title))).toBe(false)
  })

  it('the card loop is one task that becomes Move £X once nothing is left to sort', () => {
    const sorting = state(afterBringIn(), '2026-12-16')
    const loops = (result: HouseholdState) => [...result.tasks, ...result.upcoming].filter(row => row.kind === 'card-loop')
    expect(loops(sorting)).toHaveLength(1)
    expect(loops(sorting)[0]).toMatchObject({ owner: { kind: 'either' }, title: 'Sort 4 new transactions', action: 'Sort 4', meta: expect.stringMatching(/^Then move them into the Amex pot: £[\d,.]+ so far$/) })
    expect(sectionTarget(loops(sorting)[0]!, '2026-12')).toEqual({ view: 'review', step: 'sort' })
    // Nothing left to sort: the same task is the move, due with the bill it's for.
    const moving = state(overAndDue(), '2026-12-18')
    expect(loops(moving)).toHaveLength(1)
    expect(loops(moving)[0]).toMatchObject({ title: 'Move £140.59 into the Amex pot', action: 'Make the moves', due: '2026-12-19' })
    expect(sectionTarget(loops(moving)[0]!, '2026-12')).toEqual({ view: 'move' })
    expect([...moving.tasks, ...moving.upcoming, ...sorting.tasks, ...sorting.upcoming].some(row => !TASK_KINDS.has(row.kind))).toBe(false)
  })

  /** 14 December: last brought in 9 December. */
  function behind() {
    const doc = quiet()
    doc.card!.imports = doc.card!.imports.slice(0, -1)
    doc.card!.imports.push({ ...doc.card!.imports.at(-1)!, at: '2026-12-09T07:30:00.000Z', latestDate: '2026-12-08' })
    doc.card!.transactions.push(tx('2026-12-08', 'CO-OP', 1250, 'ben', 'groceries'))
    return moveAndCheck(doc, '2026-12-09T07:40:00.000Z')
  }

  it('5 · 14 December, not up to date: Bring in first, and Spending reads stale', () => {
    const result = state(behind(), '2026-12-14')
    expect(result.status).toMatchObject({ count: 2, urgency: { text: 'Spending may be behind', tone: 'neutral' } })
    expect(result.tasks.map(row => [row.kind, row.title, row.meta])).toEqual([
      ['pay-bill', 'Pay the November bill', expect.stringMatching(/ · due 19 December$/)],
      ['upload', 'Upload Amex transactions', 'Last uploaded 9 December, 5 days ago'],
    ])
    expect(result.spending!.fresh).toEqual({ text: 'Up to 8 December · may be behind', stale: true, through: '2026-12-08', source: 'Amex' })
    for (const pot of result.spending!.pots) expect(pot).toMatchObject({ tone: 'stale', guidance: 'Looked on track on 8 December', through: '2026-12-08', markerShare: 8 / 31 })
  })

  it('overlap · 30 November after December’s payday is all ticked: Home is December, and pots read December’s plan', () => {
    let doc = tickMonth(base(), '2026-11', '2026-10-28T09:00:00.000Z')
    for (const row of doc.card!.transactions) if (!row.sort && row.kind !== 'payment') row.sort = { lines: [{ amountPence: row.amountPence, destination: { kind: 'pot', potId: 'groceries' } }], by: 'person', at: '2026-11-10T09:00:00.000Z' }
    doc = moveAndCheck(doc, '2026-11-30T07:00:00.000Z')
    const result0 = state(doc, '2026-11-30')
    const novLeft = result0.spending!.pots.find(pot => pot.potId === 'holidays')!.figure.pence
    // Holidays checked at its November Left this morning; December's move in ticked tonight.
    doc = checkPotBalance(doc, 'holidays', novLeft, at('2026-11-30T08:00:00.000Z'))
    doc = tickMonth(doc, '2026-12', '2026-11-30T19:00:00.000Z')
    const result = state(doc, '2026-11-30')
    expect(result).toMatchObject({ month: '2026-12', turnedEarly: true })
    const holidays = result.spending!.pots.find(pot => pot.potId === 'holidays')!
    expect(holidays).toMatchObject({ figure: { kind: 'overlap' }, spentPence: 0, markerShare: 0, carriedFromPence: novLeft })
    expect(holidays.guidance).toBe(`for December, from 1 December · + ${formatPounds(novLeft)} left from November`)
    // It adds up to what's in the pot, with nothing waiting to move.
    expect(holidays.figure.pence + holidays.carriedFromPence!).toBe(potBalance(doc, 'holidays', '2026-11-30').balancePence)
    expect(result.rows.payday.lines[0]).toBe('December funded')
    expect(result.rows.plan.lines[0]).toMatch(/^December fits · /)
    // November's sends are behind us.
    expect(result.tasks.some(row => row.kind === 'send' && row.key.includes('2026-11'))).toBe(false)
  })

  describe('Pots: state slot, owner groups, marker (Home and Spending read these)', () => {
    const pot = (result: HouseholdState, potId: string) => result.spending!.pots.find(row => row.potId === potId)!

    it('stateText: on track is the weekly figure, with no label', () => {
      const result = state(quiet(), '2026-12-08')
      expect(pot(result, 'groceries').stateText).toBe(`about ${formatPounds(weeklyPace(pot(result, 'groceries').figure.pence, '2026-12', '2026-12-08')!).replace(/\.00$/, '')} a week`)
      expect(pot(result, 'groceries').stateText).toMatch(/^about £\d+ a week$/)
    })

    it('stateText: ahead names it, then the weekly figure', () => {
      // October is sorted, so heading over plan by the month's estimate is what ahead means here (the even pace's words are in paceBasis.test.ts).
      const doc = quiet()
      doc.card!.transactions.push(tx('2026-12-07', 'OCADO', 20000, 'ada', 'groceries'))
      const groceries = pot(state(imported(doc, '2026-12-08T07:50:00.000Z', '2026-12-07', 1), '2026-12-08'), 'groceries')
      expect(groceries.tone).toBe('ahead')
      expect(groceries.stateText).toMatch(/^Heading over · about £\d+ a week$/)
    })

    it('stateText: stale is the date it is good to and never a weekly figure', () => {
      const result = state(behind(), '2026-12-14')
      for (const row of result.spending!.pots) expect(row.stateText).toBe('to 8 December')
    })

    it('stateText: a stale pot with no known last day still has no weekly figure', () => {
      const doc = quiet()
      doc.card!.transactions = []
      const result = state(doc, '2026-12-14')
      expect(result.spending!.fresh.stale).toBe(true)
      for (const row of result.spending!.pots) expect(row.stateText).not.toMatch(/a week/)
    })

    it('stateText: a pot that is over and stale keeps the date its figure is good to', () => {
      const result = state(overAndDue(), '2026-12-25')
      expect(result.spending!.fresh.stale).toBe(true)
      expect(pot(result, 'groceries')).toMatchObject({ tone: 'over', figure: { kind: 'over' }, stateText: 'to 17 December' })
      expect(pot(state(overAndDue(), '2026-12-18'), 'groceries').stateText).toBe('')
    })

    it('stateText: over is empty (the figure says "over")', () => {
      expect(pot(state(overAndDue(5000), '2026-12-18'), 'groceries').stateText).toBe('')
    })

    it('stateText: turned early is where it starts and what carried over, with a deficit as a minus', () => {
      const carried = (month: string) => {
        let doc = tickMonth(base(), '2026-11', '2026-10-28T09:00:00.000Z')
        for (const row of doc.card!.transactions) if (!row.sort && row.kind !== 'payment') row.sort = { lines: [{ amountPence: row.amountPence, destination: { kind: 'pot', potId: 'groceries' } }], by: 'person', at: '2026-11-10T09:00:00.000Z' }
        doc = moveAndCheck(doc, '2026-11-30T07:00:00.000Z')
        void month
        return doc
      }
      let doc = carried('2026-12')
      const novLeft = state(doc, '2026-11-30').spending!.pots.find(row => row.potId === 'holidays')!.figure.pence
      doc = checkPotBalance(doc, 'holidays', novLeft, at('2026-11-30T08:00:00.000Z'))
      doc = tickMonth(doc, '2026-12', '2026-11-30T19:00:00.000Z')
      const result = state(doc, '2026-11-30')
      expect(pot(result, 'holidays').stateText).toBe(`from 1 Dec · +${formatPounds(novLeft).replace(/\.00$/, '')} from Nov`)
      // Nothing carried: just where it starts.
      expect(pot(result, 'ada-spend').stateText).toMatch(/^from 1 Dec(?: · [+−]£[\d,.]+ from Nov)?$/)
    })

    it('stateText: a pot with nothing spent yet says so', () => {
      expect(pot(state(quiet(), '2026-12-08'), 'holidays').stateText).toBe('Nothing spent yet')
    })

    it('groups: You, Joint, then the other person; pots keep their order; labels name the owner', () => {
      const groups = state(quiet(), '2026-12-08', 'ada').spending!.groups
      expect(groups.map(group => [group.key, group.label, group.pots.map(row => row.potId)])).toEqual([
        ['ada', 'You', ['ada-spend']],
        ['joint', 'Joint', ['groceries', 'holidays']],
        ['ben', 'Ben', ['ben-spend']],
      ])
      expect(state(quiet(), '2026-12-08', 'ben').spending!.groups.map(group => group.label)).toEqual(['You', 'Joint', 'Ada'])
    })

    it('groups: with both people (no one is viewing) there is no "You": adults in household order', () => {
      expect(state(quiet(), '2026-12-08', 'both').spending!.groups.map(group => group.label)).toEqual(['Ada', 'Joint', 'Ben'])
    })

    it('groups: an ownerless account goes last as "Needs owner"; empty groups are omitted', () => {
      const doc = quiet()
      doc.budget.accounts.find(account => account.id === 'ben')!.ownerPersonIds = []
      expect(state(doc, '2026-12-08', 'ada').spending!.groups.map(group => [group.key, group.label, group.pots.map(row => row.potId)])).toEqual([
        ['ada', 'You', ['ada-spend']],
        ['joint', 'Joint', ['groceries', 'holidays']],
        ['needs-owner', 'Needs owner', ['ben-spend']],
      ])
      doc.budget.accounts.find(account => account.id === 'ben')!.ownerPersonIds = ['ada']
      expect(state(doc, '2026-12-08', 'ben').spending!.groups.map(group => group.label)).toEqual(['Joint', 'Ada'])
    })

    it('groups: one group only is still returned, as the one group', () => {
      const doc = quiet()
      for (const account of doc.budget.accounts) account.ownerPersonIds = ['ada', 'ben']
      const groups = state(doc, '2026-12-08', 'ada').spending!.groups
      expect(groups).toHaveLength(1)
      expect(groups[0]).toMatchObject({ key: 'joint', label: 'Joint' })
      expect(groups[0]!.pots.map(row => row.potId)).toEqual(state(doc, '2026-12-08', 'ada').spending!.pots.map(row => row.potId))
    })

    it('showMarker: on for a fresh pot mid-month; off for a turned-early pot and for a pot stale from before the month', () => {
      expect(pot(state(quiet(), '2026-12-08'), 'groceries')).toMatchObject({ showMarker: true })
      expect(state(behind(), '2026-12-14').spending!.pots.every(row => row.showMarker)).toBe(true)
      const early = quiet()
      early.card!.transactions = early.card!.transactions.filter(row => row.date < '2026-12-01')
      const stale = state(early, '2026-12-14').spending!.pots
      for (const row of stale) expect(row).toMatchObject({ markerShare: 0, showMarker: false })
    })
  })
})

const formatPounds = (pence: number) => `£${(pence / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

describe('each task: available, due and owner', () => {
  it('card-loop: Sort while anything is left to sort, then the move, dated by a closed bill 7 days before it’s due', () => {
    let doc = quiet()
    doc.card!.transactions.push(tx('2026-12-10', 'ASOS', 3000, 'ada', undefined, { kind: 'refund', amountPence: -3000 }))
    expect(task(state(doc, '2026-12-10'), 'card-loop')).toMatchObject({ title: 'Sort 1 new transaction', meta: 'Then move them into the Amex pot', owner: { kind: 'either' }, action: 'Sort 1' })
    doc = quiet()
    doc.card!.transactions.push(tx('2026-12-09', 'TESCO', 2000, 'ada'), tx('2026-12-09', 'LIDL', 1500, 'ben'))
    expect(task(state(doc, '2026-12-10'), 'card-loop')).toMatchObject({ title: 'Sort 2 new transactions', action: 'Sort 2' })
    // Sorted but not moved: the move, undated while no bill is near.
    doc = quiet()
    doc.card!.transactions.push(tx('2026-12-09', 'TESCO', 2000, 'ada', 'groceries'))
    const open = task(state(doc, '2026-12-10'), 'card-loop')
    expect(open).toMatchObject({ title: 'Move £20.00 into the Amex pot', action: 'Make the moves', meta: 'Until then, your Monzo pots show more than you have' })
    expect(open!.due).toBeUndefined()
    // A closed bill's To move dates it, from 7 days before the bill is due.
    doc = quiet()
    doc.card!.transactions.push(tx('2026-11-20', 'TESCO', 2000, 'ada', 'groceries'))
    expect(task(state(doc, '2026-12-10'), 'card-loop')!.due).toBeUndefined()
    expect(task(state(doc, '2026-12-12'), 'card-loop')).toMatchObject({ title: 'Move £20.00 into the Amex pot', meta: 'For the November bill · due 19 December', due: '2026-12-19' })
    // Nothing to sort or move: no card loop.
    expect(task(state(quiet(), '2026-12-08'), 'card-loop')).toBeUndefined()
  })

  it('refunds: refunds North placed back to their purchase, still to check', () => {
    const doc = quiet()
    doc.card!.transactions.push(tx('2026-12-09', 'ASOS', 3000, 'ada', undefined, { kind: 'refund', amountPence: -3000, sort: { lines: [{ amountPence: -3000, destination: { kind: 'pot', potId: 'ada-spend' } }], by: 'rule', at: '2026-12-09T21:00:00.000Z' } }))
    const refunds = task(state(doc, '2026-12-10'), 'refunds')
    expect(refunds).toMatchObject({ owner: { kind: 'either' }, title: 'Check 1 refund', action: 'Check', meta: 'Placed back to its purchase' })
    expect(sectionTarget(refunds!, '2026-12')).toEqual({ view: 'review', step: 'placed' })
  })

  it('refunds: a refund still to sort that cancels its purchase is counted, since the card loop leaves it out', () => {
    const doc = quiet()
    const coat = tx('2026-12-08', 'COAT', 4000, 'ada', 'ada-spend')
    doc.card!.transactions.push(coat, tx('2026-12-09', 'COAT', -4000, 'ada', undefined, { kind: 'refund', refundOf: { transactionId: coat.id } }))
    const result = state(doc, '2026-12-10')
    expect(task(result, 'refunds')).toMatchObject({ title: 'Check 1 refund', meta: 'Placed back to its purchase' })
    expect(task(result, 'card-loop')?.title ?? '').not.toMatch(/^Sort/)
  })

  it('upload: once the last upload (or the up-to-date tick) is 3 days old', () => {
    expect(task(state(quiet(), '2026-12-10'), 'upload')).toBeUndefined()
    expect(task(state(quiet(), '2026-12-11'), 'upload')).toMatchObject({ owner: { kind: 'either' }, title: 'Upload Amex transactions', action: 'Upload', meta: 'Last uploaded 8 December, 3 days ago', target: { view: 'spending', section: 'sort', bringIn: true } })
    const ticked = quiet()
    ticked.card!.upToDate = { amex: '2026-12-10T09:00:00.000Z' }
    expect(task(state(ticked, '2026-12-11'), 'upload')).toBeUndefined()
  })

  it('questions are the person’s; Talk it through is Either of you’s', () => {
    let doc = quiet()
    const [a, b] = [tx('2026-12-07', 'ZARA', 6800, 'ada'), tx('2026-12-07', 'PIZZA', 2000, 'ben')]
    doc.card!.transactions.push(a, b)
    doc = markWaiting(doc, a.id, { kind: 'person', personId: 'ada' }, undefined, at('2026-12-07T20:00:00.000Z'))
    doc = markWaiting(doc, b.id, { kind: 'discuss' }, undefined, at('2026-12-08T20:00:00.000Z'))
    const result = state(doc, '2026-12-08')
    expect(task(result, 'questions')).toMatchObject({ owner: { kind: 'person', personId: 'ada' }, title: 'Answer 1 Amex question', meta: '£68.00 · waiting since 7 December', target: { view: 'go-through', on: { kind: 'person', personId: 'ada' } } })
    expect(task(result, 'discuss')).toMatchObject({ owner: { kind: 'either' }, title: 'Talk through 1 Amex row', meta: '£20.00 · waiting since today', action: 'Go through them' })
  })

  it('a bill from before the Amex pot is paid outside North: no Pay task, and Pay opens the November bill', () => {
    const doc = base()
    const early = state(doc, '2026-11-12')
    expect(early.tasks.concat(early.upcoming).map(task => task.key)).not.toContain('pay:amex:2026-10-24')
    expect(early.amex!.bills.map(row => row.key)).not.toContain('amex:2026-10-24')
    const pay = state(quiet(), '2026-12-12').tasks.find(task => task.kind === 'pay-bill')!
    expect(sectionTarget(pay, '2026-12')).toEqual({ view: 'bill', key: 'amex:2026-11-24', step: 'pay' })
  })

  it('pay-bill: once ready to pay, in the status within 7 days of its due date; Next before that', () => {
    expect(state(quiet(), '2026-12-11').upcoming[0]).toMatchObject({ kind: 'pay-bill', due: '2026-12-19' })
    expect(state(quiet(), '2026-12-12').tasks[0]).toMatchObject({ kind: 'pay-bill', due: '2026-12-19' })
    // Paid: gone, and the Amex row says so for a week.
    const paid = quiet()
    paid.card!.statements['amex:2026-11-24'] = { ...paid.card!.statements['amex:2026-11-24']!, ticks: { [SETTLE_PAY_KEY]: { amountPence: billSum(paid, 'amex:2026-11-24', '2026-12-18')!.billPence, at: '2026-12-18T09:00:00.000Z' } } }
    const after = state(paid, '2026-12-18')
    expect(task(after, 'pay-bill')).toBeUndefined()
    expect(after.rows.amex?.lines.slice(1)).toEqual(['November · paid 18 December', expect.stringMatching(/^December · £[\d,.]+ in the pot$/)])
    expect(state(paid, '2026-12-26').rows.amex?.lines.join(' ')).not.toMatch(/paid/)
  })

  it('no pay-back: rows the Amex pot floated at Pay just move in once sorted', () => {
    let doc = quiet()
    const late = tx('2026-11-20', 'ZARA', 6800, 'ada')
    doc.card!.transactions.push(late)
    doc = markWaiting(doc, late.id, { kind: 'person', personId: 'ada' }, undefined, at('2026-11-21T09:00:00.000Z'))
    doc = setSettleTick(doc, 'amex:2026-11-24', SETTLE_PAY_KEY, billSum(doc, 'amex:2026-11-24', '2026-12-18')!.billPence, at('2026-12-18T09:00:00.000Z'))
    const row = doc.card!.transactions.find(item => item.id === late.id)!
    row.sort = { lines: [{ amountPence: 6800, destination: { kind: 'pot', potId: 'ada-spend' } }], by: 'person', at: '2026-12-19T09:00:00.000Z' }
    delete row.waiting
    expect(state(doc, '2026-12-19').tasks.some(row => /buffer back/.test(row.title))).toBe(false)
  })

  it('amex-gap: the Amex pot checked extra or short', () => {
    const doc = quiet()
    const extra = checkPotBalance(doc, 'amex-pot', setAsideCheck(doc, 'amex', '2026-12-08')!.shouldHoldPence + 580, at('2026-12-08T09:00:00.000Z'))
    expect(task(state(extra, '2026-12-08'), 'amex-gap')).toMatchObject({ owner: { kind: 'either' }, title: 'Move £5.80 extra out of the Amex pot', target: { view: 'month', potId: 'amex-pot' } })
    const short = checkPotBalance(doc, 'amex-pot', setAsideCheck(doc, 'amex', '2026-12-08')!.shouldHoldPence - 920, at('2026-12-08T09:00:00.000Z'))
    expect(task(state(short, '2026-12-08'), 'amex-gap')?.title).toBe('The Amex pot is £9.20 short')
    // The card loop doesn't ask to check the pot as well.
    expect(task(state(short, '2026-12-08'), 'card-loop')).toBeUndefined()
  })

  it('make-fit: from 7 days before the month’s first pay lands, only when it’s over', () => {
    // January's first pay lands 24 December (Christmas moves Ada's).
    const doc = overPlan()
    expect(state(doc, '2026-12-16').tasks.some(row => row.kind === 'make-fit')).toBe(false)
    expect(state(doc, '2026-12-17').tasks.find(row => row.kind === 'make-fit')).toMatchObject({ owner: { kind: 'either' }, title: 'Make January fit', action: 'Find it', meta: 'January is £1,141.87 more than your pay', due: '2026-12-24', target: { view: 'plan', month: '2027-01' } })
    expect(state(doc, '2026-12-17').rows.plan).toMatchObject({ state: 'warn', lines: ['January is £1,141.87 more than your pay', expect.stringMatching(/ over$/)] })
    expect(task(state(base(), '2026-12-17'), 'make-fit')).toBeUndefined()
  })

  it('set-pay-dates: only while the month start is open', () => {
    const doc = quiet()
    setMonth(doc.budget, '2027-01', itemsIn(doc.budget, '2026-12'))
    delete doc.budget.incomeSources[1]!.payday
    expect(task(state(doc, '2026-12-28'), 'set-pay-dates')).toMatchObject({ owner: { kind: 'either' }, title: 'Set when your pay lands', meta: 'Ben’s salary has no payday', target: { view: 'plan', income: true } })
    expect(task(state(doc, '2026-12-10'), 'set-pay-dates')).toBeUndefined()
  })

  it('send and joint-moves: once confirmed; each send due the day its pay lands', () => {
    let doc = quiet()
    // Ada's January pay lands 24 December (Christmas moves it), Ben's 29 December.
    let result = state(doc, '2026-12-24')
    expect(result.tasks.filter(row => row.kind === 'confirm-pay').map(row => [row.owner, row.due])).toEqual([[{ kind: 'person', personId: 'ada' }, '2026-12-24']])
    doc = confirmPay(doc, '2027-01', 'ada', at('2026-12-24T09:00:00.000Z'), 'ada')
    result = state(doc, '2026-12-24')
    expect(task(result, 'send')).toMatchObject({ owner: { kind: 'person', personId: 'ada' }, due: '2026-12-24' })
    doc = confirmPay(doc, '2027-01', 'ben', at('2026-12-29T09:00:00.000Z'), 'ben')
    expect(state(doc, '2026-12-29').tasks.find(row => row.kind === 'send' && row.owner.kind === 'person' && row.owner.personId === 'ben')).toMatchObject({ due: '2026-12-29' })
    doc = tickMonth(doc, '2027-01', '2026-12-24T10:00:00.000Z', step => step.personId === 'ada')
    result = state(doc, '2026-12-24')
    expect(result.tasks.some(row => row.kind === 'send' && row.owner.kind === 'person' && row.owner.personId === 'ada')).toBe(false)
    doc = tickMonth(doc, '2027-01', '2026-12-29T10:00:00.000Z', step => step.personId === 'ben')
    expect(task(state(doc, '2026-12-29'), 'joint-moves')).toMatchObject({ owner: { kind: 'either' }, title: 'Move January’s money into the joint pots', meta: expect.stringMatching(/^\d+ moves? · £[\d,.]+$/), due: '2026-12-29' })
    // All ticked: no payday tasks, and Home turns to January.
    doc = tickMonth(doc, '2027-01', '2026-12-29T11:00:00.000Z')
    result = state(doc, '2026-12-29')
    expect(result.month).toBe('2027-01')
    expect(result.tasks.some(row => row.kind === 'send' || row.kind === 'joint-moves')).toBe(false)
  })

  it('check-pots: after payday, one task each, until each person’s pots are checked since', () => {
    let doc = tickMonth(quiet(), '2027-01', '2026-12-29T11:00:00.000Z')
    const tasks = (d: BudgetDocument) => [...state(d, '2026-12-30', 'ada').tasks, ...state(d, '2026-12-30', 'ada').upcoming].filter(row => row.kind === 'check-pots')
    // Ada's pay is the larger, so the joint accounts are hers to check; Ben's task is his own pot.
    expect(tasks(doc).map(row => [row.owner, row.title, row.meta])).toEqual([
      [{ kind: 'person', personId: 'ada' }, 'Check your pots', expect.stringMatching(/^\d+ left to check since payday$/)],
      [{ kind: 'person', personId: 'ben' }, 'Check Ben’s pots', '1 left to check since payday'],
    ])
    expect(sectionTarget(tasks(doc)[1]!, '2027-01')).toEqual({ flow: 'check', person: 'ben' })
    doc = checkPotBalance(doc, 'ben-spend', 5000, at('2026-12-30T09:00:00.000Z'))
    expect(tasks(doc).map(row => row.owner)).toEqual([{ kind: 'person', personId: 'ada' }])
    // The Amex pot isn't in it: Ada's goes once her pots and the joint main balance are checked.
    for (const account of checksFor(potChecks(doc, potLines(doc, '2027-01', '2026-12-30'), '2026-12-30'), 'ada')) {
      doc = checkMatching(doc, account.rows, new Map(account.rows.filter(row => row.north === undefined).map(row => [row.key, 100000])), at('2026-12-30T09:10:00.000Z'), 'ada')
    }
    expect(tasks(doc)).toEqual([])
  })

  it('month end is automatic: an ended month asks for nothing (no Close)', () => {
    let doc = tickMonth(base(), '2026-11', '2026-10-28T09:00:00.000Z')
    for (const row of doc.card!.transactions) if (!row.sort && row.kind !== 'payment') row.sort = { lines: [{ amountPence: row.amountPence, destination: { kind: 'pot', potId: 'groceries' } }], by: 'person', at: '2026-11-10T09:00:00.000Z' }
    doc = withRecord(doc, '2026-10', OCTOBER_CLOSED)
    doc = imported(doc, '2026-11-30T07:30:00.000Z', '2026-11-30', 0)
    const result = state(doc, '2026-12-01')
    expect([...result.tasks, ...result.upcoming].some(row => /^Close /.test(row.title) || row.key.startsWith('close:'))).toBe(false)
  })

  it('price rise: says what it goes to, when and the date to cancel by, as far as North knows', () => {
    const rising = (day: number | undefined, cancelBy?: string) => {
      const doc = base(), item = resolveBudget(doc.budget, '2026-12').items.find(row => row.frequency === 'monthly' && row.funding !== 'fixed')!
      doc.budget = updateBudgetAtMonth(doc.budget, '2026-11', items => items.map(row => row.id === item.id ? { ...row, name: 'Film club', bill: day ? { paidBy: 'direct-debit', day } : undefined } : row))
      doc.budget = setItemPrice(doc.budget, item.id, { from: '2027-06', pence: item.entryAmountPence + 600 })
      const said = (today: string) => task(state(setPriceReminder(doc, item.id, cancelBy ? { cancelBy: { rise: '2027-06', date: cancelBy } } : {}), today), 'price-rise')
      return { said, to: `£${((item.entryAmountPence + 600) / 100).toLocaleString('en-GB', { minimumFractionDigits: 2 })}` }
    }
    const known = rising(14)
    expect(known.said('2027-05-29')).toBeUndefined()
    expect(known.said('2027-06-08')).toMatchObject({ title: `Film club goes up to ${known.to}`, meta: 'on 14 June · cancel by 13 June', due: '2027-06-13', action: 'Keep it', owner: { kind: 'either' } })
    expect(known.said('2027-06-20')).toMatchObject({ title: `Film club went up to ${known.to}`, meta: 'on 14 June', due: '2027-06-14' })
    expect(rising(undefined).said('2027-05-20')).toMatchObject({ meta: 'in June · cancel by 31 May', due: '2027-05-31' })
    expect(rising(14, '2027-05-15').said('2027-05-20')).toMatchObject({ meta: 'on 14 June · cancel-by was 15 May', due: '2027-06-14' })
  })

  it('renewal: in its reminder window until answered, by its own task only; due on the renewal day', () => {
    const doc = base()
    expect(task(state(doc, '2026-11-20'), 'renewal')).toMatchObject({ owner: { kind: 'either' }, title: 'Breakdown cover’s price', due: '2026-12-06', action: 'Same price', next: 'check Breakdown cover’s price by 6 December', target: { view: 'renewal', date: '2026-12-06' } })
    expect(state(doc, '2026-11-30').tasks.some(row => row.kind === 'renewal')).toBe(true)
    expect(task(state(answerRenewal(doc, 'item-11', '2026-12-06'), '2026-11-30'), 'renewal')).toBeUndefined()
  })

  it('review-accounts: accounts whose payday steps wait until they’re fixed', () => {
    const doc = quiet()
    doc.budget.accounts.find(account => account.id === 'joint')!.ownerPersonIds = []
    expect(task(state(doc, '2026-12-08'), 'review-accounts')).toMatchObject({ owner: { kind: 'either' }, title: '1 account needs review' })
  })

  it('a first run has no plan task and no Spending', () => {
    const doc = base()
    setMonths(doc.budget, {})
    const result = state(doc, '2026-11-10')
    expect(result.tasks.map(row => row.title)).not.toContain('Plan November')
    expect(result.spending).toBeUndefined()
  })
})

describe('rank, status and Next', () => {
  it('ranks the overdue bill first; ties go to the device person', () => {
    let doc = quiet()
    const asks = [tx('2026-12-20', 'ZARA', 6800, 'ada'), tx('2026-12-20', 'BOOTS', 2345, 'ben')]
    doc.card!.transactions.push(...asks, tx('2026-12-21', 'LIDL', 1200, 'ben'))
    doc = markWaiting(doc, asks[0]!.id, { kind: 'person', personId: 'ada' }, undefined, at('2026-12-21T09:00:00.000Z'))
    doc = markWaiting(doc, asks[1]!.id, { kind: 'person', personId: 'ben' }, undefined, at('2026-12-21T09:00:00.000Z'))
    doc = imported(doc, '2026-12-21T07:30:00.000Z', '2026-12-21', 3)
    // 21 December: the November bill is overdue (19 Dec).
    const asAda = state(doc, '2026-12-21', 'ada')
    expect(asAda.tasks[0]!.kind).toBe('pay-bill')
    const questions = (result: HouseholdState) => result.tasks.filter(row => row.kind === 'questions').map(row => row.owner)
    expect(questions(asAda)).toEqual([{ kind: 'person', personId: 'ada' }, { kind: 'person', personId: 'ben' }])
    expect(questions(state(doc, '2026-12-21', 'ben'))).toEqual([{ kind: 'person', personId: 'ben' }, { kind: 'person', personId: 'ada' }])
    expect(asAda.status.urgency).toEqual({ text: '1 overdue', tone: 'warning' })
  })

  it('is up to date with no tasks, and Next is the soonest upcoming; nothing ahead, no Next', () => {
    const result = state(quiet(), '2026-12-08')
    expect(result.status.upToDate).toBe(true)
    expect(result.upcoming.map(row => row.kind)).toEqual(['pay-bill'])
    expect(result.status.next).toBe(`Next: ${result.upcoming[0]!.next}`)
  })
})

/** Home's task kinds (Step 5): the card loop, Upload and refunds replace review, bring-in and plan. */
const TASK_KINDS = new Set<string>(['card-loop', 'upload', 'refunds', 'questions', 'discuss', 'pay-bill', 'send', 'joint-moves', 'set-pay-dates', 'make-fit', 'review-accounts', 'check-pots', 'amex-gap', 'renewal', 'price-rise'])

describe('the tasks (Home)', () => {
  const ada: Owner = { kind: 'person', personId: 'ada' }
  const ben: Owner = { kind: 'person', personId: 'ben' }
  const either: Owner = { kind: 'either' }
  const made = (key: string, owner: Owner, due?: string, kind: HouseholdTask['kind'] = 'renewal'): HouseholdTask =>
    ({ key, kind, owner, title: key, meta: '', action: 'Open', next: key, target: { view: 'plan' }, ...due ? { due } : {} })

  it('ranks overdue, then due within 3 days, then by date, then undated, own tasks first on ties', () => {
    const tasks = [
      made('undated-ben', ben), made('undated-ada', ada, undefined, 'questions'), made('in-6', either, '2026-12-15'), made('in-5', ben, '2026-12-14', 'send'),
      made('in-2-ben', ben, '2026-12-11'), made('in-2-either', either, '2026-12-11'), made('in-2-ada', ada, '2026-12-11'), made('in-1', either, '2026-12-10'), made('overdue', ben, '2026-12-01'),
    ]
    expect(rankTasks(tasks, '2026-12-09', 'ada').map(row => row.key)).toEqual(['overdue', 'in-1', 'in-2-ada', 'in-2-ben', 'in-2-either', 'in-5', 'in-6', 'undated-ada', 'undated-ben'])
    expect(rankTasks(tasks, '2026-12-09', 'ben').map(row => row.key).slice(2, 5)).toEqual(['in-2-ben', 'in-2-ada', 'in-2-either'])
  })

  it('Pay shows from 7 days before the bill is due', () => {
    // The November bill is due 19 December.
    const before = state(quiet(), '2026-12-11')
    expect(before.tasks.some(row => row.kind === 'pay-bill')).toBe(false)
    expect(task(before, 'pay-bill')).toMatchObject({ availableFrom: '2026-12-12', due: '2026-12-19', next: 'pay the November bill by 19 December' })
    expect(state(quiet(), '2026-12-12').tasks.some(row => row.kind === 'pay-bill')).toBe(true)
  })

  it('has no Upload or card-loop task with no card', () => {
    const fresh = quiet()
    fresh.card!.imports = []
    fresh.card!.transactions = []
    expect(kinds(state(fresh, '2026-12-09').tasks)).toContain('upload')
    expect(task(state(fresh, '2026-12-09'), 'upload')).toMatchObject({ title: 'Upload Amex transactions', meta: 'Nothing uploaded yet', target: { view: 'spending', section: 'sort', bringIn: true } })
    const none = quiet()
    none.card!.cards = []
    const result = state(none, '2026-12-09')
    expect([...result.tasks, ...result.upcoming].some(row => row.kind === 'upload' || row.kind === 'card-loop')).toBe(false)
  })
})

describe('weeklyPace', () => {
  it('is Left × 7 ÷ days left (counting today), to the pound, and all of Left in the last week', () => {
    expect(weeklyPace(31000, '2026-12', '2026-12-01')).toBe(7000)
    expect(weeklyPace(10960, '2026-12', '2026-12-16')).toBe(4800)
    expect(weeklyPace(5000, '2026-12', '2026-12-29')).toBe(5000)
    expect(weeklyPace(0, '2026-12', '2026-12-16')).toBeUndefined()
    expect(weeklyPace(5000, '2026-12', '2026-11-30')).toBeUndefined()
  })
})

describe('properties', () => {
  /** A small seeded generator, so a failure repeats. */
  const random = (seed: number) => () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648

  it('every Amex sentence adds up to the bill, and names no £0 part', () => {
    const next = random(7)
    const amount = (chance: number) => next() < chance ? Math.round(next() * 200000) : 0
    for (let index = 0; index < 500; index++) {
      const open = next() < 0.5
      const parts = { inPotPence: amount(0.8), toMovePence: amount(0.5) * (next() < 0.1 ? -1 : 1), toSortPence: amount(0.4), waitingPence: amount(0.3), expectingBackPence: amount(0.2) }
      const billPence = parts.inPotPence + parts.toMovePence + parts.toSortPence + parts.waitingPence + parts.expectingBackPence
      const sentence = billSentence({ open, billPence, ...parts })
      if (billPence === 0 && !Object.values(parts).some(Boolean)) { expect(sentence).toBe('nothing yet'); continue }
      expect(sentence).not.toMatch(/£0\.00 /)
      const [total, rest] = sentence.split(/ = |, all in /)
      const figure = (text: string) => Math.round(Number(text.replace(/[£,]/g, '')) * 100)
      expect(figure(total!)).toBe(billPence)
      if (sentence.includes(', all in ')) { expect(parts.inPotPence).toBe(billPence); continue }
      if (!rest) continue
      const terms = rest.split(/ (?=[+−] )/).map(term => (term.startsWith('− ') ? -1 : 1) * figure(term.replace(/^[+−] /, '').split(' ')[0]!))
      expect(terms.reduce((sum, value) => sum + value, 0)).toBe(billPence)
    }
  })

  it('an overlap pot’s figure plus last month’s Left is its In the pot (nothing waiting to move), whatever November spent', () => {
    for (const spentPence of [0, 18200, 99999, 158636]) {
      let doc = tickMonth(base(), '2026-11', '2026-10-28T09:00:00.000Z')
      if (spentPence) doc.card!.transactions.push(tx('2026-11-20', 'TRAVEL', spentPence, 'ada', 'holidays'))
      // Everything sorted has moved to the Amex pot, so nothing waits to move out of Holidays.
      doc = moveAndCheck(doc, '2026-11-30T07:00:00.000Z')
      const left = state(doc, '2026-11-30').spending!.pots.find(row => row.potId === 'holidays')!.figure.pence
      // Monzo shows November's Left this morning; December's money moves in tonight.
      doc = checkPotBalance(doc, 'holidays', left, at('2026-11-30T08:00:00.000Z'))
      doc = tickMonth(doc, '2026-12', '2026-11-30T19:00:00.000Z')
      const pot = state(doc, '2026-11-30').spending!.pots.find(row => row.potId === 'holidays')!
      expect(pot.figure.kind).toBe('overlap')
      expect(pot.figure.pence + (pot.carriedFromPence ?? 0)).toBe(potBalance(doc, 'holidays', '2026-11-30').balancePence)
    }
  })

  it('the badge is never more than the task count', () => {
    const docs = [base(), quiet(), tickMonth(quiet(), '2027-01', '2026-12-29T11:00:00.000Z')]
    for (const doc of docs) for (const today of ['2026-11-10', '2026-11-30', '2026-12-08', '2026-12-16', '2026-12-24', '2026-12-30']) for (const person of ['ada', 'ben', 'both']) {
      const result = state(doc, today, person)
      expect(homeBadge(result, person, today)).toBeLessThanOrEqual(result.tasks.length)
      expect(result.status.count).toBe(result.tasks.length)
    }
  })
})

describe('payday waits for each person to confirm their pay', () => {
  /** The mockup's calendar: Ada's January pay lands 23 December, Ben's 24 December. */
  const calendar = () => ({ ...payday(), payDates: { '2027-01': { ada: '2026-12-23', ben: '2026-12-24' } } }) as BudgetDocument
  const confirm = (doc: BudgetDocument, personId: string, iso: string) => confirmPay(doc, '2027-01', personId, at(iso), personId)
  const pay = (result: HouseholdState) => result.tasks.filter(row => ['send', 'joint-moves', 'confirm-pay'].includes(row.kind))

  it('21 December: no send, joint or confirm task, and the badge does not count them', () => {
    const result = state(calendar(), '2026-12-21', 'ada')
    expect(pay(result)).toEqual([])
    expect(homeBadge(result, 'ada', '2026-12-21')).toBe(homeBadge({ tasks: result.tasks.filter(row => !['send', 'joint-moves', 'confirm-pay'].includes(row.kind)) }, 'ada', '2026-12-21'))
  })

  it('23 December: Ada is asked about her pay; Ben, not yet due, has nothing', () => {
    const result = state(calendar(), '2026-12-23', 'ada')
    expect(pay(result)).toMatchObject([{ kind: 'confirm-pay', owner: { kind: 'person', personId: 'ada' }, due: '2026-12-23', title: 'Is Ada’s pay in?', target: { view: 'payday', month: '2027-01' } }])
    expect(state(calendar(), '2026-12-23', 'both').tasks.filter(row => row.kind === 'confirm-pay')).toHaveLength(1)
  })

  it('an adult with a pay date but no sends of their own does not hold the joint moves', () => {
    const doc = calendar()
    // Ben funds everything, so Ada has a pay date but nothing to send.
    editEveryMonth(doc.budget, items => items.filter(item => !(item.destination.kind === 'pot' && item.destination.potId === 'ada-spend'))
      .map(item => ({ ...item, funding: 'single', singleFunderId: 'ben' })))
    expect(paydaySteps(monthPaydayPlans(doc, '2027-01').plans).some(step => step.personId === 'ada')).toBe(false)
    const result = state(confirm(doc, 'ben', '2026-12-24T09:00:00.000Z'), '2026-12-24', 'both')
    expect(result.tasks.find(row => row.kind === 'joint-moves')).toBeDefined()
    expect(result.tasks.find(row => row.kind === 'joint-moves')?.waitingFor).toBeUndefined()
  })

  it('someone else’s pay question is not on your Home, and not in your badge', () => {
    const doc = calendar()
    const result = state(doc, '2026-12-24', 'ada')
    expect(result.tasks.filter(row => row.kind === 'confirm-pay').map(row => row.owner)).toEqual([{ kind: 'person', personId: 'ada' }])
    expect(state(doc, '2026-12-24', 'ben').tasks.filter(row => row.kind === 'confirm-pay').map(row => row.owner)).toEqual([{ kind: 'person', personId: 'ben' }])
  })

  it('once Ada confirms: her send exists, the joint row waits for Ben’s pay, and only real tasks are counted', () => {
    const doc = confirm(calendar(), 'ada', '2026-12-23T09:00:00.000Z')
    const result = state(doc, '2026-12-23', 'ada')
    expect(result.tasks.some(row => row.kind === 'confirm-pay')).toBe(false)
    expect(result.tasks.find(row => row.kind === 'send')).toMatchObject({ owner: { kind: 'person', personId: 'ada' } })
    const waiting = result.tasks.find(row => row.kind === 'joint-moves')!
    expect(waiting.waitingFor).toBe('Ben’s pay')
    expect(result.status.count).toBe(result.tasks.filter(row => !row.waitingFor).length)
    expect(homeBadge({ tasks: [waiting] }, 'both', '2026-12-23')).toBe(0)
    expect(state(doc, '2026-12-23', 'ben').tasks.find(row => row.kind === 'joint-moves')!.waitingFor).toBe('Ben’s pay')
  })

  it('24 December after Ben confirms: the real joint task, no waiting row', () => {
    let doc = confirm(calendar(), 'ada', '2026-12-23T09:00:00.000Z')
    doc = confirm(doc, 'ben', '2026-12-24T09:00:00.000Z')
    const result = state(doc, '2026-12-24', 'ada')
    const joint = result.tasks.filter(row => row.kind === 'joint-moves')
    expect(joint).toHaveLength(1)
    expect(joint[0]!.waitingFor).toBeUndefined()
    expect(result.tasks.filter(row => row.kind === 'send')).toHaveLength(1)
    expect(state(doc, '2026-12-24', 'both').tasks.filter(row => row.kind === 'send')).toHaveLength(2)
  })

  it('names the person still to confirm', () => {
    const doc = confirm(calendar(), 'ben', '2026-12-24T09:00:00.000Z')
    expect(state(doc, '2026-12-24', 'ben').tasks.find(row => row.kind === 'joint-moves')!.waitingFor).toBe('Ada’s pay')
  })

  it('two people due the same day are both asked; confirming one keeps the other’s', () => {
    const same = { ...payday(), payDates: { '2027-01': { ada: '2026-12-24', ben: '2026-12-24' } } } as BudgetDocument
    expect(state(same, '2026-12-24', 'both').tasks.filter(row => row.kind === 'confirm-pay').map(row => row.owner)).toEqual([{ kind: 'person', personId: 'ada' }, { kind: 'person', personId: 'ben' }])
    const after = state(confirm(same, 'ada', '2026-12-24T09:00:00.000Z'), '2026-12-24', 'both')
    expect(after.tasks.filter(row => row.kind === 'confirm-pay').map(row => row.owner)).toEqual([{ kind: 'person', personId: 'ben' }])
  })

  it('a household where one adult is paid has no joint wait: the joint moves appear when that adult confirms', () => {
    const solo = calendar()
    solo.budget = { ...solo.budget, incomeSources: solo.budget.incomeSources.filter(source => source.personId === 'ada') }
    solo.payDates = { '2027-01': { ada: '2026-12-23' } }
    expect(state(solo, '2026-12-23', 'ada').tasks.some(row => row.kind === 'joint-moves')).toBe(false)
    const joint = state(confirm(solo, 'ada', '2026-12-23T09:00:00.000Z'), '2026-12-23', 'ada').tasks.find(row => row.kind === 'joint-moves')
    expect(joint).toBeDefined()
    expect(joint!.waitingFor).toBeUndefined()
  })

  it('a tick made before confirming existed counts as confirmed, so nobody is asked', () => {
    const doc = tickMonth(calendar(), '2027-01', '2026-12-23T10:00:00.000Z', step => step.personId === 'ada')
    expect(state(doc, '2026-12-23', 'ada').tasks.some(row => row.kind === 'confirm-pay')).toBe(false)
  })
})
