import type { BudgetDocument } from './budgetDocument'
import { bufferCovers } from './afford'
import { billSum, homeBill, potCard, type BillSum } from './billSum'
import { monthSpending, type DestinationSpending } from './cardSpending'
import { SETTLE_PAY_KEY, statementSummary } from './cardStatements'
import { lastImport, transactionsWaiting, type WaitingGroup } from './cardSorting'
import { addDays, bufferSource, cardTracker, closeDateFor, daysBetween, daysInMonth, firstDayOf, lastDayOf, localDate, monthOf, sameDestination, shiftMonth, statementKey, type WaitingOn } from './cardTracker'
import { frontsOwed } from './fronts'
import { closeMonthPlan, LATE_POSTING_DAYS, moneyArrivesDates, monthPaydayPlans } from './monthStages'
import { monthStartWindows, potsMatched } from './monthStart'
import { resolveBudget, type BudgetDestination } from './monthlyBudget'
import { paydayArrivals, type Arrival } from './paydayCard'
import { HOUSEHOLD } from './personTransfers'
import { planChanges, planCheckState } from './planChanges'
import { weeklyPace } from './potSum'
import { planRenewals, renewalsInView } from './recurringBills'
import { reviewFlow, type ReviewFlow } from './reviewFlow'
import { amexState, paydayState, planState, potLines, type AmexState, type PaydayState, type PlanState, type PotLine } from './sectionsModel'
import { setAsideCheck } from './setAsideCheck'
import { householdProgress, nextStep, paydaySteps, personProgress, stepStatus, waitingOn } from './transferTicks'
import { dayDate, shortDate } from '../formatting/date'
import { formatGBP } from '../formatting/money'
import { formatMonth } from '../formatting/month'

/**
 * Home's one answer (audit 9, docs/home-build-plan.md §2): whether the household is up to date, the things to do (each
 * with an owner), Spending (the Tracked pots, with guidance), and the Plan, Payday and Amex rows. Pure, and it stores
 * nothing new: every task comes from a rule that already exists (`reviewFlow`, `transactionsWaiting`, `billSum`,
 * `paydayPlans`, `closeMonthPlan`, `planCheckState`, `renewalsInView`…). It never recomputes stage, settle, pace or
 * payday rules. Home, the nav badge and the Bring in result read it.
 */

/** Where a task or row opens. Home opens the Renewal sheet and the go-through itself; the app opens the rest. */
export type HomeTarget =
  | { view: 'plan'; reviewPersonId?: string; editItemId?: string; month?: string; whatsChanged?: boolean }
  /** `summary`: Month at a closed month with its summary open (Spending's "How November went ›"). */
  | { view: 'month'; month: string; potId?: string; close?: boolean; checkBalances?: boolean; summary?: boolean }
  | { view: 'spending'; section: 'sort' | 'statements'; statementKey?: string; bringIn?: boolean }
  | { view: 'settings'; section: 'accounts' | 'income' }
  /** The Payday flow for a month (sections plan §1.5). */
  | { view: 'payday'; month: string; person?: string }
  /** Home's own Renewal sheet for a yearly bill's renewal on `date`. */
  | { view: 'renewal'; itemId: string; date: string }
  /** Go through them (W12), over Home: one waiting group's rows. */
  | { view: 'go-through'; on: WaitingOn }

/** Where Home sends a task it doesn't open itself (it opens the Renewal sheet and the go-through). */
export type AppHomeTarget = Exclude<HomeTarget, { view: 'renewal' } | { view: 'go-through' }>

export type Owner = { kind: 'person'; personId: string } | { kind: 'either' }
export type TaskKind = 'plan' | 'review' | 'bring-in' | 'questions' | 'discuss' | 'final-export' | 'pay-bill' | 'pay-back'
  | 'amex-gap' | 'buffer-short' | 'check-plan' | 'set-pay-dates' | 'send' | 'joint-moves' | 'check-pots' | 'close'
  | 'renewal' | 'review-accounts'

/** A payday step a task can tick in place (the device person's own next send, §1.3). */
export type TaskStep = { month: string; key: string; personId: string; amountPence: number }

export type HouseholdTask = {
  key: string
  kind: TaskKind
  owner: Owner
  title: string
  meta: string
  /** The task's action: "Review", "Answer them", "Check January". */
  action: string
  /** Can be done from this day (YYYY-MM-DD); absent = now. */
  availableFrom?: string
  /** Due by (YYYY-MM-DD); absent = undated. */
  due?: string
  /** How Next phrases it when it leads the upcoming list: "pay the November bill by Sat 19 Dec". */
  next: string
  /** Others wait for it: a send that a joint move waits on. */
  unblocks?: boolean
  /** A `send` task's person's next step, for Copy and Sent it on their own device. */
  step?: TaskStep
  target: HomeTarget
}

export type Urgency = { text: string; tone: 'warning' | 'neutral' }
export type HouseholdStatus = { upToDate: boolean; count: number; urgency?: Urgency; /** "Next: pay the November bill by Sat 19 Dec" (only when up to date). */ next?: string }

export type SpendingTone = 'on-track' | 'ahead' | 'over' | 'stale'
export type SpendingPot = {
  potId: string
  name: string
  figure: { pence: number; kind: 'left' | 'over' | 'overlap' }
  /** Spent (and taken) against planned: the bar. Planned − Spent = Left, so it adds up on screen. */
  spentPence: number
  plannedPence: number
  /** Where the today marker sits, 0–1: today's share of the month (or the newest transaction's, when stale). */
  markerShare: number
  tone: SpendingTone
  /** "On track · about £96 a week", "Ahead of pace · about £48 a week keeps it on plan", "Over · the buffer covers it…". */
  guidance: string
  weeklyPence?: number
  /** The overlap: last month's Left still in the pot. */
  carriedFromPence?: number
  /** "to Tue 8 Dec", when stale. */
  through?: string
}
export type HouseholdSpending = {
  month: string
  fresh: { text: string; stale: boolean }
  pots: SpendingPot[]
  /** "How November went ›" for 7 days after Close. */
  went?: { month: string; text: string }
}

export type RowState = 'ok' | 'warn' | 'wait'
export type HomeRow = {
  state: RowState
  title: string
  /** The row's state, then its sums: one line each. */
  lines: string[]
  /** Phones: the one short line that keeps the point ("November · £1,141.87 over", "£140.59 to move · due tomorrow"). */
  short: string
  /** A figure in red: "£12.00 over". */
  figure?: { text: string; tone: 'critical' }
  target: HomeTarget
}

