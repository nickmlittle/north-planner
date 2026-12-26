import { bankMakesPlanStep, bankName, bankPays, closedPots, isClosed, isStaleExtra, isStaleStep, NO_POTS } from './bankMakes'
import type { BudgetDocument } from './budgetDocument'
import { billSum, homeBill, type BillSum } from './billSum'
import { cardLoop, lentToPaidBills, type CardLoop, type LentBill } from './cardLoop'
import { floatParts } from './payFloat'
import { monthSpending, type DestinationSpending, type PaceBasis } from './cardSpending'
import { paidOutside, statementSummary } from './cardStatements'
import { lastImport, transactionsWaiting, type WaitingGroup } from './cardSorting'
import { addDays, cardTracker, daysBetween, daysInMonth, firstDayOf, lastDayOf, localDate, monthOf, parseStatementKey, shiftMonth, type WaitingOn } from './cardTracker'
import type { NamedMove } from './bankMoveNames'
import { explainTask } from './moveWords'
import { jointWaitingOn, payerStates, whosePay } from './jointGate'
import { moneyArrivesDates, monthPaydayPlans } from './monthStages'
import { amexGap, checksFor, leftToCheck, potChecks } from './potChecks'
import { extraSteps, liveOn, payInNeeds } from './liveOn'
import { resolveBudget, type BudgetDestination } from './monthlyBudget'
import { paydayArrivals, type Arrival } from './paydayCard'
import { arrivalDate, payState } from './payConfirmation'
import { MAY_NEED_MOVING, movesAreStale } from './moves'
import { copyPenceOf, movesLeft, movesLeftText, nextStepOf, stepOpen, toMake, type MovesLeft } from './paydayFlow'
import { HOUSEHOLD } from './personTransfers'
import { potGroup } from './potKinds'
import { potSide } from './ownership'
import { withPotLeft, type PotLeft } from './potLeft'
import { weeklyPace } from './potSum'
import { priceRisesInView, type PriceRiseInView } from './priceReminders'
import { renewalsInView } from './recurringBills'
import { reviewFlow, type ReviewFlow } from './reviewFlow'
import { amexState, amexStatusLine, billRowText, makeFitTask, paydayMonth, paydayMonths as paydayModel, payCover, planAnswer, planState, potLines, spentOutside, stepsBehind, type AmexState, type PaydayState, type PaydayStepLine, type PlanState, type PotLine } from './sectionsModel'
import { setAsideCheck } from './setAsideCheck'
import { householdProgress, paydaySteps, personProgress, stepStatus } from './transferTicks'
import { dayDate, longDay } from '../formatting/date'
import { formatGBP } from '../formatting/money'
import { formatMonth } from '../formatting/month'

/**
 * Home's one answer: whether the household is up to date, the things to do (each
 * with an owner), Spending (the Tracked pots, with guidance), and the Plan, Payday and Amex rows. Pure, and it stores
 * nothing new: every task comes from a rule that already exists (`reviewFlow`, `transactionsWaiting`, `billSum`,
 * `paydayPlans`, `planState`, `renewalsInView`…). It never recomputes stage, settle, pace or
 * payday rules. Home, the nav badge and the Upload result read it.
 */

/** Where a task or row opens. Home opens the Renewal sheet and the go-through itself; the app opens the rest. */
export type HomeTarget =
  | { view: 'plan'; reviewPersonId?: string; editItemId?: string; month?: string; income?: boolean }
  | { view: 'month'; month: string; potId?: string; checkBalances?: boolean }
  | { view: 'spending'; section: 'sort' | 'statements'; statementKey?: string; bringIn?: boolean }
  | { view: 'settings'; section: 'accounts' }
  /** The Payday flow for a month. */
  | { view: 'payday'; month: string; person?: string }
  /** Home's own Renewal sheet for a yearly bill's renewal on `date`. */
  | { view: 'renewal'; itemId: string; date: string }
  /** Home's own sheet for a price going up in the month `rise`. */
  | { view: 'price-rise'; itemId: string; rise: string }
  /** Go through them, over Home: one waiting group's rows. */
  | { view: 'go-through'; on: WaitingOn }
  /** What a bank move was: `key` is the one asked about in Home's own sheet; without it, the list of them. */
  | { view: 'explain'; key?: string }

/** Where Home sends a task it doesn't open itself (it opens the renewal and price rise sheets and the go-through). */
export type AppHomeTarget = Exclude<HomeTarget, { view: 'renewal' } | { view: 'price-rise' } | { view: 'go-through' }>

export type Owner = { kind: 'person'; personId: string } | { kind: 'either' }
export type TaskKind = 'card-loop' | 'upload' | 'refunds' | 'questions' | 'discuss' | 'pay-bill' | 'send' | 'extra-moves' | 'joint-moves'
  | 'set-pay-dates' | 'confirm-pay' | 'make-fit' | 'review-accounts' | 'check-pots' | 'amex-gap' | 'renewal' | 'price-rise' | 'explain' | 'unlink-pots'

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
  /** A greyed row waiting on someone's pay to land ("Ben’s pay"): shown, never counted in the badge, the count, the urgency or the rest. */
  waitingFor?: string
  /** Who `waitingFor` is waiting on, so a Home can word it for whoever is reading. */
  waitingOn?: string[]
  /** A `joint-moves` task's open moves, for a card that words them itself. */
  moves?: MovesLeft
  /** A second line: what the bank says of a bill, or that it can't be asked. */
  note?: string
  /** How the card says it, where there's room for more than a row has. */
  lead?: { title: string; meta: string }
  /** It's about the household's and someone's own together, so no one's name goes with it. */
  mixed?: true
  target: HomeTarget
}

export type Urgency = { text: string; tone: 'warning' | 'neutral' }
export type HouseholdStatus = { upToDate: boolean; count: number; urgency?: Urgency; /** "Next: pay the November bill by Sat 19 Dec" (only when up to date). */ next?: string }

export type SpendingTone = 'on-track' | 'ahead' | 'over' | 'stale'
export type SpendingPot = {
  potId: string
  name: string
  figure: { pence: number; kind: 'left' | 'over' | 'overlap' }
  /** The budget's Left when the pot holds less than that, and how far short it is of what it owes the Amex pot (`PotLeft`). */
  budgetLeft?: number
  shortPence?: number
  /** Spent (and taken) against planned. Planned − Spent = the budget's Left. */
  spentPence: number
  plannedPence: number
  /** Where the today marker sits, 0–1: today's share of the month (or the newest transaction's, when stale). */
  markerShare: number
  tone: SpendingTone
  /** "On track · about £96 a week", "Ahead of pace · about £48 a week keeps it on plan"; empty for a pot that's over. */
  guidance: string
  weeklyPence?: number
  /** Ahead only: what it was judged on, and how far (the estimate's overspend, or spending past an even pace). */
  paceBasis?: PaceBasis
  aheadPence?: number
  /** The short muted slot beside the name: "about £40 a week", "Ahead · about £48 a week", "to Sun 8 Nov" (stale), "from 1 Jan · +£40 from Dec" (turned early); empty when over (stale and over: the date, like any stale pot). */
  stateText: string
  /** False when the today marker would mislead: the month hasn't started for it, or it is stale from before the month. */
  showMarker: boolean
  /** The overlap: last month's Left still in the pot. */
  carriedFromPence?: number
  /** A checked balance's recorded shortfall, when it was explained as money spent outside the Amex. */
  outsidePence?: number
  /** "to Tue 8 Dec", when stale. */
  through?: string
}
/** Pots by who owns their account: `key` is a person id, 'joint' or 'needs-owner'. */
export type SpendingGroup = { key: string; label: string; pots: SpendingPot[] }
export type HouseholdSpending = {
  month: string
  /** `through`: the last day with spending (YYYY-MM-DD), absent before the first upload; `source` names the card. */
  fresh: { text: string; stale: boolean; through?: string; source: string }
  pots: SpendingPot[]
  /** Owner groups, in order: You (the viewing person), Joint, the other person, Needs owner. Empty groups are omitted. */
  groups: SpendingGroup[]
  loop?: CardLoop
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
  target: HomeTarget
}

