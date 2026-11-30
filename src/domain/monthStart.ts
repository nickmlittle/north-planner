import type { BudgetDocument } from './budgetDocument'
import { statementSummary } from './cardStatements'
import { transactionsWaiting, type WaitingGroup } from './cardSorting'
import { addDays, cardTracker, firstDayOf, lastDayOf, localDate, monthOf, shiftMonth, type PotCheck } from './cardTracker'
import { closeMonthPlan, LATE_POSTING_DAYS, moneyArrivesDates, monthPaydayPlans, monthStage } from './monthStages'
import { paydayArrivals, type Arrival } from './paydayCard'
import { resolveBudget } from './monthlyBudget'
import { HOUSEHOLD } from './personTransfers'
import { planChanges, planCheckState, type PlanCheckState } from './planChanges'
import { potBalance } from './potBalances'
import { nextRenewal, renewalAnswered } from './recurringBills'
import { reviewFlow, type ReviewFlow } from './reviewFlow'
import { setAsideCheck } from './setAsideCheck'
import { householdProgress, paydaySteps, personProgress, waitingOn } from './transferTicks'

/**
 * Starting the month (audit 8, D1–D12): one checklist of four outcomes on Home, **Start <Month>**. Nothing about progress is
 * stored (B3): every line comes from the document, through the rules that already own it (`reviewFlow`, `paydayPlans`,
 * `closeMonthPlan`, `statementSummary`, `potBalance`, `setAsideCheck`). The one new stored thing is `planChecks`.
 * Rules: docs/product-design-spec.md, "Starting the month".
 */

/** The card shows from this many days before the month before ends (or the first payday, if that's earlier). */
export const MONTH_START_LEAD_DAYS = 3
/** …until the month's 7th, at the latest. */
export const MONTH_START_LAST_DAY = 7

export type MonthStartWindow = { month: string; from: string; until: string }

/** The month-start window for `month`: from 3 days before the month before ends, or its first payday if earlier, to its 7th. */
export function windowFor(document: Pick<BudgetDocument, 'budget' | 'household'>, month: string): MonthStartWindow {
  const lead = addDays(lastDayOf(shiftMonth(month, -1)), -MONTH_START_LEAD_DAYS)
  const payday = moneyArrivesDates(document, month)[0]
  return { month, from: payday && payday < lead ? payday : lead, until: `${month}-${String(MONTH_START_LAST_DAY).padStart(2, '0')}` }
}

/**
 * The windows `today` falls in, the earliest month first (D2): this month's until its 7th, and next month's from 3 days
 * before this one ends or its first payday. Usually one; an early payday can overlap the two.
 */
export function monthStartWindows(document: Pick<BudgetDocument, 'budget' | 'household'>, today: string): MonthStartWindow[] {
  const current = monthOf(today)
  return [current, shiftMonth(current, 1)].map(month => windowFor(document, month)).filter(window => window.from <= today && today <= window.until)
}

/** The window `today` falls in (the earliest), or null. Whether the card shows also depends on what's done: `monthStart`. */
export const monthStartWindow = (document: Pick<BudgetDocument, 'budget' | 'household'>, today: string): MonthStartWindow | null => monthStartWindows(document, today)[0] ?? null

// ——— Line 4: pots match Monzo ———

export type PotMatchState = 'matches' | 'short' | 'extra' | 'explained' | 'unchecked'
export type PotMatch = {
  potId: string
  accountId: string
  /** The latest check, if any. */
  checked?: PotCheck
  /** Checked after the month's last payday tick. */
  sincePayday: boolean
  /** What the latest check says: matches, short or extra (the Amex pot against what it should hold; any other pot when its spare is below zero), explained ("It's right: why?"), or unchecked. */
  state: PotMatchState
  /** The gap the check left: + extra, − short. */
  gapPence?: number
  /** North's figure now (checked + every move since). */
  balancePence?: number
  /** The card's set-aside pot (the Amex pot). */
  setAside: boolean
}
export type PotsMatched = {
  /** The month's last payday tick (ISO): checks count from here. Absent until a step is ticked. */
  since?: string
  /** Every pot that counts (MP3): any pot ever checked, plus the Amex pot. In the plan's pot order. */
  pots: PotMatch[]
  /** Pots never checked: shown as "Not checked yet", but they don't block. */
  notChecked: string[]
  /** Every pot that counts was checked since `since` and matches or is explained. */
  allMatch: boolean
}