export type HouseholdState = {
  /** Now (§2.2): the month whose money is in. */
  month: string
  /** The next month is funded and today is still in the calendar month. */
  turnedEarly: boolean
  /** Available now and (undated or due within 7 days), ranked (§2.3). */
  tasks: HouseholdTask[]
  /** The rest, soonest first: Next is upcoming[0]. */
  upcoming: HouseholdTask[]
  status: HouseholdStatus
  spending?: HouseholdSpending
  rows: { plan: HomeRow; payday: HomeRow; amex?: HomeRow }
  /** The sections' model (docs/sections-build-plan.md §2): read by Spending, Payday and Plan, never recomputed there (K1). */
  pots: PotLine[]
  amex?: AmexState
  payday: PaydayState
  plan: PlanState
}

/** A dated task joins the status this many days before it's due (S2). */
export const TASK_DUE_DAYS = 7
/** Due this soon (or overdue) is urgent: amber, ranked up, and in the badge (D9). */
export const URGENT_DAYS = 3
/** "How <Month> went ›" shows this many days after Close (D6). */
export const WENT_DAYS = 7
/** A paid bill stays on the Amex row this many days after its Pay tick. */
export const PAID_LINE_DAYS = 7

type Options = {
  /** "Groceries · Monzo Joint": pages name destinations; the domain falls back to the pot's or account's name. */
  nameDestination?: (destination: BudgetDestination) => string
  nameAccount?: (accountId: string) => string
}

const pounds = (pence: number) => formatGBP(pence / 100)
const monthName = (month: string) => formatMonth(month).split(' ')[0]!
const plural = (count: number, word: string) => `${count} ${count === 1 ? word : `${word}s`}`
const lowerFirst = (text: string) => text ? `${text[0]!.toLowerCase()}${text.slice(1)}` : text
const sum = <T>(rows: readonly T[], pick: (row: T) => number) => rows.reduce((total, row) => total + pick(row), 0)
const EITHER: Owner = { kind: 'either' }
const personOwner = (personId: string): Owner => ({ kind: 'person', personId })

/** "today", "tomorrow", "Sat 19 Dec". */
const dueWhen = (date: string, today: string) => date === today ? 'today' : date === addDays(today, 1) ? 'tomorrow' : dayDate(date)

// ——— Now (§2.2) ———

/** Every one of the month's payday steps is ticked (and there are some). */
export function monthFunded(document: Pick<BudgetDocument, 'budget' | 'household' | 'ticks'>, month: string): boolean {
  const { plans } = monthPaydayPlans(document, month)
  const ticks = document.ticks?.[month]
  const rows = [...plans.people.map(plan => personProgress(plan, ticks)), householdProgress(plans, ticks)]
  const total = sum(rows, row => row.total)
  return total > 0 && sum(rows, row => row.done) === total
}

/** The month whose money is in: the next month once all of its payday steps are ticked, else the calendar month. */
export function nowMonth(document: Pick<BudgetDocument, 'budget' | 'household' | 'ticks'>, today: string): string {
  const next = shiftMonth(monthOf(today), 1)
  return monthFunded(document, next) ? next : monthOf(today)
}

// ——— The Amex sentence (§1.5, §2.5) ———

/**
 * One bill as one sum, naming only the parts that aren't £0: "£1,250.00 = £1,020.00 in the Amex pot + £180.00 to move +
 * £50.00 waiting", or "£1,250.00, all in the Amex pot". Once the bill has closed with nothing to move or sort, what's
 * waiting or expected back is what the buffer covers at Pay. The parts always add up to the bill.
 */
export function billSentence(bill: Pick<BillSum, 'open' | 'billPence' | 'inPotPence' | 'toMovePence' | 'toSortPence' | 'waitingPence' | 'expectingBackPence'>, potName = 'the Amex pot'): string {
  const fronted = !bill.open && bill.toMovePence === 0 && bill.toSortPence === 0
  const parts: Array<[number, string]> = fronted
    ? [[bill.inPotPence, `in ${potName}`], [bill.waitingPence + bill.expectingBackPence, 'the buffer covers at Pay']]
    : [[bill.inPotPence, `in ${potName}`], [bill.toMovePence, 'to move'], [bill.toSortPence, 'to sort'], [bill.waitingPence, 'waiting'], [bill.expectingBackPence, 'expecting back']]
  const shown = parts.filter(([pence]) => pence !== 0)
  if (!shown.length) return bill.billPence === 0 ? 'nothing yet' : pounds(bill.billPence)
  if (shown.length === 1 && shown[0]![1] === `in ${potName}` && shown[0]![0] === bill.billPence) return `${pounds(bill.billPence)}, all in ${potName}`
  return `${pounds(bill.billPence)} = ${shown.map(([pence, label], index) => `${index && pence < 0 ? '− ' : index ? '+ ' : ''}${pounds(index ? Math.abs(pence) : pence)} ${label}`).join(' ')}`
}

/** The month Home's Plan row shows, which Plan opens at: the month starting (its window), else now. */
export function planRowMonth(document: BudgetDocument, today: string, now = nowMonth(document, today)): string {
  return monthStartWindows(document, today).find(row => resolveBudget(document.budget, row.month).items.length > 0)?.month ?? now
}

// ——— The badge (§2.6) ———

/** The nav badge: tasks for this person (or Either of you) that are undated or due within 3 days. `both`: every one. */
export function homeBadge(state: Pick<HouseholdState, 'tasks'>, person: string, today: string): number {
  return state.tasks.filter(task => (person === 'both' || task.owner.kind === 'either' || task.owner.personId === person) && (!task.due || daysBetween(today, task.due) <= URGENT_DAYS)).length
}

// ——— The state ———