export type HouseholdState = {
  /** Now: the month whose money is in. */
  month: string
  /** The next month is funded and today is still in the calendar month. */
  turnedEarly: boolean
  /** Available now, ranked (`rankTasks`). */
  tasks: HouseholdTask[]
  /** The rest, soonest first: Next is upcoming[0]. */
  upcoming: HouseholdTask[]
  status: HouseholdStatus
  spending?: HouseholdSpending
  rows: { plan: HomeRow; payday: HomeRow; amex?: HomeRow }
  /** The sections' model: read by Spending, Payday and Plan, never recomputed there. */
  pots: PotLine[]
  amex?: AmexState
  payday: PaydayState
  plan: PlanState
  /** The linked pots whose amounts can't be asked for now (`Options`). */
  stalePots?: ReadonlySet<string>
  /** The card's loop for the sidebar line ("4 to sort · £140.59 to move"). Undefined with no card. */
  loop?: CardLoop
}

/** A bill joins Home this many days before it's due. */
const TASK_DUE_DAYS = 7
/** Due this soon (or overdue) is urgent: amber, ranked up, and in the badge. */
export const URGENT_DAYS = 3

type Options = {
  /** "Groceries · Monzo Joint": pages name destinations; the domain falls back to the pot's or account's name. */
  nameDestination?: (destination: BudgetDestination) => string
  nameAccount?: (accountId: string) => string
  /** Linked pots the bank can't be asked about now: no task gives an amount that rests on them. `checkingBank`: it's being asked. */
  stalePots?: ReadonlySet<string>
  checkingBank?: boolean
  /** The bank's moves this person is asked about. */
  explain?: readonly NamedMove[]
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

// ——— Now ———

/** Every one of the month's payday steps is ticked (and there are some). */
export function monthFunded(document: Pick<BudgetDocument, 'budget' | 'household' | 'ticks' | 'card'>, month: string): boolean {
  const { plans } = monthPaydayPlans(document, month)
  const ticks = document.ticks?.[month], byBank = bankMakesPlanStep(document)
  const rows = [...plans.people.map(plan => personProgress(plan, ticks, byBank)), householdProgress(plans, ticks, byBank)]
  const total = sum(rows, row => row.total)
  return total > 0 && sum(rows, row => row.done) === total
}

/** The month whose money is in: the next month once all of its payday steps are ticked, else the calendar month. */
export function nowMonth(document: Pick<BudgetDocument, 'budget' | 'household' | 'ticks' | 'card'>, today: string): string {
  const next = shiftMonth(monthOf(today), 1)
  return monthFunded(document, next) ? next : monthOf(today)
}

// ——— The Amex sentence ———

/**
 * One bill as one sum, naming only the parts that aren't £0: "£1,250.00 = £1,020.00 in the Amex pot + £180.00 to move +
 * £50.00 waiting", or "£1,250.00, all in the Amex pot". Once the bill has closed with nothing to move or sort, what's
 * waiting or expected back is what the Amex pot floats at Pay. The parts always add up to the bill.
 */
export function billSentence(bill: Pick<BillSum, 'open' | 'billPence' | 'inPotPence' | 'toMovePence' | 'toSortPence' | 'waitingPence' | 'expectingBackPence'> & Partial<Pick<BillSum, 'lentPence'>>, potName = 'the Amex pot'): string {
  const lentPence = bill.lentPence ?? 0
  const fronted = !bill.open && bill.toMovePence === 0 && bill.toSortPence === 0
  const parts: Array<[number, string]> = fronted
    ? [[bill.inPotPence, `in ${potName}`], [lentPence, 'lent to earlier bills'], [bill.waitingPence + bill.expectingBackPence, `${potName} floats`]]
    : [[bill.inPotPence, `in ${potName}`], [lentPence, 'lent to earlier bills'], [bill.toMovePence, 'to move'], [bill.toSortPence, 'to sort'], [bill.waitingPence, 'waiting'], [bill.expectingBackPence, 'expecting back']]
  const shown = parts.filter(([pence]) => pence !== 0)
  if (!shown.length) return bill.billPence === 0 ? 'nothing yet' : pounds(bill.billPence)
  if (shown.length === 1 && shown[0]![1] === `in ${potName}` && shown[0]![0] === bill.billPence) return `${pounds(bill.billPence)}, all in ${potName}`
  return `${pounds(bill.billPence)} = ${shown.map(([pence, label], index) => `${index && pence < 0 ? '− ' : index ? '+ ' : ''}${pounds(index ? Math.abs(pence) : pence)} ${label}`).join(' ')}`
}

/** The card shows from this many days before the month before ends (or the first payday, if that's earlier). */
const MONTH_START_LEAD_DAYS = 3
/** …until the month's 7th, at the latest. */
const MONTH_START_LAST_DAY = 7

/**
 * The month-start windows `today` falls in, the earliest month first: this month's until its 7th, and next month's from
 * 3 days before this one ends or its first payday if that's earlier. Usually one; an early payday can overlap the two.
 * They decide which month Home's Plan row is about, when pay dates are asked for, and when checking pots is a task.
 */
function monthStartWindows(document: Pick<BudgetDocument, 'budget' | 'household' | 'payDates'>, today: string): Array<{ month: string; from: string; until: string }> {
  const current = monthOf(today)
  return [current, shiftMonth(current, 1)].map(month => {
    const lead = addDays(lastDayOf(shiftMonth(month, -1)), -MONTH_START_LEAD_DAYS)
    const payday = moneyArrivesDates(document, month)[0]
    return { month, from: payday && payday < lead ? payday : lead, until: `${month}-${String(MONTH_START_LAST_DAY).padStart(2, '0')}` }
  }).filter(window => window.from <= today && today <= window.until)
}

/** The month Home's Plan row shows, which Plan opens on Coming up at when it's a later one: the month starting (its window), next month in its payday week, else now. */
export function planRowMonth(document: BudgetDocument, today: string, now = nowMonth(document, today)): string {
  const window = monthStartWindows(document, today).find(row => resolveBudget(document.budget, row.month).items.length > 0)?.month
  if (window) return window
  // Payday week: the 7 days before next month's first pay lands are about next month's plan.
  const next = shiftMonth(now, 1)
  return resolveBudget(document.budget, next).items.length && planState(document, next, today).anythingNewDue ? next : now
}

// ——— The badge ———

/** "Film club goes up to £8.99", then "went up" once it has. */
export const riseTitle = ({ item, pence, late }: PriceRiseInView) => `${item.name} ${late ? 'went' : 'goes'} up to ${pounds(pence)}`
/** "on 14 June · cancel by 13 June", as far as North knows. */
const riseMeta = ({ rise, date, dayKnown, cancelBy, late }: PriceRiseInView, today: string) =>
  [dayKnown ? `on ${dayDate(date)}` : `in ${monthName(rise)}`, ...late ? [] : [cancelBy < today ? `cancel-by was ${dayDate(cancelBy)}` : `cancel by ${dayDate(cancelBy)}`]].join(' · ')

/** The nav badge: tasks for this person (or with no owner) that are undated or due within 3 days. `both`: every one. */
export function homeBadge(state: Pick<HouseholdState, 'tasks'>, person: string, today: string): number {
  return state.tasks.filter(task => !task.waitingFor && (person === 'both' || task.owner.kind === 'either' || task.owner.personId === person) && (!task.due || daysBetween(today, task.due) <= URGENT_DAYS)).length
}

// ——— The state ———

export function householdState(document: BudgetDocument, today: string = localDate(), person = 'both', options: Options = {}): HouseholdState {
  const adults = document.household.adults
  const name = (personId: string) => personId === HOUSEHOLD ? 'Joint' : adults.find(row => row.id === personId)?.name ?? 'Someone'
  const possessive = (personId: string) => person === personId ? 'your' : `${name(personId)}’s`
  const potNamed = (potId: string) => document.budget.pots.find(pot => pot.id === potId)?.name ?? 'Pot'
  const nameDestination = options.nameDestination ?? ((destination: BudgetDestination) => destination.kind === 'pot' ? potNamed(destination.potId) : document.budget.accounts.find(account => account.id === destination.accountId)?.name ?? 'Account')
  const nameAccount = options.nameAccount ?? ((accountId: string) => document.budget.accounts.find(account => account.id === accountId)?.name ?? 'Account')
  const shortName = (destination: BudgetDestination) => nameDestination(destination).split(' · ')[0]!

  const calendar = monthOf(today)
  const month = nowMonth(document, today)
  const turnedEarly = month !== calendar
  const flow = reviewFlow(document, today)
  const card = flow?.card
  const setAsidePot = card?.setAside ? potNamed(card.setAside.potId) : undefined
  const amexPot = setAsidePot ? `the ${setAsidePot} pot` : 'the pot'
  const firstRun = !resolveBudget(document.budget, month).items.length
  const all: HouseholdTask[] = []
  const add = (task: Omit<HouseholdTask, 'next'> & { next?: string }) => all.push({ ...task, next: task.next ?? defaultNext(task, today) })

  // ——— The Amex review: its landing step, Upload, Waiting ———
  const bringInTask = !!flow && !flow.bringIn.fresh
  const stale = options.stalePots ?? NO_POTS, hub = card?.setAside?.potId
  // With the Amex pot's bank out of date, nothing here says what it holds or needs.
  const hubStale = !!hub && stale.has(hub), hubLinked = bankPays(document), staleMoves = movesAreStale(document, today, stale)
  const gap = card?.setAside && !hubStale ? setAsideCheck(document, card.id, today) : null
  // Closed bills not paid yet, oldest first: what's still to move or sort before each is due.
  const closedBills = card ? unpaidClosedBills(document, card.id, today) : []
  const urgentBill = closedBills.find(bill => bill.fromPot && !bill.covered && daysBetween(today, bill.dueDate) <= TASK_DUE_DAYS)
  const forBill = (bill: ClosedBill) => `For the ${monthName(bill.closeDate.slice(0, 7))} bill · due ${dayDate(bill.dueDate)}`
  const lent = card?.setAside ? lentToPaidBills(document, card, today) : []
  if (flow) {
    // The card loop is one task: sort, then move what's sorted into the Amex pot (Moves).
    const loop = cardLoop(document, today)
    const due = urgentBill ? { due: urgentBill.dueDate } : {}
    // A closed bill the pot can't pay while an earlier bill's rows are still to sort: sorting them is for that bill.
    const sortsFor = closedBills.find(bill => bill.shortPence > 0 && lent.some(row => row.parts.some(part => part.kind === 'to-sort')))
    const sortTarget: HomeTarget = { view: 'spending', section: 'sort' }
    if (loop && loop.toSort > 0) {
      add({ key: 'card-loop', kind: 'card-loop', owner: EITHER, title: `Sort ${plural(loop.toSort, 'new transaction')}`, action: `Sort ${loop.toSort}`,
        meta: sortsFor ? forBill(sortsFor) : `Then move them into ${amexPot}${loop.toMovePence > 0 && !staleMoves ? `: ${pounds(loop.toMovePence)} so far` : ''}`, ...due, target: sortTarget })
    } else if (loop && loop.toMovePence > 0 && !staleMoves) {
      add({ key: 'card-loop', kind: 'card-loop', owner: EITHER, title: `Move ${pounds(loop.toMovePence)} into ${amexPot}`, action: 'Make the moves',
        meta: urgentBill ? forBill(urgentBill) : 'Until then, your Monzo pots show more than you have', ...due, target: sortTarget })
    }
    // Refunds North placed back to their purchase, still to check, and refunds still to sort that cancel their purchase
    // out (the card loop leaves those out of To sort).
    const refunds = flow.refunds.toCheck.length + flow.refunds.toCancel.length
    if (refunds) add({ key: 'refunds', kind: 'refunds', owner: EITHER, title: `Check ${plural(refunds, 'refund')}`, action: 'Check', meta: `Placed back to ${refunds === 1 ? 'its purchase' : 'their purchases'}`, target: sortTarget })
    if (bringInTask) {
      const when = lastBroughtIn(document, flow.card.id)
      add({ key: 'upload', kind: 'upload', owner: EITHER, title: `Upload ${flow.card.name} transactions`, action: 'Upload',
        meta: when ? `Last uploaded ${dayDate(when)}, ${plural(daysBetween(when, today), 'day')} ago` : 'Nothing uploaded yet', target: { view: 'spending', section: 'sort', bringIn: true } })
    }
    for (const group of transactionsWaiting(document)) add(waitingTask(group, flow.card.name, today))
  }

  // ——— Bills: Pay, the Amex pot's gap ———
  for (const bill of closedBills) {
    const key = bill.statementKey
    const target: HomeTarget = { view: 'spending', section: 'statements', statementKey: key }
    const billName = `${monthName(bill.closeDate.slice(0, 7))} bill`
    const soon = daysBetween(today, bill.dueDate) <= TASK_DUE_DAYS
    const isGone = !!hub && isClosed(document, hub), fromPot = `${pounds(bill.billPence)}${isGone ? '' : ` from ${amexPot}`}`
    const first = hubStale ? bill.toSort ? `${plural(bill.toSort, 'transaction')} to sort first` : fromPot : bill.toMovePence > 0 ? staleMoves ? MAY_NEED_MOVING : `${pounds(bill.toMovePence)} to move first` : bill.shortPence > 0 ? shortBecause(document, bill, lent, person === 'both' ? name : id => id === person ? 'you' : name(id)) : bill.toSort ? `${plural(bill.toSort, 'transaction')} to sort first` : bill.fromPot ? fromPot : pounds(bill.billPence)
    const late = hubLinked && bill.dueDate < today, bank = hubLinked ? bankName(document, hub!) : ''
    const note = isGone ? `${capitalFirst(amexPot)} is closed at ${bank}. Check the bill isn’t already paid.` : hubStale ? options.checkingBank ? `Checking ${bank}…` : `Can’t check ${bank}. Check the bill isn’t already paid.` : late ? `${bank} doesn’t show this payment.` : undefined
    // Pay, for a bill ready to pay, is available 7 days before it's due and can be Next before that; a bill not ready
    // (still to sort or move) has a task only from 7 days before it's due.
    if (bill.ready || soon) add({ key: `pay:${key}`, kind: 'pay-bill', owner: EITHER, title: `Pay the ${billName}`, action: 'Open',
      meta: [first, late ? `was due ${longDay(bill.dueDate)}` : `due ${dueWhen(bill.dueDate, today)}${bill.dueDate === addDays(today, 1) ? `, ${dayDate(bill.dueDate)}` : ''}`].join(' · '),
      ...note ? { note } : {}, availableFrom: addDays(bill.dueDate, -TASK_DUE_DAYS), due: bill.dueDate, next: `pay the ${billName} by ${dayDate(bill.dueDate)}`, target })
  }
  // ——— Pots closed at the bank: whoever can unlink them ———
  for (const side of new Set(closedPots(document).map(pot => potSide(document, pot.id)))) {
    const pots = closedPots(document).filter(pot => potSide(document, pot.id) === side), isPerson = adults.some(adult => adult.id === side)
    if (isPerson && person !== side && adults.some(adult => adult.id === person)) continue
    add({ key: `unlink-pots:${side}`, kind: 'unlink-pots', owner: isPerson ? personOwner(side) : EITHER, title: `Unlink ${pots.length === 1 ? pots[0]!.name : `${pots.length} pots`}`, action: 'Open Settings',
      meta: `Closed at ${bankName(document, pots[0]!.id)}`, target: { view: 'settings', section: 'accounts' } })
  }
  // Extra that a bill needs stays in the pot.
  const extra = card?.setAside && gap ? amexGap(document, card.id, gap.gapPence, today) : 0
  if (card?.setAside && gap && extra) {
    add({ key: `gap:${card.id}`, kind: 'amex-gap', owner: EITHER, action: 'Open',
      title: extra > 0 ? `Move ${pounds(extra)} extra out of ${amexPot}` : `${capitalFirst(amexPot)} is ${pounds(-extra)} short`,
      meta: [extra > 0 ? 'More than its bills need' : 'Less than its bills need', gap.checkedAt ? `checked ${dayDate(localDate(new Date(gap.checkedAt)))}` : ''].filter(Boolean).join(' · '),
      target: { view: 'month', month: calendar, potId: card.setAside.potId } })
  }

  // ——— The plan: "Make <Month> fit" is its only task, 7 days before the month's first pay lands, only when over ———
  for (const fitMonth of [month, shiftMonth(month, 1)]) {
    if (!resolveBudget(document.budget, fitMonth).items.length) continue
    const fit = makeFitTask(planState(document, fitMonth, today), today)
    if (!fit) continue
    add({ key: `make-fit:${fitMonth}`, kind: 'make-fit', owner: EITHER, title: `Make ${monthName(fitMonth)} fit`, action: 'Find it',
      meta: `${monthName(fitMonth)} is ${pounds(fit.over)} more than your pay`, availableFrom: fit.availableFrom, due: fit.due,
      next: `make ${monthName(fitMonth)} fit by ${dayDate(fit.due)}`, target: { view: 'plan', month: fitMonth } })
    break
  }

  // ——— The month start: pay dates ———
  const window = monthStartWindows(document, today).find(row => resolveBudget(document.budget, row.month).items.length > 0)
  if (window) {
    const missing = missingPayday(document)
    if (missing.length) add({ key: 'set-pay-dates', kind: 'set-pay-dates', owner: EITHER, title: 'Set when your pay lands', action: 'Set pay dates',
      meta: missing.map(personId => `${name(personId)}’s salary has no payday`).join(' · '), target: { view: 'plan', income: true } })
  }

  // ——— Payday: each person's sends, then the joint moves, then checking pots ———
  // Once the next month is funded (turned early), this month's payday is behind us.
  const paydayMonths = [calendar, shiftMonth(calendar, 1)].filter(row => row >= month)
  // One live month: steps behind us stay unticked and are never sent again.
  const payday = paydayModel(document, today)
  const behind = new Set(payday.older.map(row => `${row.month}:${row.person}`))
  for (const target of paydayMonths) paydayTasks(document, target, today, person, { name, nameAccount, potNamed, add, behind, stale })
  extraMovesTasks(document, paydayMonths, today, person, { add, stale })
  const fundedMonth = [...paydayMonths].reverse().find(row => monthFunded(document, row))
  if (fundedMonth) {
    const startWindow = monthStartWindows(document, today).some(row => row.month === fundedMonth) || fundedMonth === shiftMonth(calendar, 1)
    // Each person checks their own pots: one task each, with the joint account in its checker's.
    const checks = startWindow ? potChecks(document, potLines(document, fundedMonth, today), today) : null
    for (const adult of checks ? document.household.adults : []) {
      const left = leftToCheck(checksFor(checks!, adult.id))
      if (!left) continue
      add({ key: `check-pots:${fundedMonth}:${adult.id}`, kind: 'check-pots', owner: personOwner(adult.id), title: `Check ${possessive(adult.id)} pots`, action: 'Check pots',
        meta: `${left} left to check since payday`, target: { view: 'month', month: fundedMonth, checkBalances: true } })
    }
  }

  // ——— Renewals: in their reminder window, unanswered ———
  for (const row of renewalsInView(document, today)) {
    if (row.answered) continue
    add({ key: `renewal:${row.item.id}:${row.date}`, kind: 'renewal', owner: EITHER, title: `${row.item.name}’s price`, action: 'Same price',
      meta: `${row.late ? 'Renewed' : 'Renews'} ${dayDate(row.date)} · now ${pounds(row.item.entryAmountPence)} a year`,
      due: row.date, next: `check ${row.item.name}’s price by ${dayDate(row.date)}`, target: { view: 'renewal', itemId: row.item.id, date: row.date } })
  }

  // ——— Prices about to go up, or just gone up, that the household asked about ———
  for (const row of priceRisesInView(document, today)) {
    const passed = row.late || row.cancelBy < today
    add({ key: `price-rise:${row.item.id}:${row.rise}`, kind: 'price-rise', owner: EITHER, title: riseTitle(row), action: 'Keep it',
      meta: riseMeta(row, today), due: passed ? row.date : row.cancelBy, target: { view: 'price-rise', itemId: row.item.id, rise: row.rise } })
  }

  // ——— Accounts that need review: their payday steps wait until they're fixed ———
  const { plans: nowPlans } = monthPaydayPlans(document, month)
  if (nowPlans.needsReview.length) {
    const count = nowPlans.needsReview.length
    add({ key: 'review-accounts', kind: 'review-accounts', owner: EITHER, title: `${plural(count, 'account')} ${count === 1 ? 'needs' : 'need'} review`, action: 'Review',
      meta: nowPlans.needsReview.map(row => nameAccount(row.accountId)).join(' · '), target: { view: 'month', month } })
  }

  // ——— Moves the bank shows that North can't name ———
  if (options.explain?.length) add(explainTask(document, options.explain, person))

  // ——— Spending ———
  const spending = !firstRun && card ? spendingFor(document, month, today, turnedEarly, bringInTask, flow!, shortName, person, cardLoop(document, today)) : undefined

  // ——— Rank ———
  const inStatus = (task: HouseholdTask) => !task.availableFrom || task.availableFrom <= today
  const tasks = rankTasks(all.filter(inStatus), today, person)
  // A row waiting on someone's pay is shown, never counted.
  const counted = tasks.filter(task => !task.waitingFor)
  const upcoming = all.filter(task => !inStatus(task)).sort((a, b) => upcomingDate(a).localeCompare(upcomingDate(b)) || TABLE.indexOf(a.kind) - TABLE.indexOf(b.kind))

  // ——— Status ———
  const status: HouseholdStatus = { upToDate: counted.length === 0, count: counted.length }
  const urgency = urgencyOf(counted, today, person, name)
  if (urgency) status.urgency = urgency
  if (!counted.length && upcoming[0]) status.next = `Next: ${upcoming[0].next}`

  let amexMemo: { v: AmexState | undefined } | undefined
  const amex = () => (amexMemo ??= { v: amexState(document, today, tasks) }).v
  const rows = {
    plan: planRow(document, month, today, person, name),
    payday: paydayRow(document, month, today, name),
    ...card?.setAside && amex() ? { amex: amexRow(document, today, amex()!) } : {},
  }
  // The sections' model is worked out when a section first reads it, so Home and the nav badge don't pay for it.
  const state = { month, turnedEarly, tasks, upcoming, status, ...spending ? { spending } : {}, rows, ...stale.size ? { stalePots: stale } : {} } as HouseholdState
  return Object.defineProperties(state, {
    pots: lazy(() => potLines(document, month, today)),
    amex: lazy(amex),
    payday: lazy(() => { const olderUnticked = payday.older.find(row => row.person === person) ?? (person === 'both' ? payday.older[0] : undefined); return { ...payday.live, ...olderUnticked ? { olderUnticked } : {} } }),
    plan: lazy(() => planState(document, planRowMonth(document, today, month), today)),
    loop: lazy(() => cardLoop(document, today)),
  })
}

/** A property worked out on first read, then kept. */
function lazy<T>(make: () => T): PropertyDescriptor {
  let value: { v: T } | undefined
  return { enumerable: false, get: () => (value ??= { v: make() }).v }
}

// ——— Tasks ———

/** The table's order: the last tie-break. */
const TABLE: readonly TaskKind[] = ['card-loop', 'upload', 'refunds', 'questions', 'discuss', 'pay-bill', 'amex-gap', 'make-fit', 'set-pay-dates', 'confirm-pay', 'extra-moves', 'send', 'joint-moves', 'check-pots', 'renewal', 'price-rise', 'review-accounts', 'explain', 'unlink-pots']

const upcomingDate = (task: HouseholdTask) => task.availableFrom && (!task.due || task.availableFrom > task.due) ? task.availableFrom : task.due ?? task.availableFrom ?? '9999-12-31'

function defaultNext(task: Pick<HouseholdTask, 'title' | 'due' | 'availableFrom'>, today: string) {
  const title = lowerFirst(task.title)
  if (task.availableFrom && task.availableFrom > today) return `${title} on ${dayDate(task.availableFrom)}`
  return task.due ? `${title} by ${dayDate(task.due)}` : title
}

/**
 * Home's order: overdue, then due within 3 days, then the rest by date, then undated. Ties go to the device person's own
 * tasks first, then the table (a send before the joint moves that wait on it).
 */
export function rankTasks(tasks: readonly HouseholdTask[], today: string, person: string): HouseholdTask[] {
  const band = (task: HouseholdTask) => !task.due ? 3 : task.due < today ? 0 : daysBetween(today, task.due) <= URGENT_DAYS ? 1 : 2
  const owner = (task: HouseholdTask) => task.owner.kind === 'person' && task.owner.personId === person ? 0 : 1
  return [...tasks].sort((a, b) => band(a) - band(b) || (a.due ?? '').localeCompare(b.due ?? '')
    || owner(a) - owner(b) || TABLE.indexOf(a.kind) - TABLE.indexOf(b.kind) || a.key.localeCompare(b.key))
}

/** Payday work: due when the pay lands. */
const PAYDAY_KINDS = new Set<TaskKind>(['confirm-pay', 'send', 'joint-moves', 'make-fit'])

function urgencyOf(tasks: readonly HouseholdTask[], today: string, person: string, name: (personId: string) => string): Urgency | undefined {
  const overdue = tasks.filter(task => task.due && task.due < today)
  if (overdue.length) return { text: `${overdue.length} overdue`, tone: 'warning' }
  const soon = tasks.filter(task => task.due && daysBetween(today, task.due) <= URGENT_DAYS)
  // On payday the sends, the joint moves and Make <Month> fit are due because the pay has landed: say that.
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
  if (tasks.some(task => task.kind === 'upload')) return { text: 'Spending may be behind', tone: 'neutral' }
  return undefined
}

/** The last bring-in or "up to date" tick, as a local day. */
function lastBroughtIn(document: Pick<BudgetDocument, 'card'>, cardId: string): string | undefined {
  const tracker = cardTracker(document)
  const at = [lastImport(tracker, cardId)?.at, tracker.upToDate?.[cardId]].filter((value): value is string => !!value).sort().at(-1)
  return at ? localDate(new Date(at)) : undefined
}

/** A waiting group: "Answer 2 Amex questions" for its person, or "Talk through 2 Amex rows" for no one in particular. */
function waitingTask(group: WaitingGroup, cardName: string, today: string): Omit<HouseholdTask, 'next'> {
  const oldest = group.rows.reduce((min, row) => row.waiting!.at < min ? row.waiting!.at : min, group.rows[0]!.waiting!.at)
  const since = localDate(new Date(oldest))
  const meta = `${pounds(group.totalPence)} · waiting since ${since === today ? 'today' : dayDate(since)}`
  const target: HomeTarget = { view: 'go-through', on: group.on }
  if (group.on.kind === 'discuss') return { key: `discuss:${group.key}`, kind: 'discuss', owner: EITHER, title: `Talk through ${plural(group.rows.length, `${cardName} row`)}`, action: 'Go through them', meta, target }
  return { key: `questions:${group.key}`, kind: 'questions', owner: personOwner(group.on.personId), title: `Answer ${plural(group.rows.length, `${cardName} question`)}`, action: 'Answer them', meta, target }
}

type ClosedBill = { statementKey: string; closeDate: string; dueDate: string; ready: boolean; billPence: number; toMovePence: number; toSort: number; covered: boolean; fromPot: boolean; /** What the Amex pot can't pay (`payCover`). */ shortPence: number }

/**
 * The card's closed bills that aren't paid yet, oldest first, with their due dates and whether they can be paid. A bill
 * paid from the Amex pot reads its sum (`billSum`): covered once nothing is left to move or sort. A statement that
 * settles once reads its summary.
 */
export function unpaidClosedBills(document: BudgetDocument, cardId: string, today: string): ClosedBill[] {
  const tracker = cardTracker(document)
  const keys = new Set([...tracker.transactions.filter(row => row.cardId === cardId).map(row => row.statementKey), ...Object.keys(tracker.statements).filter(key => tracker.statements[key]!.cardId === cardId)])
  return [...keys].sort().flatMap(key => {
    const summary = statementSummary(document, key, today)
    if (!summary || summary.open || summary.settled || summary.transactions === 0 || paidOutside(document, key)) return []
    const bill = billSum(document, key, today)
    if (bill?.paid) return []
    const base = { statementKey: key, closeDate: summary.closeDate, dueDate: summary.dueDate, ready: summary.ready }
    return [bill
      ? { ...base, billPence: bill.billPence, toMovePence: bill.toMovePence, toSort: bill.toSort, covered: bill.toMovePence === 0 && bill.toSortPence === 0, fromPot: true, shortPence: payCover(document, key, today)?.shortPence ?? 0 }
      : { ...base, billPence: summary.totalPence, toMovePence: 0, toSort: summary.toSort, covered: summary.toSort === 0 && summary.waiting === 0, fromPot: false, shortPence: 0 }]
  })
}

/**
 * "£40.00 short: 1 from November to sort", "… waiting on Ben", "… a refund is on its way": what the bill and the paid bills
 * the pot is lending to wait on. More than two reasons, or none North knows of, is the amount alone.
 */
function shortBecause(document: BudgetDocument, bill: ClosedBill, lent: readonly LentBill[], nameOf: (personId: string) => string): string {
  const reasons = [...lent.map(row => ({ parts: row.parts, from: ` from ${monthName(parseStatementKey(row.statementKey)!.closeDate.slice(0, 7))}` })), { parts: floatParts(document, bill.statementKey), from: '' }]
    .flatMap(({ parts, from }) => parts.map(part => part.kind === 'to-sort' ? `${part.count}${from} to sort` : part.kind === 'return' ? part.count === 1 ? 'a refund is on its way' : 'refunds are on their way'
      : part.on?.kind === 'person' ? `waiting on ${nameOf(part.on.personId)}` : 'some to talk through'))
  const unique = [...new Set(reasons)]
  return `${pounds(bill.shortPence)} short${unique.length && unique.length <= 2 ? `: ${unique.join(' and ')}` : ''}`
}

function missingPayday(document: BudgetDocument): string[] {
  const adults = new Set(document.household.adults.map(person => person.id))
  return [...new Set(document.budget.incomeSources.filter(source => source.type === 'employment' && adults.has(source.personId) && !source.payday).map(source => source.personId))]
}

type PaydayHelpers = {
  name: (personId: string) => string
  nameAccount: (accountId: string) => string
  potNamed: (potId: string) => string
  add: (task: Omit<HouseholdTask, 'next'> & { next?: string }) => void
  /** `<month>:<person>` (or `:household`) whose open steps are behind us: asked about, never sent. */
  behind: ReadonlySet<string>
  /** Linked pots whose moves can't be asked for now. */
  stale: ReadonlySet<string>
}

/**
 * A month's payday as tasks, each waiting on the person's say-so that their pay is in (`payState`). Until then the
 * person's moves and the joint moves aren't tasks at all. A person whose pay is due and unconfirmed has "Is Ada’s pay
 * in?" (only on their own Home, or everyone's on a shared device). Once confirmed, their sends show. The joint moves
 * show once every adult has confirmed; while some have and some haven't, a greyed row says whose pay it waits for.
 * A tick on any of a person's steps counts as confirmed. Nothing once all is ticked.
 */
function paydayTasks(document: BudgetDocument, month: string, today: string, person: string, { name, nameAccount, potNamed, add, behind, stale }: PaydayHelpers) {
  const { plans, transfers } = monthPaydayPlans(document, month)
  const ticks = document.ticks?.[month]
  const steps = paydaySteps(plans)
  if (!steps.length || monthFunded(document, month)) return
  const arrivals = paydayArrivals(document, transfers, month, today)
  const lands = (personId: string): Arrival | undefined => arrivals.find(row => row.personId === personId)
  const byBank = bankMakesPlanStep(document)
  const open = (step: (typeof steps)[number]) => stepStatus(ticks, step.key, step.amountPence, byBank(step)).state !== 'done'
  const target: HomeTarget = { view: 'payday', month }
  const states = payerStates(document, month, today, behind)
  let read: ReturnType<typeof paydayMonth> | undefined
  const stepLines = () => read ??= paydayMonth(document, month, today)
  /** A step the bank makes isn't asked for while it can't be checked. */
  const asked = (step: PaydayStepLine) => !stepOpen(step) || !isStaleStep(document, step, stale)
  for (const plan of plans.people) {
    const mine = steps.filter(step => step.personId === plan.personId)
    const left = mine.filter(open)
    if (!mine.length || behind.has(`${month}:${plan.personId}`)) continue
    const arrival = lands(plan.personId)
    const own = person === plan.personId
    if (states.get(plan.personId) === 'ask') {
      const date = arrivalDate(document, month, plan.personId)
      // Someone else's question is theirs to answer: it isn't on your Home.
      if (date && (own || person === 'both' || !document.household.adults.some(adult => adult.id === person))) {
        add({ key: `confirm-pay:${month}:${plan.personId}`, kind: 'confirm-pay', owner: personOwner(plan.personId), title: `Is ${name(plan.personId)}’s pay in?`, action: 'Confirm',
          meta: `Expected ${dayDate(date)}`, due: date, target: { view: 'payday', month, person: plan.personId } })
      }
      continue
    }
    if (states.get(plan.personId) !== 'confirmed' || !left.length) continue
    // Read as Payday and Do my transfers read them: only what's left of a topped-up move, and nothing of one covered.
    const all = stepLines().people.find(row => row.person === plan.personId)!.steps, lines = all.filter(asked)
    if (!lines.some(stepOpen)) continue
    const toSend = lines.filter(toMake), next = nextStepOf(toSend)
    const to = (step: PaydayStepLine) => step.kind === 'send' ? nameAccount(step.to) : `your ${potNamed(step.to)}`
    // "Send" only for sends: a move inside your own account is "Move to your Spending".
    const label = (step: PaydayStepLine) => `${step.kind === 'send' ? 'Send' : 'Move'} ${pounds(copyPenceOf(step))}${step.changedFrom !== undefined ? ' more' : ''} to ${to(step)}`
    // Every remaining step is named, the send to the other person too.
    const after = toSend.filter(step => step !== next)
    const title = !toSend.length ? `Check ${monthName(month)}’s moves` : own && next ? label(next) : `${toSend.every(step => step.kind === 'move') ? 'Move' : 'Send'} ${monthName(month)}’s money`
    const meta = own && next
      ? [`${lines.filter(step => !stepOpen(step)).length + 1} of ${plural(lines.length, `${monthName(month)} move`)}`, after.length ? `then ${after.length} more: ${after.map(step => `${to(step)} ${pounds(copyPenceOf(step))}`).join(' · ')}` : ''].filter(Boolean).join(' · ')
      : movesLeftText(movesLeft(lines), { yours: own, row: true })
    // Someone else's moves are theirs to make: a signed-in adult's Home shows the household and their own side.
    if (!own && person !== 'both' && document.household.adults.some(adult => adult.id === person)) continue
    add({
      key: `send:${month}:${plan.personId}`, kind: 'send', owner: personOwner(plan.personId), title, meta, action: 'Open payday', target,
      ...arrival ? { due: arrival.date } : {},
    })
  }
  if (steps.some(step => step.personId === HOUSEHOLD && open(step)) && !behind.has(`${month}:${HOUSEHOLD}`)) {
    const unconfirmed = jointWaitingOn(document, month, today, behind)
    // Before anyone has confirmed there is no joint row; once some have, it waits for the rest.
    if (unconfirmed.length && unconfirmed.length === states.size) return
    const landing = arrivals.map(row => row.date).sort().at(-1)
    const waitingFor = unconfirmed.length ? whosePay(document, unconfirmed) : undefined
    const joint = stepLines().joint.steps.filter(asked)
    if (!joint.some(stepOpen)) return
    const moves = movesLeft(joint)
    add({ key: `joint:${month}`, kind: 'joint-moves', owner: EITHER, title: `Move ${monthName(month)}’s money into the joint pots`,
      // A device for both of you makes them on Payday.
      action: person === 'both' ? 'Open payday' : 'Do the joint pot moves', moves,
      meta: movesLeftText(moves, { row: true }), ...landing ? { due: landing } : {}, ...waitingFor ? { waitingFor, waitingOn: unconfirmed } : {}, target })
  }
}

/**
 * Someone who lives on a set amount: how much of a recent pay came in, when it was confirmed without saying, and the moves
 * for pay above or below it. Those stay to do until they're made, in whichever month. Only on their own Home, where they can be made.
 */
function extraMovesTasks(document: BudgetDocument, recent: readonly string[], today: string, person: string, { add, stale }: Pick<PaydayHelpers, 'add' | 'stale'>) {
  const months = new Set([...recent, ...Object.keys(document.payConfirmations ?? {})])
  for (const month of [...months].sort()) {
    const rule = liveOn(document.budget, person, month), needs = rule && payInNeeds(document, month, person, today)
    if (!needs) continue
    const landed = arrivalDate(document, month, person), base = {
      key: `extra:${month}:${person}`, kind: 'extra-moves' as const, owner: personOwner(person), ...landed ? { due: landed } : {},
      target: { view: 'payday' as const, month, person },
    }
    if (needs === 'amount') {
      // Until it's confirmed, "Is your pay in?" asks. One long gone isn't worth asking about.
      if (!recent.includes(month) || payState(document, month, person, today) !== 'confirmed' || stepsBehind(landed, arrivalDate(document, shiftMonth(month, 1), person), today)) continue
      add({ ...base, title: 'How much came in?', meta: `You live on ${pounds(rule.liveOnPence)}`, action: 'Say how much' })
      continue
    }
    const steps = extraSteps(document, month, person, today), left = steps.filter(step => step.amountPence > 0 && !isStaleExtra(document, steps, step, stale))
    if (!left.length) continue
    const came = document.payConfirmations![month]![person]!.amountPence!
    // How many, never how much: nothing adds the extra up.
    add({ ...base, title: came < rule.liveOnPence ? 'Make up your pay' : 'Move the rest of your pay', action: 'Do them',
      meta: `${recent.includes(month) ? '' : `From ${monthName(month)} · `}${plural(left.length, 'move')} ${steps.some(step => step.done || step.sentPence) ? 'left' : 'to make'}` })
  }
}

const capitalFirst = (text: string) => text ? `${text[0]!.toUpperCase()}${text.slice(1)}` : text

// ——— Spending ———

/** How fresh the upload is: "Up to Mon 7 Dec", amber with "· may be behind" once Upload is due. Spending, Sort and Home say it. */
export function freshness(flow: Pick<ReviewFlow, 'bringIn'>): { text: string; stale: boolean } {
  const through = flow.bringIn.through, stale = !flow.bringIn.fresh
  return { text: through ? `Up to ${dayDate(through)}${stale ? ' · may be behind' : ''}` : 'Nothing uploaded yet', stale }
}

function spendingFor(document: BudgetDocument, month: string, today: string, turnedEarly: boolean, stale: boolean, flow: ReviewFlow, shortName: (destination: BudgetDestination) => string, person: string, loop?: CardLoop): HouseholdSpending | undefined {
  const figures = monthSpending(document, month, today)
  const tracked = figures.rows.filter(row => row.destination.kind === 'pot' && potGroup(document, row.destination.potId) === 'tracked' && (turnedEarly ? row.plannedPence > 0 : ['over', 'ahead', 'on-track', 'left'].includes(row.status)))
  const through = flow.bringIn.through
  const fresh = { ...freshness(flow), ...through ? { through } : {}, source: flow.card.name }
  const days = daysInMonth(month)
  const previous = monthSpending(document, shiftMonth(month, -1), today)
  let past: ReturnType<typeof monthSpending> | undefined
  const pastFigures = (day: string) => (past ??= monthSpending(document, month, day))
  const pots: SpendingPot[] = tracked.map(row => {
    const potId = (row.destination as { potId: string }).potId
    const name = shortName(row.destination)
    const outsidePence = spentOutside(document, potId)
    if (turnedEarly) {
      const carried = previous.rows.find(item => item.key === row.key)?.leftPence ?? 0
      const from = monthName(shiftMonth(month, -1))
      const carriedText = carried > 0 ? ` · +${shortPounds(carried)} from ${shortMonth(shiftMonth(month, -1))}` : carried < 0 ? ` · −${shortPounds(-carried)} from ${shortMonth(shiftMonth(month, -1))}` : ''
      return { potId, name, figure: { pence: row.plannedPence, kind: 'overlap', }, spentPence: 0, plannedPence: row.plannedPence, markerShare: 0, showMarker: false, tone: 'on-track',
        stateText: `from ${Number(firstDayOf(month).slice(8))} ${shortMonth(month)}${carriedText}`,
        guidance: [`for ${monthName(month)}, from ${dayDate(firstDayOf(month))}`, carried > 0 ? `+ ${pounds(carried)} left from ${from}` : carried < 0 ? `${from} ${pounds(-carried)} over` : ''].filter(Boolean).join(' · '),
        ...carried > 0 ? { carriedFromPence: carried } : {}, ...outsidePence ? { outsidePence } : {} }
    }
    // Stale: say how it looked on the day it was last known to be right, by that day's pace.
    const then = stale && through && monthOf(through) === month ? pastFigures(through)?.rows.find(item => item.key === row.key) : undefined
    // The weekly figure only for a pot with spending this month or last.
    const spent = row.spentPence !== 0 || (previous.rows.find(item => item.key === row.key)?.spentPence ?? 0) !== 0
    return { ...spendingPot(withPotLeft(document, row, month, today), potId, name, month, today, days, stale, through, then?.status, then?.paceBasis, spent), ...outsidePence ? { outsidePence } : {} }
  })
  return { month, fresh, pots, groups: ownerGroups(document, pots, person), ...loop ? { loop } : {} }
}

function spendingPot(row: DestinationSpending & PotLeft, potId: string, name: string, month: string, today: string, days: number, stale: boolean, through: string | undefined, statusThen?: DestinationSpending['status'], basisThen?: PaceBasis, spent = true): SpendingPot {
  const { budgetLeft, shortPence } = row
  const spentPence = row.plannedPence - (budgetLeft ?? row.leftPence)
  const base = { potId, name, spentPence, plannedPence: row.plannedPence, ...budgetLeft !== undefined ? { budgetLeft } : {}, ...shortPence !== undefined ? { shortPence } : {} }
  // Over: the figure says it ("£15.60 over"), with no line under it; stale, the slot still says how far the figure is good to.
  if (row.leftPence < 0) return { ...base, figure: { pence: -row.leftPence, kind: 'over' }, markerShare: share(month, today, days, stale, through), showMarker: showMarker(month, today, days, stale, through), tone: 'over', guidance: '', stateText: stale && through ? `to ${dayDate(through)}` : '', ...stale && through ? { through } : {} }
  const weeklyPence = spent ? weeklyPace(row.leftPence, month, today) : undefined
  if (!spent && !stale) return { ...base, figure: { pence: row.leftPence, kind: 'left' }, markerShare: share(month, today, days, stale, through), showMarker: showMarker(month, today, days, stale, through), tone: 'on-track', guidance: 'Nothing spent yet', stateText: 'Nothing spent yet' }
  const weekly = weeklyPence !== undefined ? `about ${pounds(weeklyPence).replace(/\.00$/, '')} a week` : ''
  const ahead = row.status === 'ahead'
  // Judged on the month's estimate, an ahead pot is "heading over", not "ahead of pace".
  const heading = row.paceBasis === 'estimate'
  const lookedAhead = (statusThen ?? row.status) === 'ahead'
  const guidance = stale && through ? `Looked ${lookedAhead ? (basisThen ?? row.paceBasis) === 'estimate' ? 'to be heading over' : 'ahead of pace' : 'on track'} on ${dayDate(through)}`
    : ahead ? [heading ? 'Heading over' : 'Ahead of pace', weekly ? `${weekly} keeps it on plan` : ''].filter(Boolean).join(' · ')
    : row.status === 'on-track' ? ['On track', weekly].filter(Boolean).join(' · ') : capitalFirst(weekly) || `${pounds(row.leftPence)} left`
  const stateText = stale ? through ? `to ${dayDate(through)}` : '' : ahead ? [heading ? 'Heading over' : 'Ahead', weekly].filter(Boolean).join(' · ') : weekly
  return { ...base, figure: { pence: row.leftPence, kind: 'left' }, markerShare: share(month, today, days, stale, through), showMarker: showMarker(month, today, days, stale, through), stateText, tone: stale ? 'stale' : ahead ? 'ahead' : 'on-track', guidance, ...weeklyPence !== undefined ? { weeklyPence } : {}, ...ahead && row.paceBasis ? { paceBasis: row.paceBasis, aheadPence: row.aheadPence ?? 0 } : {}, ...stale && through ? { through } : {} }
}

/** Today's share of the month, or the newest transaction's when stale. */
function share(month: string, today: string, days: number, stale: boolean, through: string | undefined) {
  const day = stale && through ? through : today
  if (monthOf(day) < month) return 0
  if (monthOf(day) > month) return 1
  return Number(day.slice(8)) / days
}

/** The marker is hidden at the very start of the month and when a stale pot's last known day is before the month. */
function showMarker(month: string, today: string, days: number, stale: boolean, through: string | undefined) {
  return share(month, today, days, stale, through) > 0 && !(stale && through && monthOf(through) < month)
}

const shortMonth = (month: string) => monthName(month).slice(0, 3)
const shortPounds = (pence: number) => pounds(pence).replace(/\.00$/, '')

/** Pots grouped by their account's owners: You, Joint, the other people, then no owner. Without a viewing person the first adult leads, by name. */
function ownerGroups(document: BudgetDocument, pots: SpendingPot[], person: string): SpendingGroup[] {
  const adults = document.household.adults
  const viewer = adults.find(adult => adult.id === person)
  const keyOf = (potId: string) => {
    const accountId = document.budget.pots.find(pot => pot.id === potId)?.accountId
    const owners = document.budget.accounts.find(account => account.id === accountId)?.ownerPersonIds ?? []
    return owners.length > 1 ? 'joint' : owners.length === 1 && adults.some(adult => adult.id === owners[0]) ? owners[0]! : 'needs-owner'
  }
  const ordered = viewer ? [viewer, 'joint', ...adults.filter(adult => adult !== viewer)] : [adults[0], 'joint', ...adults.slice(1)]
  const slots = [...ordered.filter(Boolean).map(slot => typeof slot === 'string' ? { key: slot, label: 'Joint' } : { key: slot!.id, label: slot === viewer ? 'You' : slot!.name }), { key: 'needs-owner', label: 'Needs owner' }]
  return slots.map(slot => ({ ...slot, pots: pots.filter(pot => keyOf(pot.potId) === slot.key) })).filter(group => group.pots.length)
}

// ——— The rows ———

/**
 * Home's Plan row: the plan's answer for its month. "January fits · £16.00 to
 * spare" or "January is £118.00 more than your pay", then each person's spare or over (yours first).
 */
function planRow(document: BudgetDocument, now: string, today: string, person: string, name: (personId: string) => string): HomeRow {
  const month = planRowMonth(document, today, now)
  const target: HomeTarget = { view: 'plan', month }
  if (!resolveBudget(document.budget, month).items.length) return { state: 'warn', title: 'Plan', lines: [`Nothing planned for ${monthName(month)} yet`], short: `Nothing planned for ${monthName(month)}`, target }
  const plan = planState(document, month, today)
  const answer = planAnswer(plan, name, person)
  return { state: plan.fits ? 'ok' : 'warn', title: 'Plan', lines: [answer.headline, ...answer.people ? [answer.people] : []], short: answer.headline, target }
}

function paydayRow(document: BudgetDocument, now: string, today: string, name: (personId: string) => string): HomeRow {
  const next = shiftMonth(monthOf(today), 1)
  const { transfers: nextTransfers } = monthPaydayPlans(document, next)
  const nextStarted = paydayArrivals(document, nextTransfers, next, today).some(row => row.landed) || Object.keys(document.ticks?.[next] ?? {}).length > 0
  return paydayRowFor(document, next > now && nextStarted ? next : now, today, name)
}

/** Home's Payday row for a month: the Payday flow opens with it, word for word. */
export function paydayRowFor(document: BudgetDocument, month: string, today: string, name = (personId: string) => personId === HOUSEHOLD ? 'Joint' : document.household.adults.find(row => row.id === personId)?.name ?? 'Someone'): HomeRow {
  const target: HomeTarget = { view: 'payday', month }
  const missing = missingPayday(document)
  if (missing.length) return { state: 'warn', title: 'Payday', lines: [`Set when your pay lands: ${missing.map(personId => `${name(personId)}’s salary has no payday`).join(' · ')}`], short: 'Set when your pay lands', target: { view: 'plan', income: true } }
  const { plans, transfers } = monthPaydayPlans(document, month)
  const ticks = document.ticks?.[month], byBank = bankMakesPlanStep(document)
  const progress = [...plans.people.map(plan => ({ personId: plan.personId, ...personProgress(plan, ticks, byBank) })), { personId: HOUSEHOLD, ...householdProgress(plans, ticks, byBank) }].filter(row => row.total > 0)
  const total = sum(progress, row => row.total), done = sum(progress, row => row.done)
  if (!total) return { state: 'wait', title: 'Payday', lines: [`${monthName(month)} · no payday moves`], short: `${monthName(month)} · no payday moves`, target }
  if (done === total) {
    const last = Object.values(ticks ?? {}).map(tick => tick.at).sort().at(-1)
    return { state: 'ok', title: 'Payday', lines: [`${monthName(month)} funded`, `All ${plural(total, 'move')} ticked${last ? ` ${dayDate(localDate(new Date(last)))}` : ''}`], short: `${monthName(month)} funded`, target }
  }
  const arrivals = paydayArrivals(document, transfers, month, today)
  const landed = arrivals.map((row, index) => {
    const who = `${name(row.personId)}’s${index === 0 ? ' pay' : ''}`
    return row.landed ? `${who} landed ${row.date === today ? 'today' : dayDate(row.date)}` : `${who} lands ${dayDate(row.date)}`
  }).join(' · ')
  const counts = done === 0 ? `${monthName(month)} · 0 of ${plural(total, 'move')}` : `${monthName(month)} · ${progress.map(row => `${name(row.personId)} ${row.done} of ${row.total}`).join(' · ')}`
  return { state: 'wait', title: 'Payday', lines: [counts, ...landed ? [landed] : []], short: `${monthName(month)} · ${done} of ${plural(total, 'move')}`, target }
}

function amexRow(document: BudgetDocument, today: string, amex: AmexState): HomeRow {
  const bill = homeBill(document, today)
  let state: RowState = 'wait'
  // The row opens the record: Spending › Amex, or the closed bill's page.
  let target: HomeTarget = { view: 'spending', section: 'statements' }
  if (bill && !bill.open) {
    const due = statementSummary(document, bill.statementKey, today)?.dueDate
    target = { view: 'spending', section: 'statements', statementKey: bill.statementKey }
    if (bill.toMovePence === 0 && bill.toSortPence === 0) state = 'ok'
    else state = !!due && daysBetween(today, due) <= TASK_DUE_DAYS ? 'warn' : 'wait'
  }
  // One status line, then one row per bill in play, word for word on Spending › Amex.
  const status = amexStatusLine(amex)
  return { state, title: amex.cardName, lines: [status, ...amex.bills.map(billRowText)], short: status, target }
}