const settled = (state: PotMatchState) => state === 'matches' || state === 'explained'

/** Each pot against Monzo for the month start (D7): its last check, whether that was since payday, and what it says. */
export function potsMatched(document: Pick<BudgetDocument, 'budget' | 'card' | 'ticks'>, month: string, today: string = localDate()): PotsMatched {
  const tracker = cardTracker(document)
  const since = Object.values(document.ticks?.[month] ?? {}).map(tick => tick.at).sort().at(-1)
  const setAsidePots = new Map(tracker.cards.flatMap(card => card.setAside ? [[card.setAside.potId, card.id] as const] : []))
  const pots: PotMatch[] = [], notChecked: string[] = []
  for (const pot of document.budget.pots) {
    const checked = tracker.pots[pot.id]?.checkedBalance
    const cardId = setAsidePots.get(pot.id)
    if (!checked && !cardId) { notChecked.push(pot.id); continue }
    const balance = potBalance(document, pot.id, today)
    let state: PotMatchState = 'unchecked', gapPence: number | undefined
    if (cardId) {
      const check = setAsideCheck(document, cardId, today)
      state = check?.state ?? 'unchecked'
      gapPence = check?.gapPence
    } else if (checked) {
      state = (balance.freePence ?? 0) < 0 ? 'short' : 'matches'
      if (state === 'short') gapPence = balance.freePence
    }
    if (checked?.reason && state !== 'unchecked') state = 'explained'
    pots.push({ potId: pot.id, accountId: pot.accountId, ...checked ? { checked } : {}, sincePayday: !!checked && !!since && checked.at > since, state, ...gapPence ? { gapPence } : {}, ...balance.balancePence !== undefined ? { balancePence: balance.balancePence } : {}, setAside: !!cardId })
  }
  return { ...since ? { since } : {}, pots, notChecked, allMatch: !!since && pots.every(pot => pot.sincePayday && settled(pot.state)) }
}

// ——— The checklist ———

export type AmexLine = {
  done: boolean
  flow: ReviewFlow
  /** Refunds and purchases still to sort, and rule sorts still to check. */
  toSort: number
  toCheck: number
  /** Sorted, still to move into the Amex pot (the review's Set aside), and how many rows. */
  toMovePence: number
  toMove: number
  /** The Amex pot was checked after the last move and matched (the review's step 6). */
  potChecked: boolean
  /** Waiting rows don't count against it: they count in their month once sorted (D4). */
  waiting: WaitingGroup[]
}
export type PlanLine = {
  done: boolean
  state: PlanCheckState
  checkedAt?: string
  /** Items added, changed or gone since the month before, and income that changed. */
  changes: number
  /** Yearly bills renewing in the month, and whether the price was checked. */
  renewals: Array<{ itemId: string; name: string; date: string; answered: boolean }>
  /** Available − planned: + unassigned, − over. */
  balancePence: number
}
export type PaydayProgress = { personId: string; done: number; total: number; changed: number }
export type PaydayLine = {
  done: boolean
  doneSteps: number
  total: number
  changed: number
  /** Each person's steps, then Either of you's (`HOUSEHOLD`); rows with no steps are left out. */
  progress: PaydayProgress[]
  /** Each person's pay for the month and when it lands. */
  arrivals: Arrival[]
  availablePence: number
  /** D3: adults with a salary and no payday set ("Set when your pay lands"). */
  missingPayday: string[]
}
export type PotsLine = PotsMatched & {
  done: boolean
  /** It waits for Payday: the only line that does. */
  locked: boolean
  /** The latest check of any pot that counts. */
  lastCheckedAt?: string
}
/** One small box per person, plus Either of you: what's left for them. */
export type PersonBox = {
  personId: string
  total: number
  done: number
  changed: number
  /** Amex rows waiting on them. For Either of you: the rows To discuss. */
  questions: number
  /** Either of you only: some joint moves still wait for someone's transfer. */
  waitsForSends?: boolean
  /** Every step ticked and nothing to answer: "Ada ✓". */
  complete: boolean
}
export type CloseLater = {
  month: string
  closed: boolean
  closedAt?: string
  canClose: boolean
  /** When late postings are trusted to be in: the 3rd day after the month ends. */
  from: string
  postingsIn: boolean
  allIn: boolean
  toSort: number
  waiting: number
  overspends: Array<{ potId: string; overPence: number }>
}
export type SettleLater = { statementKey: string; closeDate: string; dueDate: string; totalPence: number; ready: boolean; settled: boolean }