export function householdState(document: BudgetDocument, today: string = localDate(), person = 'both', options: Options = {}): HouseholdState {
  const adults = document.household.adults
  const name = (personId: string) => personId === HOUSEHOLD ? 'Either of you' : adults.find(row => row.id === personId)?.name ?? 'Someone'
  const possessive = (personId: string) => person === personId ? 'your' : `${name(personId)}’s`
  const potNamed = (potId: string) => document.budget.pots.find(pot => pot.id === potId)?.name ?? 'Pot'
  const nameDestination = options.nameDestination ?? ((destination: BudgetDestination) => destination.kind === 'pot' ? potNamed(destination.potId) : document.budget.accounts.find(account => account.id === destination.accountId)?.name ?? 'Account')
  const nameAccount = options.nameAccount ?? ((accountId: string) => document.budget.accounts.find(account => account.id === accountId)?.name ?? 'Account')
  const shortName = (destination: BudgetDestination) => nameDestination(destination).split(' · ')[0]!

  const calendar = monthOf(today)
  const month = nowMonth(document, today)
  const turnedEarly = month !== calendar
  const tracker = cardTracker(document)
  const flow = reviewFlow(document, today)
  const card = flow?.card
  const setAsidePot = card?.setAside ? potNamed(card.setAside.potId) : undefined
  const amexPot = setAsidePot ? `the ${setAsidePot} pot` : 'the pot'
  const firstRun = !resolveBudget(document.budget, month).items.length
  const all: HouseholdTask[] = []
  const add = (task: Omit<HouseholdTask, 'next'> & { next?: string }) => all.push({ ...task, next: task.next ?? defaultNext(task, today) })

  if (firstRun) add({ key: `plan:${month}`, kind: 'plan', owner: EITHER, title: `Plan ${monthName(month)}`, meta: 'Add what the household pays for each month', action: `Plan ${monthName(month)}`, target: { view: 'plan', month } })

  // ——— The Amex review: its landing step, Bring in, Waiting ———
  const bringInTask = !!flow && !flow.bringIn.fresh
  const gap = card?.setAside ? setAsideCheck(document, card.id, today) : null
  // Closed bills not paid yet, oldest first: what's still to move or sort before each is due.
  const closedBills = card ? unpaidClosedBills(document, card.id, today) : []
  const urgentBill = closedBills.find(bill => bill.fromPot && !bill.covered && daysBetween(today, bill.dueDate) <= TASK_DUE_DAYS)
  if (flow) {
    const review = reviewTask(flow, document, today, amexPot, gap?.gapPence ? true : false)
    if (review) add({ ...review, ...urgentBill && review.kind === 'review' ? { due: urgentBill.dueDate } : {} })
    if (bringInTask) {
      const when = lastBroughtIn(document, flow.card.id)
      add({ key: 'bring-in', kind: 'bring-in', owner: EITHER, title: `Bring in ${flow.card.name} transactions`, action: 'Bring in',
        meta: when ? `Last brought in ${dayDate(when)}, ${plural(daysBetween(when, today), 'day')} ago` : 'Nothing brought in yet', target: { view: 'spending', section: 'sort', bringIn: true } })
    }
    for (const group of transactionsWaiting(document)) add(waitingTask(group, flow.card.name, today))
  }

  // ——— Bills: the final export, Pay, the buffer back, the Amex pot's gap ———
  for (const bill of closedBills) {
    const key = bill.statementKey
    const target: HomeTarget = { view: 'spending', section: 'statements', statementKey: key }
    const billName = `${monthName(bill.closeDate.slice(0, 7))} bill`
    if (!bill.complete) add({ key: `final:${key}`, kind: 'final-export', owner: EITHER, title: `Bring in the final ${monthName(bill.closeDate.slice(0, 7))} export`, action: 'Bring in',
      meta: `Checks the ${billName} is all here · due ${dayDate(bill.dueDate)}`, due: bill.dueDate, target })
    const soon = daysBetween(today, bill.dueDate) <= TASK_DUE_DAYS
    const first = bill.toMovePence > 0 ? `${pounds(bill.toMovePence)} to move first` : bill.toSort ? `${plural(bill.toSort, 'transaction')} to sort first` : bill.fromPot ? `${pounds(bill.billPence)} from ${amexPot}` : pounds(bill.billPence)
    // Pay joins once the bill is ready to pay; it enters the status within 7 days of its due date (S2).
    if (bill.ready || soon) add({ key: `pay:${key}`, kind: 'pay-bill', owner: EITHER, title: `Pay the ${billName}`, action: 'Open',
      meta: [first, `due ${dueWhen(bill.dueDate, today)}${bill.dueDate === addDays(today, 1) ? `, ${dayDate(bill.dueDate)}` : ''}`].join(' · '), due: bill.dueDate, target })
  }
  if (card) for (const owed of frontsOwed(document, today)) if (owed.front.cardId === card.id && owed.toMove.length) {
    const billName = `${monthName(owed.front.statementKey.slice(-10, -3))} bill`
    // The buffer covered them at Pay, unless the bill chose another pot to cover them from: that's who gets paid back.
    const source = sameDestination(owed.front.source, bufferSource(card)) ? 'the buffer' : shortName(owed.front.source)
    add({ key: `pay-back:${owed.front.statementKey}`, kind: 'pay-back', owner: EITHER, title: `Pay ${source} back`, action: 'Pay it back', meta: `${pounds(owed.toMovePence)} · for the ${billName}`, target: { view: 'spending', section: 'sort' } })
  }
  if (card?.setAside && gap?.gapPence) {
    add({ key: `gap:${card.id}`, kind: 'amex-gap', owner: EITHER, action: 'Open',
      title: gap.gapPence > 0 ? `Move ${pounds(gap.gapPence)} extra out of ${amexPot}` : `${capitalFirst(amexPot)} is ${pounds(-gap.gapPence)} short`,
      meta: [gap.gapPence > 0 ? 'More than its bills need' : 'Less than its bills need', gap.checkedAt ? `checked ${dayDate(localDate(new Date(gap.checkedAt)))}` : ''].filter(Boolean).join(' · '),
      target: { view: 'month', month: calendar, potId: card.setAside.potId } })
  }

  // ——— The month start: the plan, pay dates, payday, pots ———
  const window = monthStartWindows(document, today).find(row => resolveBudget(document.budget, row.month).items.length > 0)
  if (window) {
    const check = planCheckState(document, window.month)
    if (check.state !== 'checked') {
      const changes = planChanges(document, shiftMonth(window.month, -1), window.month)
      const count = changes.items.length + changes.income.length
      const renewing = planRenewals(document, window.month).filter(row => !row.answered)
      const balance = changes.balance.afterPence
      const arrives = moneyArrivesDates(document, window.month)[0]
      add({ key: `check-plan:${window.month}`, kind: 'check-plan', owner: EITHER, title: `Check ${monthName(window.month)}’s plan`, action: `Check ${monthName(window.month)}`,
        meta: [check.state === 'changed' ? 'Changed since you checked' : count ? `${plural(count, 'change')} since ${monthName(shiftMonth(window.month, -1))}` : `No changes since ${monthName(shiftMonth(window.month, -1))}`,
          ...renewing.map(row => `${row.name} renews ${shortDate(row.date)}`), balance < 0 ? `${pounds(-balance)} over` : ''].filter(Boolean).join(' · '),
        ...arrives ? { due: arrives } : {}, target: { view: 'plan', month: window.month, whatsChanged: true } })
    }
    const missing = missingPayday(document)
    if (missing.length) add({ key: 'set-pay-dates', kind: 'set-pay-dates', owner: EITHER, title: 'Set when your pay lands', action: 'Set pay dates',
      meta: missing.map(personId => `${name(personId)}’s salary has no payday`).join(' · '), target: { view: 'settings', section: 'income' } })
  }

  // ——— Payday: each person's sends, then the joint moves, then checking pots ———
  // Once the next month is funded (turned early), this month's payday is behind us.
  const paydayMonths = [calendar, shiftMonth(calendar, 1)].filter(row => row >= month)
  for (const target of paydayMonths) paydayTasks(document, target, today, person, { possessive, nameAccount, potNamed, add })
  const fundedMonth = [...paydayMonths].reverse().find(row => monthFunded(document, row))
  if (fundedMonth) {
    const startWindow = monthStartWindows(document, today).some(row => row.month === fundedMonth) || fundedMonth === shiftMonth(calendar, 1)
    const matched = potsMatched(document, fundedMonth, today)
    if (startWindow && !matched.allMatch && matched.pots.length) {
      const since = matched.pots.filter(pot => pot.sincePayday).length
      const off = matched.pots.filter(pot => pot.state === 'short' || pot.state === 'extra').map(pot => `${potNamed(pot.potId)} looks off`)
      add({ key: `check-pots:${fundedMonth}`, kind: 'check-pots', owner: EITHER, title: 'Check pots against Monzo', action: 'Check balances',
        meta: [`${since} of ${matched.pots.length} checked since payday`, ...off].join(' · '), target: { view: 'month', month: fundedMonth, checkBalances: true } })
    }
  }

  // ——— Close: from the 3rd day after a month ends, once late spending is in ———
  if (card) for (const closing of closableMonths(document, today)) {
    const plan = closeMonthPlan(document, closing, today)
    if (!plan || plan.closedAt) continue
    const from = addDays(lastDayOf(closing), LATE_POSTING_DAYS)
    const over = plan.overspends.length === 1 ? `${potNamed(plan.overspends[0]!.potId)} ${pounds(plan.overspends[0]!.overPence)} over to cover` : plan.overspends.length ? `${plural(plan.overspends.length, 'pot')} over to cover` : 'Nothing over'
    const waiting = plan.readiness.waiting ? `${plan.readiness.waiting} waiting will count once sorted` : ''
    const task = { key: `close:${closing}`, kind: 'close' as const, owner: EITHER, title: `Close ${monthName(closing)}`, action: `Close ${monthName(closing)}`, meta: [over, waiting].filter(Boolean).join(' · '), target: { view: 'month' as const, month: closing, close: true } }
    if (plan.readiness.canClose) add(task)
    else if (today < from) add({ ...task, availableFrom: from })
  }

  // ——— Renewals: in their reminder window, unanswered ———
  const paidBy = (bill: { paidBy: 'direct-debit' | 'card'; cardId?: string }, tracked: boolean) => bill.paidBy === 'direct-debit' ? 'Direct debit' : tracked ? `Card · ${tracker.cards.find(row => row.id === bill.cardId)?.name ?? 'card'}` : 'Card'
  for (const row of renewalsInView(document, today)) {
    if (row.answered) continue
    add({ key: `renewal:${row.item.id}:${row.date}`, kind: 'renewal', owner: EITHER, title: `Has ${row.item.name}’s price changed?`, action: 'Same price',
      meta: [`${row.late ? 'Renewed' : 'Renews'} ${shortDate(row.date)}`, `${pounds(row.item.entryAmountPence)} a year`, paidBy(row.bill, row.tracked)].join(' · '),
      due: row.date, next: `check ${row.item.name}’s price by ${dayDate(row.date)}`, target: { view: 'renewal', itemId: row.item.id, date: row.date } })
  }

  // ——— Accounts that need review: their payday steps wait until they're fixed ———
  const { plans: nowPlans } = monthPaydayPlans(document, month)
  if (nowPlans.needsReview.length) {
    const count = nowPlans.needsReview.length
    add({ key: 'review-accounts', kind: 'review-accounts', owner: EITHER, title: `${plural(count, 'account')} ${count === 1 ? 'needs' : 'need'} review`, action: 'Review',
      meta: nowPlans.needsReview.map(row => nameAccount(row.accountId)).join(' · '), target: { view: 'month', month } })
  }

  // ——— Spending (§1.4), and the one over that is a task: the buffer can't cover it ———
  const spending = !firstRun && card ? spendingFor(document, month, today, turnedEarly, bringInTask, flow!, shortName) : undefined
  if (spending && !turnedEarly) for (const pot of spending.pots) if (pot.figure.kind === 'over') {
    const buffer = bufferCovers(document, month, pot.potId, today)
    if (buffer?.covers === false) add({ key: `buffer-short:${pot.potId}`, kind: 'buffer-short', owner: EITHER, title: `${pot.name} is ${pounds(pot.figure.pence)} over and the buffer is ${pounds(buffer.shortPence ?? 0)} short`,
      action: 'Open', meta: 'The rest comes from another pot or next month', target: { view: 'month', month, potId: pot.potId } })
  }

  // ——— Rank (§2.3) ———
  const inStatus = (task: HouseholdTask) => (!task.availableFrom || task.availableFrom <= today) && (!task.due || daysBetween(today, task.due) <= TASK_DUE_DAYS)
  const tasks = all.filter(inStatus).sort(rankOrder(today, person))
  const upcoming = all.filter(task => !inStatus(task)).sort((a, b) => upcomingDate(a).localeCompare(upcomingDate(b)) || TABLE.indexOf(a.kind) - TABLE.indexOf(b.kind))

  // ——— Status (§2.4) ———
  const status: HouseholdStatus = { upToDate: tasks.length === 0, count: tasks.length }
  const urgency = urgencyOf(tasks, today, person, name)
  if (urgency) status.urgency = urgency
  if (!tasks.length && upcoming[0]) status.next = `Next: ${upcoming[0].next}`

  const rows = {
    plan: planRow(document, month, today),
    payday: paydayRow(document, month, today, name),
    ...card?.setAside ? { amex: amexRow(document, today, amexPot) } : {},
  }
  // The sections' model is worked out when a section first reads it, so Home and the nav badge don't pay for it.
  const state = { month, turnedEarly, tasks, upcoming, status, ...spending ? { spending } : {}, rows } as HouseholdState
  return Object.defineProperties(state, {
    pots: lazy(() => potLines(document, month, today)),
    amex: lazy(() => amexState(document, today, tasks)),
    payday: lazy(() => paydayState(document, today, person)),
    plan: lazy(() => planState(document, planRowMonth(document, today, month), today)),
  })
}

/** A property worked out on first read, then kept. */
function lazy<T>(make: () => T): PropertyDescriptor {
  let value: { v: T } | undefined
  return { enumerable: false, get: () => (value ??= { v: make() }).v }
}

// ——— Tasks ———

/** The table's order (§2.3): the last tie-break. */
const TABLE: readonly TaskKind[] = ['plan', 'review', 'bring-in', 'questions', 'discuss', 'final-export', 'pay-bill', 'pay-back', 'amex-gap', 'buffer-short', 'check-plan', 'set-pay-dates', 'send', 'joint-moves', 'check-pots', 'close', 'renewal', 'review-accounts']

const upcomingDate = (task: HouseholdTask) => task.availableFrom && (!task.due || task.availableFrom > task.due) ? task.availableFrom : task.due ?? task.availableFrom ?? '9999-12-31'

function defaultNext(task: Pick<HouseholdTask, 'title' | 'due' | 'availableFrom'>, today: string) {
  const title = lowerFirst(task.title)
  if (task.availableFrom && task.availableFrom > today) return `${title} on ${dayDate(task.availableFrom)}`
  return task.due ? `${title} by ${dayDate(task.due)}` : title
}

/**
 * Overdue first; then due within 3 days; then what unblocks someone else (sends others wait for, then questions); then due
 * within 7 days, by date; then undated. Ties: the device person's own, then Either of you, then others, then the table.
 */