export type MonthStart = MonthStartWindow & {
  /** The month before: its Amex, its Close. */
  previous: string
  /** The four lines; Amex only with a card. */
  lines: { amex?: AmexLine; plan: PlanLine; payday: PaydayLine; pots: PotsLine }
  /** Lines not done. */
  toDo: number
  ready: boolean
  people: PersonBox[]
  /** Not counted in ready (D10): Close the month before and Settle its bill, with their dates. */
  later: { close?: CloseLater; settle: SettleLater[] }
}

function amexLine(document: BudgetDocument, today: string): AmexLine | undefined {
  const flow = reviewFlow(document, today)
  if (!flow) return undefined
  // Everything but Waiting (D1): "3 waiting on Ada (they'll count once sorted)".
  const done = flow.steps.every(step => step.id === 'waiting' || step.state === 'done')
  const rows = flow.setAside?.rows ?? []
  return {
    done, flow,
    toSort: flow.refunds.toSort.length + flow.refunds.toCancel.length + flow.sort.toSort.length, toCheck: flow.refunds.toCheck.length + flow.sort.toCheck.length,
    toMovePence: rows.reduce((sum, row) => sum + row.pence, 0), toMove: rows.length, potChecked: !!flow.checkPot?.done,
    waiting: transactionsWaiting(document).filter(group => group.rows.some(row => row.cardId === flow.card.id)),
  }
}

function planLine(document: BudgetDocument, month: string): PlanLine {
  const check = planCheckState(document, month)
  const changes = planChanges(document, shiftMonth(month, -1), month)
  return { done: check.state === 'checked', state: check.state, ...check.at ? { checkedAt: check.at } : {}, changes: changes.items.length + changes.income.length, renewals: planRenewals(document, month), balancePence: changes.balance.afterPence }
}

/** Yearly bills in the month's plan that renew in the month (D6): "House insurance renews 20 Dec". */
export function planRenewals(document: Pick<BudgetDocument, 'budget' | 'bills'>, month: string): PlanLine['renewals'] {
  return resolveBudget(document.budget, month).items.flatMap(item => {
    if (!item.bill || item.frequency !== 'annually' || item.bill.month === undefined) return []
    const date = nextRenewal(item.bill, firstDayOf(month))
    return monthOf(date) === month ? [{ itemId: item.id, name: item.name, date, answered: renewalAnswered(document.bills?.renewals[item.id], date) }] : []
  }).sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name, 'en-GB'))
}

function paydayLine(document: BudgetDocument, month: string, today: string) {
  const { plans, transfers } = monthPaydayPlans(document, month)
  const ticks = document.ticks?.[month]
  const progress: PaydayProgress[] = [
    ...plans.people.map(plan => ({ personId: plan.personId, ...personProgress(plan, ticks) })),
    { personId: HOUSEHOLD, ...householdProgress(plans, ticks) },
  ].filter(row => row.total > 0).map(row => ({ personId: row.personId, done: row.done, total: row.total, changed: row.changed }))
  const total = progress.reduce((sum, row) => sum + row.total, 0), doneSteps = progress.reduce((sum, row) => sum + row.done, 0)
  const adults = new Set(document.household.adults.map(person => person.id))
  const missingPayday = [...new Set(document.budget.incomeSources.filter(source => source.type === 'employment' && adults.has(source.personId) && !source.payday).map(source => source.personId))]
  // Either of you's moves still waiting on someone's transfer into their account (P6).
  const waitsForSends = paydaySteps(plans).some(step => step.personId === HOUSEHOLD && waitingOn(step, ticks).length > 0)
  const line: PaydayLine = { done: total > 0 && doneSteps === total, doneSteps, total, changed: progress.reduce((sum, row) => sum + row.changed, 0), progress, arrivals: paydayArrivals(document, transfers, month, today), availablePence: transfers.availablePence, missingPayday }
  return { line, waitsForSends }
}