function rankOrder(today: string, person: string) {
  const band = (task: HouseholdTask) => {
    if (task.due && task.due < today) return 0
    if (task.due && daysBetween(today, task.due) <= URGENT_DAYS) return 1
    if (task.kind === 'send' && task.unblocks) return 2
    if (task.kind === 'questions') return 3
    if (task.due) return 4
    return 5
  }
  const owner = (task: HouseholdTask) => task.owner.kind === 'person' && task.owner.personId === person ? 0 : task.owner.kind === 'either' ? 1 : 2
  return (a: HouseholdTask, b: HouseholdTask) => band(a) - band(b) || (band(a) !== 2 && band(a) !== 3 && band(a) !== 5 ? (a.due ?? '').localeCompare(b.due ?? '') : 0)
    || owner(a) - owner(b) || TABLE.indexOf(a.kind) - TABLE.indexOf(b.kind) || a.key.localeCompare(b.key)
}

/** Payday work: due when the pay lands. */
const PAYDAY_KINDS = new Set<TaskKind>(['send', 'joint-moves', 'check-plan'])

function urgencyOf(tasks: readonly HouseholdTask[], today: string, person: string, name: (personId: string) => string): Urgency | undefined {
  const overdue = tasks.filter(task => task.due && task.due < today)
  if (overdue.length) return { text: `${overdue.length} overdue`, tone: 'warning' }
  const soon = tasks.filter(task => task.due && daysBetween(today, task.due) <= URGENT_DAYS)
  // On payday the sends, the joint moves and the plan check are due because the pay has landed: say that (§3, example 3).
  const send = tasks.find(task => task.kind === 'send' && task.owner.kind === 'person' && task.due && task.due <= today)
  if (send && soon.every(task => PAYDAY_KINDS.has(task.kind))) {
    const personId = (send.owner as { personId: string }).personId
    return { text: personId === person ? 'Your pay has landed' : `${name(personId)}’s pay has landed`, tone: 'warning' }
  }
  if (soon.length) {
    const dates = [...new Set(soon.map(task => task.due!))]
    const days = daysBetween(today, dates[0]!)
    const when = days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`
    return { text: dates.length > 1 ? `${soon.length} due within ${URGENT_DAYS} days` : `${soon.length === 2 ? 'Both' : soon.length} due ${when}`, tone: 'warning' }
  }
  if (tasks.some(task => task.kind === 'bring-in')) return { text: 'Spending may be behind', tone: 'neutral' }
  return undefined
}

/** The last bring-in or "up to date" tick, as a local day. */
function lastBroughtIn(document: Pick<BudgetDocument, 'card'>, cardId: string): string | undefined {
  const tracker = cardTracker(document)
  const at = [lastImport(tracker, cardId)?.at, tracker.upToDate?.[cardId]].filter((value): value is string => !!value).sort().at(-1)
  return at ? localDate(new Date(at)) : undefined
}

/** The review's landing step as one task (§2.3, review). Pay-backs and the pot's gap are their own tasks. */
function reviewTask(flow: ReviewFlow, document: BudgetDocument, today: string, amexPot: string, gapTask: boolean): Omit<HouseholdTask, 'next'> | undefined {
  const work = flow.steps.some(step => step.id !== 'bring-in' && step.id !== 'waiting' && step.state !== 'done')
  if (!work) return undefined
  const base = { key: 'review', kind: 'review' as const, owner: EITHER, target: { view: 'spending' as const, section: 'sort' as const } }
  // Bring in is its own task, and Waiting is the questions: land on the first step with work after them.
  const landing = flow.steps.find(step => step.id !== 'bring-in' && step.id !== 'waiting' && step.state !== 'done')?.id
  if (landing === 'refunds') {
    const count = flow.refunds.toCheck.length + flow.refunds.toCancel.length + flow.refunds.toSort.length
    return { ...base, title: `Check ${plural(count, 'refund')}`, action: 'Review', meta: [flow.refunds.toSort.length + flow.refunds.toCancel.length ? `${flow.refunds.toSort.length + flow.refunds.toCancel.length} to sort` : '', flow.refunds.toCheck.length ? `${flow.refunds.toCheck.length} to check` : ''].filter(Boolean).join(', ') }
  }
  if (landing === 'sort') {
    const toSort = flow.sort.toSort.length, toCheck = flow.sort.toCheck.length
    const counts = [toSort ? `${toSort} to sort` : '', toCheck ? `${toCheck} to check` : ''].filter(Boolean).join(', ')
    const added = flow.bringIn.importedToday ? flow.bringIn.last?.added ?? 0 : 0
    return { ...base, title: flow.bringIn.importedToday ? 'Review today’s transactions' : `Review ${plural(toSort + toCheck, `${flow.card.name} transaction`)}`, action: 'Review', meta: [added ? `${added} new` : '', counts].filter(Boolean).join(' · ') }
  }
  if (landing === 'set-aside') {
    const rows = (flow.setAside?.rows ?? []).filter(row => !row.front)
    if (!rows.length) return undefined
    const pence = sum(rows, row => row.pence)
    return { ...base, title: pence < 0 ? `Move ${pounds(-pence)} back out of ${amexPot}` : `Move ${pounds(pence)} into ${amexPot}`, action: 'Move it', meta: `${plural(rows.length, 'transaction')} sorted since the last move` }
  }
  if (landing === 'check-pot') {
    if (gapTask) return undefined
    const check = flow.card.setAside ? setAsideCheck(document, flow.card.id, today) : null
    return { ...base, title: `Check ${amexPot}`, action: 'Check it', meta: check?.checkedAt ? `Last checked ${dayDate(localDate(new Date(check.checkedAt)))} · moved since` : 'Not checked against Monzo yet' }
  }
  return undefined
}

/** A waiting group: "Answer 2 Amex questions" for its person, or "Talk through 2 Amex rows" for Either of you. */
function waitingTask(group: WaitingGroup, cardName: string, today: string): Omit<HouseholdTask, 'next'> {
  const oldest = group.rows.reduce((min, row) => row.waiting!.at < min ? row.waiting!.at : min, group.rows[0]!.waiting!.at)
  const since = localDate(new Date(oldest))
  const meta = `${pounds(group.totalPence)} · waiting since ${since === today ? 'today' : dayDate(since)}`
  const target: HomeTarget = { view: 'go-through', on: group.on }
  if (group.on.kind === 'discuss') return { key: `discuss:${group.key}`, kind: 'discuss', owner: EITHER, title: `Talk through ${plural(group.rows.length, `${cardName} row`)}`, action: 'Go through them', meta, target }
  return { key: `questions:${group.key}`, kind: 'questions', owner: personOwner(group.on.personId), title: `Answer ${plural(group.rows.length, `${cardName} question`)}`, action: 'Answer them', meta, target }
}

type ClosedBill = { statementKey: string; closeDate: string; dueDate: string; complete: boolean; ready: boolean; billPence: number; toMovePence: number; toSort: number; covered: boolean; fromPot: boolean }

/**
 * The card's closed bills that aren't paid yet, oldest first, with their due dates and whether they can be paid. A bill
 * paid from the Amex pot reads its sum (`billSum`): covered once nothing is left to move or sort. A statement that
 * settles once reads its summary.
 */
function unpaidClosedBills(document: BudgetDocument, cardId: string, today: string): ClosedBill[] {
  const tracker = cardTracker(document)
  const keys = new Set([...tracker.transactions.filter(row => row.cardId === cardId).map(row => row.statementKey), ...Object.keys(tracker.statements).filter(key => tracker.statements[key]!.cardId === cardId)])
  return [...keys].sort().flatMap(key => {
    const summary = statementSummary(document, key, today)
    if (!summary || summary.open || summary.settled || summary.transactions === 0) return []
    const bill = billSum(document, key, today)
    if (bill?.paid) return []
    const base = { statementKey: key, closeDate: summary.closeDate, dueDate: summary.dueDate, complete: summary.complete, ready: summary.ready }
    return [bill
      ? { ...base, billPence: bill.billPence, toMovePence: bill.toMovePence, toSort: bill.toSort, covered: bill.toMovePence === 0 && bill.toSortPence === 0, fromPot: true }
      : { ...base, billPence: summary.totalPence, toMovePence: 0, toSort: summary.toSort, covered: summary.toSort === 0 && summary.waiting === 0, fromPot: false }]
  })
}

function missingPayday(document: BudgetDocument): string[] {
  const adults = new Set(document.household.adults.map(person => person.id))
  return [...new Set(document.budget.incomeSources.filter(source => source.type === 'employment' && adults.has(source.personId) && !source.payday).map(source => source.personId))]
}

type PaydayHelpers = {
  possessive: (personId: string) => string
  nameAccount: (accountId: string) => string
  potNamed: (potId: string) => string
  add: (task: Omit<HouseholdTask, 'next'> & { next?: string }) => void
}

/**
 * A month's payday as tasks: each person's sends once their pay has landed (or they've started), with Next before; then
 * Either of you's joint moves once one of them isn't waiting. Nothing once the month is all ticked.
 */
function paydayTasks(document: BudgetDocument, month: string, today: string, person: string, { possessive, nameAccount, potNamed, add }: PaydayHelpers) {
  const { plans, transfers } = monthPaydayPlans(document, month)
  const ticks = document.ticks?.[month]
  const steps = paydaySteps(plans)
  if (!steps.length || monthFunded(document, month)) return
  const arrivals = paydayArrivals(document, transfers, month, today)
  const lands = (personId: string): Arrival | undefined => arrivals.find(row => row.personId === personId)
  const open = (step: (typeof steps)[number]) => stepStatus(ticks, step.key, step.amountPence).state !== 'done'
  const waitedOn = new Set(steps.filter(step => open(step) && waitingOn(step, ticks).length).flatMap(step => waitingOn(step, ticks)))
  const target: HomeTarget = { view: 'payday', month }
  for (const plan of plans.people) {
    const mine = steps.filter(step => step.personId === plan.personId)
    const left = mine.filter(open)
    if (!left.length) continue
    const arrival = lands(plan.personId)
    const started = mine.some(step => !!ticks?.[step.key])
    // Before the next month's pay lands, nobody's asked to send it.
    if (!arrival && !started && month !== monthOf(today)) continue
    const own = person === plan.personId
    const next = nextStep(steps, ticks, { personId: plan.personId })
    const label = (step: (typeof steps)[number]) => step.kind === 'fund' ? `Send to ${nameAccount(step.accountId)}` : `Move to ${potNamed(step.potId!)}`
    const done = mine.length - left.length
    // Every remaining step is named, the send to the other person too (sections plan §2.7, rule 7).
    const after = next ? left.filter(step => step.key !== next.key) : []
    const title = own && next ? `${label(next)} · ${pounds(next.amountPence)}` : `Send ${monthName(month)}’s money`
    const meta = own && next
      ? [`${done + 1} of ${plural(mine.length, `${monthName(month)} step`)}`, after.length ? `then ${after.length} more: ${after.map(step => `${step.kind === 'fund' ? nameAccount(step.accountId) : `your ${potNamed(step.potId!)}`} ${pounds(step.amountPence)}`).join(' · ')}` : ''].filter(Boolean).join(' · ')
      : `${plural(left.length, 'step')} · ${pounds(sum(left, step => step.amountPence))}`
    const task = {
      key: `send:${month}:${plan.personId}`, kind: 'send' as const, owner: personOwner(plan.personId), title, meta, action: 'Open payday', target,
      ...arrival ? { due: arrival.date } : {}, ...left.some(step => waitedOn.has(step.key)) ? { unblocks: true } : {},
      ...next ? { step: { month, key: next.key, personId: plan.personId, amountPence: next.amountPence } } : {},
    }
    if (arrival && !arrival.landed && !started) add({ ...task, availableFrom: arrival.date, next: `${possessive(plan.personId)} ${monthName(month)} sends, when ${possessive(plan.personId)} pay lands ${dayDate(arrival.date)}` })
    else add(task)
  }
  const joint = steps.filter(step => step.personId === HOUSEHOLD && open(step))
  if (joint.length && joint.some(step => !waitingOn(step, ticks).length)) {
    const landing = arrivals.map(row => row.date).sort().at(-1)
    add({ key: `joint:${month}`, kind: 'joint-moves', owner: EITHER, title: `Move ${monthName(month)}’s money into the joint pots`, action: 'Open payday',
      meta: `${plural(joint.length, 'move')} · ${pounds(sum(joint, step => step.amountPence))}`, ...landing ? { due: landing } : {}, target })
  }
}

/** Months that can be closed, or will be soon: the months before this one with card spend or a record, not closed. */
function closableMonths(document: BudgetDocument, today: string): string[] {
  const tracker = cardTracker(document)
  const current = monthOf(today)
  const months = new Set([...tracker.transactions.filter(row => row.kind !== 'payment').map(row => monthOf(row.date)), ...Object.keys(tracker.months)])
  return [...months].filter(month => month < current && !tracker.months[month]?.closedAt).sort()
}

const capitalFirst = (text: string) => text ? `${text[0]!.toUpperCase()}${text.slice(1)}` : text

// ——— Spending (§1.4) ———

function spendingFor(document: BudgetDocument, month: string, today: string, turnedEarly: boolean, stale: boolean, flow: ReviewFlow, shortName: (destination: BudgetDestination) => string): HouseholdSpending | undefined {
  const figures = monthSpending(document, month, today)
  const tracked = figures.rows.filter(row => row.kind === 'tracked' && row.destination.kind === 'pot' && (turnedEarly ? row.plannedPence > 0 : ['over', 'ahead', 'on-track', 'left'].includes(row.status)))
  if (!tracked.length) return undefined
  const through = flow.bringIn.through
  const when = lastBroughtIn(document, flow.card.id)
  const lastWord = when ? when === today ? 'today' : when === addDays(today, -1) ? 'yesterday' : dayDate(when) : undefined
  const fresh = stale
    ? { text: through ? `Only up to ${dayDate(through)} · may be behind` : `${flow.card.name} not brought in yet`, stale: true }
    : { text: [lastWord ? `${flow.card.name} brought in ${lastWord}` : `${flow.card.name} not brought in yet`, through ? `up to date to ${dayDate(through)}` : ''].filter(Boolean).join(' · '), stale: false }
  const days = daysInMonth(month)
  const previous = turnedEarly ? monthSpending(document, shiftMonth(month, -1), today) : undefined
  let past: ReturnType<typeof monthSpending> | undefined
  const pastFigures = (day: string) => (past ??= monthSpending(document, month, day))
  const pots: SpendingPot[] = tracked.map(row => {
    const potId = (row.destination as { potId: string }).potId
    const name = shortName(row.destination)
    if (turnedEarly) {
      const carried = previous?.rows.find(item => item.key === row.key)?.leftPence ?? 0
      const from = monthName(shiftMonth(month, -1))
      return { potId, name, figure: { pence: row.plannedPence, kind: 'overlap', }, spentPence: 0, plannedPence: row.plannedPence, markerShare: 0, tone: 'on-track',
        guidance: [`for ${monthName(month)}, from ${dayDate(firstDayOf(month))}`, carried > 0 ? `+ ${pounds(carried)} left from ${from}` : carried < 0 ? `${from} ${pounds(-carried)} over` : ''].filter(Boolean).join(' · '),
        ...carried > 0 ? { carriedFromPence: carried } : {} }
    }
    // Stale: say how it looked on the day it was last known to be right, by that day's pace.
    const then = stale && through && monthOf(through) === month ? pastFigures(through)?.rows.find(item => item.key === row.key) : undefined
    return spendingPot(document, row, potId, name, month, today, days, stale, through, then?.status)
  })
  const closed = cardTracker(document).months[shiftMonth(month, -1)]?.closedAt
  const went = closed && daysBetween(localDate(new Date(closed)), today) <= WENT_DAYS ? { month: shiftMonth(month, -1), text: `How ${monthName(shiftMonth(month, -1))} went` } : undefined
  return { month, fresh, pots, ...went ? { went } : {} }
}

function spendingPot(document: BudgetDocument, row: DestinationSpending, potId: string, name: string, month: string, today: string, days: number, stale: boolean, through: string | undefined, statusThen?: DestinationSpending['status']): SpendingPot {
  const spentPence = row.plannedPence - row.leftPence
  const base = { potId, name, spentPence, plannedPence: row.plannedPence }
  if (row.leftPence < 0) {
    const buffer = bufferCovers(document, month, potId, today)
    const closes = `when ${monthName(month)} closes`
    const covered = !buffer ? `Over · covered ${closes}` : buffer.covers === false ? `Over · the buffer is ${pounds(buffer.shortPence ?? 0)} short of covering it` : buffer.covers ? `Over · the buffer covers it ${closes}` : 'Over · the buffer isn’t checked yet'
    return { ...base, figure: { pence: -row.leftPence, kind: 'over' }, markerShare: share(month, today, days, stale, through), tone: 'over', guidance: covered, ...stale && through ? { through } : {} }
  }
  const weeklyPence = weeklyPace(row.leftPence, month, today)
  const weekly = weeklyPence !== undefined ? `about ${pounds(weeklyPence).replace(/\.00$/, '')} a week` : ''
  const ahead = row.status === 'ahead'
  const guidance = stale && through ? `Looked ${(statusThen ?? row.status) === 'ahead' ? 'ahead of pace' : 'on track'} on ${dayDate(through)}`
    : ahead ? ['Ahead of pace', weekly ? `${weekly} keeps it on plan` : ''].filter(Boolean).join(' · ')
    : row.status === 'on-track' ? ['On track', weekly].filter(Boolean).join(' · ') : capitalFirst(weekly) || `${pounds(row.leftPence)} left`
  return { ...base, figure: { pence: row.leftPence, kind: 'left' }, markerShare: share(month, today, days, stale, through), tone: stale ? 'stale' : ahead ? 'ahead' : 'on-track', guidance, ...weeklyPence !== undefined ? { weeklyPence } : {}, ...stale && through ? { through } : {} }
}

/** Today's share of the month, or the newest transaction's when stale. */
function share(month: string, today: string, days: number, stale: boolean, through: string | undefined) {
  const day = stale && through ? through : today
  if (monthOf(day) < month) return 0
  if (monthOf(day) > month) return 1
  return Number(day.slice(8)) / days
}

// ——— The rows (§1.5) ———

const balanceText = (pence: number) => pence > 0 ? `${pounds(pence)} unassigned` : pence < 0 ? `${pounds(-pence)} over` : 'Balanced'

function planRow(document: BudgetDocument, now: string, today: string): HomeRow {
  const window = monthStartWindows(document, today).find(row => resolveBudget(document.budget, row.month).items.length > 0)
  const month = window?.month ?? now
  const target: HomeTarget = { view: 'plan', month }
  if (!resolveBudget(document.budget, month).items.length) return { state: 'warn', title: 'Plan', lines: [`Nothing planned for ${monthName(month)} yet`], short: `Nothing planned for ${monthName(month)}`, target }
  const check = planCheckState(document, month)
  const changes = planChanges(document, shiftMonth(month, -1), month)
  const balance = changes.balance.afterPence
  const over = balance < 0 && !monthFunded(document, month)
  const figure = over ? { figure: { text: `${pounds(-balance)} over`, tone: 'critical' as const } } : {}
  const overShort = `${monthName(month)} · ${pounds(-balance)} over`
  if (check.state === 'checked') return { state: over ? 'warn' : 'ok', title: 'Plan', lines: [`${monthName(month)} checked ${dayDate(localDate(new Date(check.at!)))}`, ...over ? [] : [balanceText(balance)]], short: over ? overShort : `${monthName(month)} checked`, ...figure, target }
  if (window) {
    const count = changes.items.length + changes.income.length
    const text = check.state === 'changed' ? 'Changed since you checked' : `${monthName(month)} · ${count ? `${plural(count, 'change')} since ${monthName(shiftMonth(month, -1))}` : 'no changes'} · not checked yet`
    return { state: 'warn', title: 'Plan', lines: [text, ...over ? [] : [balanceText(balance)]], short: check.state === 'changed' ? 'Changed since you checked' : `${monthName(month)} · not checked yet`, ...figure, target: { ...target, whatsChanged: true } }
  }
  return { state: over ? 'warn' : 'ok', title: 'Plan', lines: [`${monthName(month)} · ${over ? 'not funded yet' : balanceText(balance)}`], short: over ? overShort : `${monthName(month)} · ${balanceText(balance)}`, ...figure, target }
}

function paydayRow(document: BudgetDocument, now: string, today: string, name: (personId: string) => string): HomeRow {
  const next = shiftMonth(monthOf(today), 1)
  const { transfers: nextTransfers } = monthPaydayPlans(document, next)
  const nextStarted = paydayArrivals(document, nextTransfers, next, today).some(row => row.landed) || Object.keys(document.ticks?.[next] ?? {}).length > 0
  const month = next > now && nextStarted ? next : now
  const target: HomeTarget = { view: 'payday', month }
  const missing = missingPayday(document)
  if (missing.length) return { state: 'warn', title: 'Payday', lines: [`Set when your pay lands: ${missing.map(personId => `${name(personId)}’s salary has no payday`).join(' · ')}`], short: 'Set when your pay lands', target: { view: 'settings', section: 'income' } }
  const { plans, transfers } = monthPaydayPlans(document, month)
  const ticks = document.ticks?.[month]
  const progress = [...plans.people.map(plan => ({ personId: plan.personId, ...personProgress(plan, ticks) })), { personId: HOUSEHOLD, ...householdProgress(plans, ticks) }].filter(row => row.total > 0)
  const total = sum(progress, row => row.total), done = sum(progress, row => row.done)
  if (!total) return { state: 'wait', title: 'Payday', lines: [`${monthName(month)} · no payday steps`], short: `${monthName(month)} · no payday steps`, target }
  if (done === total) {
    const last = Object.values(ticks ?? {}).map(tick => tick.at).sort().at(-1)
    return { state: 'ok', title: 'Payday', lines: [`${monthName(month)} funded`, `All ${plural(total, 'step')} ticked${last ? ` ${dayDate(localDate(new Date(last)))}` : ''}`], short: `${monthName(month)} funded`, target }
  }
  const arrivals = paydayArrivals(document, transfers, month, today)
  const landed = arrivals.map((row, index) => {
    const who = `${name(row.personId)}’s${index === 0 ? ' pay' : ''}`
    return row.landed ? `${who} landed ${row.date === today ? 'today' : dayDate(row.date)}` : `${who} lands ${dayDate(row.date)}`
  }).join(' · ')
  const counts = done === 0 ? `${monthName(month)} · 0 of ${plural(total, 'step')}` : `${monthName(month)} · ${progress.map(row => `${name(row.personId)} ${row.done} of ${row.total}`).join(' · ')}`
  return { state: 'wait', title: 'Payday', lines: [counts, ...landed ? [landed] : []], short: `${monthName(month)} · ${done} of ${plural(total, 'step')}`, target }
}

function amexRow(document: BudgetDocument, today: string, amexPot: string): HomeRow {
  const card = potCard(document)!
  const potName = amexPot
  const bill = homeBill(document, today)
  const tracker = cardTracker(document)
  const lines: string[] = []
  let state: RowState = 'wait'
  let short = ''
  let target: HomeTarget = { view: 'spending', section: 'sort' }
  const openKey = statementKey(card.id, closeDateFor(today, card.closeDay))
  const openBill = bill && !bill.open ? billSum(document, openKey, today) : null
  const nameOf = (key: string) => `${monthName(key.slice(-10, -3))} bill`
  if (bill && !bill.open) {
    const summary = statementSummary(document, bill.statementKey, today)
    const due = summary?.dueDate
    const covered = bill.toMovePence === 0 && bill.toSortPence === 0
    const notIn = bill.toMovePence + bill.toSortPence
    const dueText = due ? `due ${dueWhen(due, today)}` : ''
    target = { view: 'spending', section: 'statements', statementKey: bill.statementKey }
    if (covered) { state = 'ok'; lines.push([`${nameOf(bill.statementKey)} covered`, dueText].filter(Boolean).join(' · ')); short = `${nameOf(bill.statementKey)} covered` }
    else {
      const soon = !!due && daysBetween(today, due) <= TASK_DUE_DAYS
      state = soon ? 'warn' : 'wait'
      lines.push([nameOf(bill.statementKey), `${pounds(notIn)} not in ${potName} yet`, dueText].filter(Boolean).join(' · '))
      short = [`${pounds(notIn)} to move`, dueText].filter(Boolean).join(' · ')
    }
    lines.push(billSentence(bill, potName))
  } else if (bill) {
    lines.push(`${nameOf(bill.statementKey)} so far · closes ${dayDate(bill.closeDate)}`)
    lines.push(billSentence(bill, potName))
    short = `${monthName(bill.closeDate.slice(0, 7))} so far ${pounds(bill.billPence)}`
  }
  if (openBill) lines.push(`${monthName(openKey.slice(-10, -3))} so far ${billSentence(openBill, potName)} · closes ${dayDate(openBill.closeDate)}`)
  // A bill paid in the last 7 days.
  const paid = Object.entries(tracker.statements).filter(([, record]) => record.cardId === card.id && record.ticks?.[SETTLE_PAY_KEY]).map(([key, record]) => ({ key, at: localDate(new Date(record.ticks![SETTLE_PAY_KEY]!.at)) }))
    .filter(row => daysBetween(row.at, today) <= PAID_LINE_DAYS && row.at <= today).sort((a, b) => b.at.localeCompare(a.at))[0]
  if (paid) lines.push(`${nameOf(paid.key)} paid ${dayDate(paid.at)}`)
  if (!lines.length) lines.push('Nothing on the card yet')
  return { state, title: card.name, lines, short: short || lines[0]!, target }
}