function closeLater(document: BudgetDocument, month: string, today: string): CloseLater | undefined {
  const plan = closeMonthPlan(document, month, today)
  if (!plan) return undefined
  const { readiness } = plan
  return {
    month, closed: !!plan.closedAt, ...plan.closedAt ? { closedAt: plan.closedAt } : {}, canClose: readiness.canClose, from: addDays(lastDayOf(month), LATE_POSTING_DAYS),
    postingsIn: readiness.postingsIn, allIn: readiness.allIn, toSort: readiness.toSort, waiting: readiness.waiting, overspends: plan.overspends.map(row => ({ potId: row.potId, overPence: row.overPence })),
  }
}

/** The month before's closed bills (its spending on a statement that has closed): Settle by their due dates. */
function settleLater(document: BudgetDocument, month: string, today: string): SettleLater[] {
  if (!cardTracker(document).cards.length) return []
  return monthStage(document, month, today).statements.flatMap(key => {
    const summary = statementSummary(document, key, today)
    return summary && !summary.open && summary.transactions > 0 ? [{ statementKey: key, closeDate: summary.closeDate, dueDate: summary.dueDate, totalPence: summary.totalPence, ready: summary.ready, settled: summary.settled }] : []
  })
}

function build(document: BudgetDocument, window: MonthStartWindow, today: string): MonthStart {
  const { month } = window
  const previous = shiftMonth(month, -1)
  const amex = amexLine(document, today)
  const plan = planLine(document, month)
  const { line: payday, waitsForSends } = paydayLine(document, month, today)
  const matched = potsMatched(document, month, today)
  const lastCheckedAt = matched.pots.flatMap(pot => pot.checked ? [pot.checked.at] : []).sort().at(-1)
  const pots: PotsLine = { ...matched, done: payday.done && matched.allMatch, locked: !payday.done, ...lastCheckedAt ? { lastCheckedAt } : {} }
  const lines = { ...amex ? { amex } : {}, plan, payday, pots }
  const toDo = [amex, plan, payday, pots].filter(line => line && !line.done).length
  const asked = (personId: string) => amex?.waiting.filter(group => group.on.kind === 'person' && group.on.personId === personId).reduce((sum, group) => sum + group.rows.length, 0) ?? 0
  const discuss = amex?.waiting.filter(group => group.on.kind === 'discuss').reduce((sum, group) => sum + group.rows.length, 0) ?? 0
  const people: PersonBox[] = [
    ...document.household.adults.map(person => {
      const row = payday.progress.find(item => item.personId === person.id) ?? { done: 0, total: 0, changed: 0 }
      const questions = asked(person.id)
      return { personId: person.id, total: row.total, done: row.done, changed: row.changed, questions, complete: row.done === row.total && !questions }
    }),
    ...payday.progress.filter(row => row.personId === HOUSEHOLD).map(row => ({ personId: HOUSEHOLD, total: row.total, done: row.done, changed: row.changed, questions: discuss, waitsForSends, complete: row.done === row.total && !discuss })),
  ]
  const close = amex ? closeLater(document, previous, today) : undefined
  return { ...window, previous, lines, toDo, ready: toDo === 0, people, later: { ...close ? { close } : {}, settle: settleLater(document, previous, today) } }
}

/** Everything's done: the four lines, and Close and Settle too. The card goes (D2). */
const finished = (start: MonthStart) => start.ready && (!start.later.close || start.later.close.closed) && start.later.settle.every(row => row.settled)

/**
 * The Start <Month> checklist for `today`, or null outside the window, before anything is planned, or once everything,
 * Close and Settle included, is done (D2).
 */
export function monthStart(document: BudgetDocument, today: string = localDate()): MonthStart | null {
  for (const window of monthStartWindows(document, today)) {
    // Nothing planned yet: Home asks for a plan first.
    if (!resolveBudget(document.budget, window.month).items.length) continue
    const start = build(document, window, today)
    if (!finished(start)) return start
  }
  return null
}
