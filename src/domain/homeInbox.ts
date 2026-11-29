import type { BudgetDocument } from './budgetDocument'
import { budgetTransfers } from './budgetTransfers'
import { homeBill } from './billSum'
import { monthSpending, needsALook, plannedByDestination } from './cardSpending'
import { potKind } from './potKinds'
import { statementSummary } from './cardStatements'
import { transactionsToSort, transactionsWaiting, type WaitingGroup } from './cardSorting'
import { addDays, bufferSource, cardTracker, closeDateFor, daysBetween, firstDayOf, lastDayOf, localDate, monthOf, parseStatementKey, sameDestination, shiftMonth, statementKey, type WaitingOn } from './cardTracker'
import { resolveBudget, type BudgetDestination } from './monthlyBudget'
import { closeMonthPlan, homeMonths, moneyArrivesDates, type HomeMonth, type HomeTask } from './monthStages'
import { HOUSEHOLD, orderTransferAccounts, paydayPlans } from './personTransfers'
import { landedText, paydayArrivals, type Arrival } from './paydayCard'
import { potBalance } from './potBalances'
import { potPhrase } from './setAside'
import { frontsOwed } from './fronts'
import { gapDestination } from './setAsideCheck'
import { buildTransferInstructions, type TransferInstructions } from './transferInstructions'
import { householdProgress, personProgress } from './transferTicks'
import { moneyArrives } from './workingDays'
import { formatGBP } from '../formatting/money'
import { formatMonth } from '../formatting/month'
import { dayDate, shortDate } from '../formatting/date'
import { billsAhead, renewalsInView } from './recurringBills'
import { aheadText, capitalise, overText, paceDetail, paceStatus, reasonText } from '../formatting/paceLabels'
import { potSum, weekFigures } from './potSum'
import { justBroughtIn, type BroughtIn } from './bringIn'
import { monthSummary, summaryMonth, type MonthSummary } from './monthSummary'
import { reviewFlow, type ReviewFlow } from './reviewFlow'
import { uncheckedRuleSorts } from './cardSorting'

/**
 * Home (audit 3 PR 10, month-health PR 6, D14): a dated verdict, one card per Tracked pot, the Amex bill, Bills, Saving
 * and Plan, and one To do list ordered by when it matters (its top 3 on Home, all of it, with heads-ups, Coming up and
 * Done, in the To do sheet). Pure: it maps `homeMonths()` and the payday plans into rows and never recomputes the
 * stage, settle or pace rules.
 */

/** Where a row opens. */
export type HomeTarget =
  | { view: 'plan'; reviewPersonId?: string; editItemId?: string; month?: string }
  | { view: 'month'; month: string; potId?: string; close?: boolean }
  | { view: 'spending'; section: 'sort' | 'statements'; statementKey?: string; bringIn?: boolean }
  | { view: 'settings'; section: 'accounts' }
  /** Home's own Renewal sheet for a yearly bill's renewal on `date`. */
  | { view: 'renewal'; itemId: string; date: string }
  /** Go through them (W12), over Home: one waiting group's rows. */
  | { view: 'go-through'; on: WaitingOn }

/** Where Home sends a row it doesn't open itself (it opens the Renewal sheet and the go-through). */
export type AppHomeTarget = Exclude<HomeTarget, { view: 'renewal' } | { view: 'go-through' }>

export type InboxKind = 'plan' | 'settle' | 'close' | 'fund' | 'sort' | 'waiting' | 'set-aside' | 'pay-back' | 'bring-in' | 'final-export' | 'over-plan' | 'review-accounts' | 'pace' | 'renewal'
export type InboxTask = {
  key: string
  kind: InboxKind
  title: string
  meta: string
  trailing?: string
  trailingMeta?: string
  /** A small chip instead of a figure: "Ended 31 Oct". */
  chip?: string
  tone?: 'warning' | 'critical'
  /** YYYY-MM-DD the task is due by; orders the list. */
  due?: string
  target: HomeTarget
  progress?: Array<{ personId: string; name: string; done: number; total: number }>
  /** Beside the progress: "1 changed since ticked". */
  note?: string
  /** Under the progress: "£7,700.00 in all · Ada’s £4,200.00 landed Fri 27 Nov · Ben’s £3,500.00 lands Mon 30 Nov". */
  landed?: string
}
/**
 * The payday card (D10): from the day next month's first pay lands until the 1st, while its steps aren't all ticked.
 * It stands in for that month's Fund row.
 */
export type PaydayCard = {
  month: string
  /** The household's pay for the month, each person's arrival, and the text that says what has landed. */
  totalPence: number
  arrivals: Arrival[]
  landed: string
  progress: NonNullable<InboxTask['progress']>
  done: number
  total: number
  changed: number
  target: HomeTarget
}
export type Upcoming = { key: string; date: string; title: string; meta?: string; target?: HomeTarget }
export type StripFigure = { value: string; sub?: string; detail?: string; detailTone?: 'warning' | 'critical'; tone?: 'critical' }
/** A Tracked pot's card (D14): what's left, where it stands against pace, and the week's allowance. */
export type PotCard = {
  key: string
  name: string
  /** "£23.87 left", "£12.83 over". */
  value: string
  /** "On track", "£102 ahead · runs out ~Sat 21 Nov", "£12.83 over · covered when November closes". */
  status: string
  tone?: 'warning' | 'critical'
  /** Rule sorts nobody has checked yet that count in this pot's figure (audit 7, G4): "Includes 2 to check". */
  toCheck?: number
  /** "This week £140.00 · to Sun 22 Nov". Current month only. */
  week?: string
  target: HomeTarget
}
/** The Bills and Saving tiles: one figure, one line under it. */
export type GroupTile = { label: string; value: string; sub: string; detail: string; target: HomeTarget }
export type HomeInbox = {
  strip: { plan: StripFigure; card?: StripFigure & { name: string } }
  /** The month's one line, from the Tracked pots (§3): "Groceries £12.83 over. Going out on track." */
  verdict?: string
  /** "How did October go?" (PR 11, P8): leads from close until Seen it, or the 7th. This month's view only. */
  summary?: MonthSummary
  /** "Just brought in" (PR 7): what the latest bring-in did, for the day it was done and the two after. This month only. */
  broughtIn?: BroughtIn
  pots: PotCard[]
  bills?: GroupTile
  saving?: GroupTile
  todo: InboxTask[]
  headsUp: InboxTask[]
  comingUp: Upcoming[]
  done: InboxTask[]
  /** "In progress · 19 days left". */
  stage: string
  firstRun: boolean
  /** Next month's payday card, from its first payday to the 1st. */
  payday?: PaydayCard
  /**
   * The Amex review route card (audit 7, H-1, G3): this month, while a review step has work. It stands in for the Sort,
   * Waiting, Set aside, Pay back and Bring in rows, and for a Settle row whose bill can't be paid yet.
   */
  review?: ReviewRoute
}
/** A month-end stage around the Amex review (G3): only the review is live for now; the rest are drawn dashed. */
export type RouteStage = { key: string; title: string; sub: string; state: 'now' | 'later' }
export type ReviewRoute = {
  flow: ReviewFlow
  /** The To do rows the card stands in for: Sort, Waiting, Set aside, Pay back, Bring in, and a Settle row whose bill can't be paid yet. */
  replaces: string[]
  /** The month-end stages, in the month's last week; absent before. */
  stages?: RouteStage[]
}
const REPLACED = new Set<InboxKind>(['sort', 'waiting', 'set-aside', 'pay-back', 'bring-in'])
/** The month-end stages show from this many days before the month ends. */
export const MONTH_END_DAYS = 7
type Options = {
  month: string
  today?: string
  /** "Groceries · Monzo Joint": pages name destinations; the domain doesn't. */
  nameDestination?: (destination: BudgetDestination) => string
  nameAccount?: (accountId: string) => string
}

const pounds = (pence: number) => formatGBP(pence / 100)
const monthName = (month: string) => formatMonth(month).split(' ')[0]!
const plural = (count: number, word: string) => `${count} ${count === 1 ? word : `${word}s`}`
const statementName = (closeDate: string) => `${monthName(closeDate.slice(0, 7))} statement`
/** How far ahead Coming up looks. */
export const COMING_UP_DAYS = 45
/** Next month's payday steps join To do this many days before its money arrives. */
export const FUND_AHEAD_DAYS = 7

/**
 * The To do order: by due date first, then the everyday card work, then plan fixes. Waiting rows come straight after
 * Sort and before Set aside (WP10): decisions before transfers, and Spending's Set aside band leads anyway (W8).
 */
const RANK: Record<InboxKind, number> = { plan: 0, settle: 1, 'final-export': 1, close: 2, fund: 3, sort: 4, waiting: 5, 'set-aside': 6, 'pay-back': 6, 'bring-in': 7, 'over-plan': 8, 'review-accounts': 9, pace: 10, renewal: 7 }
const order = (a: InboxTask, b: InboxTask) => RANK[a.kind] - RANK[b.kind] || (a.due ?? '').localeCompare(b.due ?? '') || a.key.localeCompare(b.key)

/** The payday steps for a month, per person: the same plans and ticks as Month. */
function fundingFor(document: BudgetDocument, month: string, today: string) {
  const ids = document.household.adults.map(person => person.id)
  const items = resolveBudget(document.budget, month).items
  const transfers = budgetTransfers(document.budget, ids, month, items)
  let instructions: TransferInstructions | undefined
  try { instructions = buildTransferInstructions(document, month) } catch { /* Month explains it; Home has no steps. */ }
  const plans = paydayPlans(document, month, orderTransferAccounts(transfers.accounts, instructions, document.budget.accounts, ids, new Map()), instructions)
  const ticks = document.ticks?.[month]
  // The household's joint pot moves (D6) count as one more row: "Either of you 0 of 5".
  const people = [...plans.people.map(plan => ({ personId: plan.personId, ...personProgress(plan, ticks) })), { personId: HOUSEHOLD, ...householdProgress(plans, ticks) }].filter(row => row.total > 0)
  const arrivals = paydayArrivals(document, transfers, month, today)
  return { transfers, items, plans, people, arrivals }
}

export function homeInbox(document: BudgetDocument, { month, today = localDate(), nameDestination = () => 'Pot', nameAccount = () => 'Account' }: Options): HomeInbox {
  const adults = document.household.adults
  const name = (personId: string) => personId === HOUSEHOLD ? 'Either of you' : adults.find(person => person.id === personId)?.name ?? 'Someone'
  const reasonName = (on: WaitingOn) => on.kind === 'discuss' ? 'To discuss' : `Ask ${name(on.personId)}`
  const tracker = cardTracker(document)
  const card = tracker.cards[0]
  const todo: InboxTask[] = [], headsUp: InboxTask[] = [], done: InboxTask[] = [], comingUp: Upcoming[] = []
  const current = fundingFor(document, month, today)
  const planned = current.items.reduce((sum, item) => sum + item.amountPence, 0)
  const firstRun = planned === 0

  // ——— Strip: Plan ———
  const people = current.transfers.people.map(row => ({ ...row, gap: row.availablePence - row.plannedPence }))
  const overPence = planned - current.transfers.availablePence
  const personText = (row: typeof people[number]) => `${name(row.personId)} ${row.gap < 0 ? `${pounds(-row.gap)} over` : row.gap > 0 ? `${pounds(row.gap)} unassigned` : 'balanced'}`
  const plan: StripFigure = firstRun ? { value: `Nothing planned for ${monthName(month)} yet` }
    : { value: overPence > 0 ? `${pounds(overPence)} over` : overPence < 0 ? `${pounds(-overPence)} unassigned` : 'Balanced', ...overPence > 0 ? { tone: 'critical' as const } : {},
      detail: adults.length > 1 ? people.map(personText).join(' · ') : `${pounds(planned)} of ${pounds(current.transfers.availablePence)}` }

  // ——— Pot cards and the verdict: Tracked pots only (D3, D4) ———
  const figures = card && !firstRun ? monthSpending(document, month, today) : undefined
  // The pot's own name ("Groceries"), without its account.
  const shortName = (destination: BudgetDestination) => nameDestination(destination).split(' · ')[0]!
  const tracked = figures?.rows.filter(row => row.kind === 'tracked' && row.destination.kind === 'pot' && ['over', 'ahead', 'on-track', 'left'].includes(row.status)) ?? []
  // G4: a pot's figure that rests on rule sorts nobody has checked says so.
  const unchecked = uncheckedRuleSorts(tracker).filter(row => monthOf(row.date) === month)
  const pots: PotCard[] = !figures ? [] : tracked.map(row => {
    const toCheck = unchecked.filter(item => item.sort!.lines.some(line => sameDestination(line.destination, row.destination))).length
    const week = row.status !== 'left' && figures.when === 'current' ? weekFigures(row.leftPence, month, today) : undefined
    return {
      key: row.key, name: shortName(row.destination), value: row.leftPence < 0 ? overText(-row.leftPence) : `${pounds(row.leftPence)} left`,
      status: row.status === 'left' ? '' : paceStatus(row, figures), ...row.needsCare ? { tone: row.status === 'over' ? 'critical' as const : 'warning' as const } : {},
      ...week ? { week: `${week.label} ${pounds(week.pence)}${week.pence ? ` · to ${dayDate(week.through)}` : ' · nothing to spend'}` } : {},
      ...toCheck ? { toCheck } : {},
      target: { view: 'month', month, ...row.destination.kind === 'pot' ? { potId: row.destination.potId } : {} },
    }
  })
  let cardFigure: HomeInbox['strip']['card']
  if (card) {
    // The bill (D1): the oldest unpaid one until its Pay tick, then the open one, named by its month.
    const bill = card.setAside ? homeBill(document, today) : null
    const close = bill?.closeDate ?? closeDateFor(today, card.closeDay)
    const summary = statementSummary(document, bill?.statementKey ?? statementKey(card.id, close), today)
    const open = bill ? bill.open : true
    const pot = card.setAside && document.budget.pots.find(row => row.id === card.setAside!.potId)
    cardFigure = { name: card.name, value: pounds(bill?.billPence ?? summary?.totalPence ?? 0), sub: `${monthName(close.slice(0, 7))} bill${open ? ' so far' : ''}`,
      detail: [bill && pot ? bill.covered ? 'covered' : `${pounds(bill.inPotPence)} in ${potPhrase(pot.name)}` : '', bill?.waiting ? `${pounds(bill.waitingPence)} waiting` : '', bill?.expectingBackPence ? `${pounds(bill.expectingBackPence)} expecting back` : '', open ? `closes ${dayDate(close)}` : summary ? `due ${dayDate(summary.dueDate)}` : ''].filter(Boolean).join(' · ') }
  }

  // ——— First run: plan the month first ———
  if (firstRun) todo.push({ key: 'plan', kind: 'plan', title: `Plan ${monthName(month)}`, meta: 'Add what the household pays for each month', target: { view: 'plan' } })

  // ——— The card's months (homeMonths) ———
  const months: HomeMonth[] = card ? homeMonths(document, today) : []
  const lastImportAt = [...tracker.imports].reverse()[0]?.at
  const lastDone = lastImportAt ? `Last done ${dayDate(localDate(new Date(lastImportAt)))}` : 'Nothing brought in yet'
  const closesSoon = new Set<string>()
  const mapTask = (task: HomeTask, role: HomeMonth['role']) => {
    const statement = task.statementKey ? statementSummary(document, task.statementKey, today) : null
    const closeDate = task.statementKey ? parseStatementKey(task.statementKey)?.closeDate : undefined
    switch (task.kind) {
      case 'sorted': {
        if (task.done) done.push({ key: task.key, kind: 'close', title: `All ${monthName(task.month)} transactions sorted`, meta: '', target: { view: 'month', month: task.month, close: true } })
        // Not done yet: Close <Month> says what's missing (its meta below).
        return
      }
      case 'close': {
        const target: HomeTarget = { view: 'month', month: task.month, close: true }
        if (task.done) { done.push({ key: task.key, kind: 'close', title: `${monthName(task.month)} closed`, meta: '', target }); return }
        todo.push({ key: task.key, kind: 'close', title: `Close ${monthName(task.month)}`, meta: closeMeta(document, task.month, today, nameDestination, reasonName), chip: `Ended ${dayDate(lastDayOf(task.month)).slice(4)}`, due: lastDayOf(task.month), target })
        return
      }
      case 'settle': {
        if (!statement || !closeDate) return
        const target: HomeTarget = { view: 'spending', section: 'statements', statementKey: task.statementKey }
        if (task.done) { done.push({ key: task.key, kind: 'settle', title: `${statementName(closeDate)} settled`, meta: '', target }); return }
        // An open statement is Coming up, and one waiting for its final export asks for that instead.
        if (statement.open || !statement.complete) return
        const check = statement.summaryCheck ? statement.summaryCheck.matches ? ' · matches Amex’s summary' : ' · doesn’t match Amex’s summary' : ''
        todo.push({ key: task.key, kind: 'settle', title: `Settle the ${statementName(closeDate)}`, meta: `${statement.toSort || statement.waiting ? [statement.toSort ? `${statement.toSort} to sort` : '', statement.waiting ? `${statement.waiting} waiting` : ''].filter(Boolean).join(' · ') : `All ${statement.transactions} sorted`}${check}`, trailing: pounds(statement.totalPence), trailingMeta: `due ${dayDate(statement.dueDate)}`, due: statement.dueDate, target })
        return
      }
      case 'final-export':
        if (!closeDate) return
        todo.push({ key: task.key, kind: 'final-export', title: `Bring in the final ${monthName(closeDate.slice(0, 7))} export`, meta: `${card!.name} can export past periods. This checks it’s all here.`, ...statement ? { trailingMeta: `due ${dayDate(statement.dueDate)}`, due: statement.dueDate } : {}, target: { view: 'spending', section: 'statements', statementKey: task.statementKey } })
        return
      case 'bring-in':
        todo.push({ key: task.key, kind: 'bring-in', title: `Bring in ${card!.name} transactions`, meta: lastDone, target: { view: 'spending', section: 'sort', bringIn: true } })
        return
      case 'closes-soon':
        if (task.statementKey) closesSoon.add(task.statementKey)
        return
      case 'move': {
        const owner = tracker.cards.find(row => row.id === task.cardId)
        const pot = document.budget.pots.find(row => row.id === owner?.setAside?.potId)
        const phrase = potPhrase(pot?.name ?? owner?.name ?? 'card')
        const amount = task.amountPence ?? 0
        todo.push({ key: task.key, kind: 'set-aside', title: amount < 0 ? `Take money back out of ${phrase}` : `Set aside in ${phrase}`, meta: `${plural(task.count ?? 0, 'transaction')} sorted since the last move`, trailing: pounds(Math.abs(amount)), target: { view: 'spending', section: 'sort' } })
        return
      }
      case 'pay-back': {
        // Rows the buffer covered at Pay, sorted since (W11): their pots pay it back. Straight after Set aside (same rank, key order).
        const owed = frontsOwed(document, today).find(row => row.front.statementKey === task.statementKey)
        const owner = tracker.cards.find(row => row.id === task.cardId)
        if (!owed || !owner || !task.statementKey) return
        const after = owed.owedPence - owed.toMovePence
        const still = after > 0 ? ` · ${pounds(after)} still owed${owed.unsorted ? ` for ${owed.unsorted} ${owed.waiting === owed.unsorted ? 'waiting' : 'not sorted yet'}` : ''}` : ''
        todo.push({ key: task.key, kind: 'pay-back', title: `Pay ${sameDestination(owed.front.source, bufferSource(owner)) ? 'the buffer' : shortName(owed.front.source)} back`, meta: `For the ${monthName((parseStatementKey(task.statementKey)?.closeDate ?? '').slice(0, 7))} bill · ${plural(task.count ?? 0, 'transaction')} sorted${still}`, trailing: pounds(task.amountPence ?? 0), target: { view: 'spending', section: 'sort' } })
        return
      }
      case 'gap': {
        // Checking the Amex pot (card-tracker-rules): extra to move to the card's buffer, or short of what its bills need.
        const owner = tracker.cards.find(row => row.id === task.cardId)
        const pot = document.budget.pots.find(row => row.id === owner?.setAside?.potId)
        if (!owner || !pot) return
        const phrase = potPhrase(pot.name)
        const gap = task.amountPence ?? 0
        const checked = potBalance(document, pot.id, today).checked
        const buffer = gapDestination(owner)
        // What to do first (phones cut the meta short), then when it was checked.
        todo.push({ key: task.key, kind: 'set-aside', tone: 'warning', title: gap > 0 ? `Move extra out of ${phrase}` : `${capitalise(phrase)} is short`,
          meta: [gap > 0 ? `To ${buffer.kind === 'account' ? nameAccount(buffer.accountId) : nameDestination(buffer)}` : 'Less than its bills need', checked ? `checked ${dayDate(localDate(new Date(checked.at)))}` : ''].filter(Boolean).join(' · '),
          trailing: pounds(Math.abs(gap)), target: { view: 'month', month: task.month, potId: pot.id } })
        return
      }
      case 'transfers':
        // Next month's steps, once started: the Fund rows below cover them.
        if (task.done && role === 'next') done.push({ key: task.key, kind: 'fund', title: `${monthName(task.month)} funded`, meta: '', target: { view: 'month', month: task.month } })
        return
    }
  }
  // A statement's settle task comes from every unsettled month with spend on it (October and November both sit on the
  // 25 Oct–24 Nov statement), so each task is listed once, from the oldest month.
  const mapped = new Set<string>()
  for (const row of months) if (row.role !== 'settled') for (const task of row.tasks) {
    if (mapped.has(task.key)) continue
    mapped.add(task.key)
    mapTask(task, row.role)
  }

  // ——— Sort: anything waiting to be sorted ———
  const toSort = transactionsToSort(tracker)
  if (card && toSort.length) todo.push({ key: 'sort', kind: 'sort', title: `Sort ${plural(toSort.length, `${card.name} transaction`)}`, meta: lastImportAt ? `Brought in ${dayDate(localDate(new Date(lastImportAt)))}` : 'Added by hand', trailing: pounds(toSort.reduce((sum, row) => sum + row.amountPence, 0)), target: { view: 'spending', section: 'sort' } })

  // ——— Waiting: a row per reason, opening its go-through over Home (W12) ———
  // The key keeps the groups in their own order (the cardholder's first, To discuss last) when the list is sorted.
  if (card) transactionsWaiting(document).forEach((group, index) => todo.push({
    key: `waiting:${index}:${group.key}`, kind: 'waiting', title: waitingTitle(group, name), meta: waitingMeta(group, today), trailing: pounds(group.totalPence), target: { view: 'go-through', on: group.on },
  }))

  // ——— Fund: this month after its payday, and next month a week before (or once started) ———
  const fund = (target: string, data: ReturnType<typeof fundingFor>) => {
    const total = data.people.reduce((sum, row) => sum + row.total, 0), doneSteps = data.people.reduce((sum, row) => sum + row.done, 0)
    if (!total) return
    const changed = data.people.reduce((sum, row) => sum + row.changed, 0)
    if (doneSteps === total) { if (target === month) done.push({ key: `fund:${target}`, kind: 'fund', title: `${monthName(target)} funded`, meta: `All ${plural(total, 'step')} ticked`, target: { view: 'month', month: target } }); return }
    const arrives = moneyArrivesDates(document, target)[0]
    const started = doneSteps > 0 || changed > 0
    if (target !== month && !started && !(arrives && daysBetween(today, arrives) <= FUND_AHEAD_DAYS)) return
    todo.push({
      key: `fund:${target}`, kind: 'fund', title: `Fund ${monthName(target)}`,
      meta: [data.people.map(row => `${name(row.personId)} ${row.done} of ${row.total}`).join(' · '), changed ? `${changed} changed since ticked` : ''].filter(Boolean).join(' · '),
      trailing: plural(total, 'step'), due: arrives ?? firstDayOf(target), target: { view: 'month', month: target }, ...changed ? { note: `${changed} changed since ticked` } : {},
      progress: data.people.map(row => ({ personId: row.personId, name: name(row.personId), done: row.done, total: row.total })),
      ...data.arrivals.length ? { landed: landedText(data.arrivals, data.transfers.availablePence, name) } : {},
    })
  }
  if (!firstRun) fund(month, current)
  const next = shiftMonth(month, 1)
  const nextFunding = fundingFor(document, next, today)
  // From next month's first payday to the 1st its steps lead as a card instead of a Fund row (D10).
  let payday: PaydayCard | undefined
  const nextTotal = nextFunding.people.reduce((sum, row) => sum + row.total, 0), nextDone = nextFunding.people.reduce((sum, row) => sum + row.done, 0)
  const firstArrival = moneyArrivesDates(document, next)[0]
  if (month === monthOf(today) && nextTotal && nextDone < nextTotal && firstArrival && firstArrival <= today) {
    payday = {
      month: next, totalPence: nextFunding.transfers.availablePence, arrivals: nextFunding.arrivals, landed: landedText(nextFunding.arrivals, nextFunding.transfers.availablePence, name),
      progress: nextFunding.people.map(row => ({ personId: row.personId, name: name(row.personId), done: row.done, total: row.total })), done: nextDone, total: nextTotal,
      changed: nextFunding.people.reduce((sum, row) => sum + row.changed, 0), target: { view: 'month', month: next },
    }
  } else fund(next, nextFunding)

  // ——— The verdict (§3): over first, worst first, then ahead, then the rest. On an overlap day it names its month (D10). ———
  const verdictRows = tracked.filter(row => row.needsCare).sort((a, b) => a.status === b.status ? (a.status === 'over' ? a.leftPence - b.leftPence : (b.aheadPence ?? 0) - (a.aheadPence ?? 0)) : a.status === 'over' ? -1 : 1)
  const fine = tracked.filter(row => !row.needsCare)
  const joinNames = (names: string[]) => names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]!
  const sentences = [
    ...verdictRows.map(row => `${shortName(row.destination)} ${row.status === 'over' ? overText(-row.leftPence) : `${aheadText(row.aheadPence ?? 0)} of pace`}`),
    ...!fine.length ? [] : payday ? fine.map(row => `${shortName(row.destination)} ${pounds(row.leftPence)} left`) : [`${joinNames(fine.map(row => shortName(row.destination)))} on track`],
  ]
  const verdict = sentences.length && figures?.when !== 'future' ? `${payday ? `${monthName(month)}: ` : ''}${sentences.join('. ')}.` : undefined

  // ——— Bills and Saving: a tile each, from the pots of those kinds (D14) ———
  // From the plan, not the spending rows: a Saving pot with nothing spent from it has no row.
  const plannedPots = plannedByDestination(document, month)
  const ofKind = (kind: 'carries-over' | 'saving') => card && !firstRun ? [...plannedPots.values()].flatMap(({ destination, pence }) => destination.kind === 'pot' && pence > 0 && potKind(document, destination.potId) === kind ? [{ destination, potId: destination.potId, pence, due: figures?.rows.find(row => row.key === `pot:${destination.potId}`)?.duePence ?? 0 }] : []) : []
  const groupTarget = (rows: Array<{ potId: string }>): HomeTarget => ({ view: 'month', month, ...rows.length === 1 ? { potId: rows[0]!.potId } : {} })
  const billRows = ofKind('carries-over'), savingRows = ofKind('saving')
  const sumPence = (rows: Array<{ pence: number; due: number }>, pick: 'pence' | 'due') => rows.reduce((sum, row) => sum + row[pick], 0)
  const spares = billRows.map(row => potSum(document, row.potId, month, today).sparePence)
  const bills: GroupTile | undefined = billRows.length ? {
    label: 'Bills', value: pounds(sumPence(billRows, 'pence')), sub: `planned for ${monthName(month)}`, target: groupTarget(billRows),
    detail: [sumPence(billRows, 'due') > 0 ? `${pounds(sumPence(billRows, 'due'))} still to go out` : 'All gone out', spares.every(spare => spare !== undefined) ? `${pounds(spares.reduce<number>((sum, spare) => sum + spare!, 0))} spare` : ''].filter(Boolean).join(' · '),
  } : undefined
  const saving: GroupTile | undefined = savingRows.length ? {
    label: 'Saving', value: pounds(sumPence(savingRows, 'pence')), sub: `put by in ${monthName(month)}`, target: groupTarget(savingRows),
    detail: savingRows.map(row => shortName(row.destination)).join(' · '),
  } : undefined

  // ——— Plan fixes ———
  const overPeople = people.filter(row => row.gap < 0)
  if (!firstRun && (overPence > 0 || adults.length > 1 && overPeople.length)) {
    const worstPerson = [...overPeople].sort((a, b) => a.gap - b.gap)[0]
    todo.push({ key: 'over-plan', kind: 'over-plan', title: 'Bring the plan back to Available', meta: adults.length > 1 ? overPeople.map(personText).join(' · ') : `${pounds(planned)} planned of ${pounds(current.transfers.availablePence)}`,
      trailing: `${pounds(overPence > 0 ? overPence : overPeople.reduce((sum, row) => sum - row.gap, 0))} over`, tone: 'critical', target: { view: 'plan', ...worstPerson ? { reviewPersonId: worstPerson.personId } : {} } })
  }
  if (current.plans.needsReview.length) {
    const count = current.plans.needsReview.length
    todo.push({ key: 'review-accounts', kind: 'review-accounts', title: `${plural(count, 'account')} ${count === 1 ? 'needs' : 'need'} review`, meta: `${current.plans.needsReview.map(row => nameAccount(row.accountId)).join(' · ')}. Their steps wait until it’s fixed.`, target: { view: 'month', month } })
  }

  // ——— Renewals: a yearly bill renewing within its reminder, or passed unanswered in the last 4 weeks ———
  const paidBy = (bill: { paidBy: 'direct-debit' | 'card'; cardId?: string }, tracked: boolean) => bill.paidBy === 'direct-debit' ? 'Direct debit'
    : tracked ? `Card · ${tracker.cards.find(row => row.id === bill.cardId)?.name ?? 'card'}` : 'Card'
  const renewals = renewalsInView(document, today)
  for (const row of renewals) {
    const target: HomeTarget = { view: 'renewal', itemId: row.item.id, date: row.date }
    const key = `renewal:${row.item.id}:${row.date}`
    if (row.answered) { done.push({ key, kind: 'renewal', title: `${row.item.name} price checked`, meta: `Renews ${shortDate(row.date)}`, target }); continue }
    todo.push({ key, kind: 'renewal', title: `${row.item.name} ${row.late ? 'renewed' : 'renews'} ${shortDate(row.date)}`,
      meta: [renewalWhen(row.date, today), `${pounds(row.item.entryAmountPence)} a year`, paidBy(row.bill, row.tracked)].join(' · '), due: row.date, target, ...row.late ? { tone: 'warning' as const } : {} })
  }

  // ——— Heads-up: pots over or ahead of pace this month ———
  // The second line says why (F3): "Mostly Tesco £303.38 · runs out ~Sat 21 Nov".
  for (const { row, reason } of figures ? needsALook(document, figures) : []) headsUp.push({
    key: `pace:${row.key}`, kind: 'pace', tone: 'warning',
    title: `${nameDestination(row.destination)} ${row.leftPence < 0 ? overText(-row.leftPence) : `${aheadText(row.aheadPence ?? 0)} of pace`}`,
    meta: capitalise([reason ? reasonText(reason) : '', paceDetail(row, figures!)].filter(Boolean).join(' · ')) || 'Spending faster than planned',
    ...row.leftPence >= 0 ? { trailing: `${pounds(row.leftPence)} left` } : {},
    target: { view: 'month', month, ...row.destination.kind === 'pot' ? { potId: row.destination.potId } : {} },
  })

  // ——— Coming up: the next 45 days ———
  const until = addDays(today, COMING_UP_DAYS)
  const within = (date: string) => date >= today && date <= until
  for (const each of tracker.cards) {
    const close = closeDateFor(today, each.closeDay)
    const key = statementKey(each.id, close)
    const summary = statementSummary(document, key, today)
    const soFar = summary?.totalPence ? `${pounds(summary.totalPence)} so far` : undefined
    if (within(close)) comingUp.push({ key: `closes:${key}`, date: close, title: `${statementName(close)} closes`, meta: closesSoon.has(key) ? ['Tomorrow', soFar].filter(Boolean).join(' · ') : soFar, target: { view: 'spending', section: 'sort' } })
    const due = addDays(close, each.dueDaysAfterClose)
    if (within(due)) comingUp.push({ key: `due:${key}`, date: due, title: `${statementName(close)} due`, target: { view: 'spending', section: 'statements', statementKey: key } })
  }
  for (const source of document.budget.incomeSources) {
    if (source.type !== 'employment' || !source.payday || !adults.some(person => person.id === source.personId)) continue
    for (const forMonth of [monthOf(today), shiftMonth(monthOf(today), 1), shiftMonth(monthOf(today), 2)]) {
      const date = moneyArrives(forMonth, source.payday)
      if (!within(date) || comingUp.some(row => row.key === `pay:${source.personId}:${forMonth}`)) continue
      comingUp.push({ key: `pay:${source.personId}:${forMonth}`, date, title: `${name(source.personId)}’s pay arrives`, meta: `${monthName(forMonth)}’s money`, target: { view: 'month', month: forMonth } })
    }
  }
  const nextBudget = resolveBudget(document.budget, next)
  if (nextBudget.hasExplicitBudget && within(firstDayOf(next))) {
    const before = current.items
    const added = nextBudget.items.filter(item => !before.some(old => old.id === item.id))
    comingUp.push({ key: `budget:${next}`, date: firstDayOf(next), title: `${monthName(next)} budget: ${added.length ? 'new items' : 'changes'}`, meta: added.length ? [...added.slice(0, 3).map(item => item.name), ...added.length > 3 ? [`${added.length - 3} more`] : []].join(', ') : 'Changes apply from this month', target: { view: 'plan' } })
  }
  // Bills in the next 7 days, less a renewal already asking on To do.
  const asking = new Set(renewals.filter(row => !row.answered).map(row => `${row.item.id}:${row.date}`))
  for (const bill of billsAhead(document, today)) {
    if (asking.has(`${bill.itemId}:${bill.date}`)) continue
    comingUp.push({ key: `bill:${bill.itemId}:${bill.date}`, date: bill.date, title: `${bill.name} · ${pounds(bill.amountPence)}`, meta: `${paidBy(bill, bill.tracked)} · ${shortName(bill.destination)}`,
      ...bill.destination.kind === 'pot' ? { target: { view: 'month' as const, month: monthOf(bill.date), potId: bill.destination.potId } } : {} })
  }
  comingUp.sort((a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key))

  const daysLeft = daysBetween(today, lastDayOf(monthOf(today)))
  const stage = month === monthOf(today) ? `In progress · ${plural(daysLeft, 'day')} left` : month < monthOf(today) ? 'Ended' : 'Upcoming'
  const broughtIn = card && month === monthOf(today) ? justBroughtIn(document, today) : null
  const lead = card && month === monthOf(today) ? summaryMonth(document, today) : null
  const summary = lead ? monthSummary(document, lead, today) : null

  // ——— The Amex review route card (audit 7, PR 3) ———
  const flow = card && month === monthOf(today) && !firstRun ? reviewFlow(document, today) : null
  let review: ReviewRoute | undefined
  // Work beyond today's bring-in: a step to do (Waiting can wait), or the Bring in row (the last import is 3 days old).
  const reviewWork = !!flow && (flow.steps.some(step => step.id !== 'bring-in' && step.id !== 'waiting' && step.state !== 'done') || todo.some(task => task.kind === 'bring-in'))
  if (flow && reviewWork) {
    const nextMonth = shiftMonth(month, 1)
    const paidOn = comingUp.find(row => row.key.startsWith('pay:') && row.key.endsWith(`:${nextMonth}`))
    const bill = statementKeysFor(document, flow.card.id, today)
    const stages: RouteStage[] | undefined = daysBetween(today, lastDayOf(month)) < MONTH_END_DAYS ? [
      { key: 'review', title: 'Amex review', sub: '', state: 'now' },
      { key: 'close', title: `Close ${monthName(month)}`, sub: 'Covers and leftovers', state: 'later' },
      { key: 'next', title: `Review ${monthName(nextMonth)}`, sub: 'Check the amounts', state: 'later' },
      { key: 'payday', title: 'Payday transfers', sub: paidOn ? dayDate(paidOn.date) : 'On payday', state: 'later' },
      { key: 'settle', title: `Settle ${flow.card.name}`, sub: bill ? `By ${dayDate(bill.dueDate)}` : 'When the bill closes', state: 'later' },
    ] : undefined
    // The route card stands in for these rows (`homeTodo`); a Settle row stays once its bill can be paid.
    const replaces = todo.filter(task => REPLACED.has(task.kind) || task.kind === 'settle' && task.target.view === 'spending' && !!task.target.statementKey && !statementSummary(document, task.target.statementKey, today)?.ready).map(task => task.key)
    review = { flow, replaces, ...stages ? { stages } : {} }
  }
  return { strip: { plan, ...cardFigure ? { card: cardFigure } : {} }, ...summary ? { summary } : {}, ...verdict ? { verdict } : {}, ...broughtIn ? { broughtIn } : {}, pots, ...bills ? { bills } : {}, ...saving ? { saving } : {}, todo: todo.sort(order), headsUp, comingUp, done, stage, firstRun, ...payday ? { payday } : {}, ...review ? { review } : {} }
}

/** "In 3 weeks", "In 5 days", "Tomorrow", "Today", "6 days ago". */
function renewalWhen(date: string, today: string) {
  const days = daysBetween(today, date)
  if (days === 0) return 'Today'
  if (days === 1) return 'Tomorrow'
  if (days === -1) return 'Yesterday'
  if (days < 0) return `${-days} days ago`
  return days < 14 ? `In ${days} days` : `In ${Math.floor(days / 7)} weeks`
}

/** "Go through 4 with Ada", "2 to discuss" (W12). */
function waitingTitle(group: WaitingGroup, name: (personId: string) => string) {
  return group.on.kind === 'discuss' ? `${group.rows.length} to discuss` : `Go through ${group.rows.length} with ${name(group.on.personId)}`
}

/**
 * How long they've waited (from when they were marked, WP5), then which: "The oldest has waited 8 days · ZARA, BOOTS,
 * AMAZON and 1 more". The wait leads, since phones cut the meta short.
 */
function waitingMeta(group: WaitingGroup, today: string) {
  const oldest = group.rows.reduce((min, row) => row.waiting!.at < min ? row.waiting!.at : min, group.rows[0]!.waiting!.at)
  const days = Math.max(0, daysBetween(localDate(new Date(oldest)), today))
  const one = group.rows.length === 1
  const waited = days === 0 ? one ? 'Marked today' : 'All marked today' : one ? `Waited ${plural(days, 'day')}` : `The oldest has waited ${plural(days, 'day')}`
  const merchants = [...new Set(group.rows.map(row => row.merchant || row.description))]
  const which = merchants.length > 3 ? `${merchants.slice(0, 3).join(', ')} and ${merchants.length - 3} more` : merchants.join(', ')
  return `${waited} · ${which}`
}

/** "Groceries £88.58 over · 3 pots with money left", or what's still missing before it can close. */
function closeMeta(document: BudgetDocument, month: string, today: string, nameDestination: (destination: BudgetDestination) => string, reasonName: (on: WaitingOn) => string) {
  const plan = closeMonthPlan(document, month, today)
  if (!plan) return ''
  if (plan.readiness.toSort) return `${plural(plan.readiness.toSort, 'transaction')} to sort first`
  // "6 waiting · Ask Ada 4 · To discuss 2": what's holding it up, by reason (W10, W12).
  if (plan.readiness.waiting) return [`${plan.readiness.waiting} waiting`, ...transactionsWaiting(document).flatMap(group => {
    const count = group.rows.filter(row => monthOf(row.date) === month).length
    return count ? [`${reasonName(group.on)} ${count}`] : []
  })].join(' · ')
  if (!plan.readiness.postingsIn && !plan.readiness.allIn) return 'Waiting for late postings, or mark them all in'
  const pot = (potId: string) => nameDestination({ kind: 'pot', potId }).split(' · ')[0]
  const over = plan.overspends.length === 1 ? `${pot(plan.overspends[0]!.potId)} ${pounds(plan.overspends[0]!.overPence)} over` : plan.overspends.length ? `${plural(plan.overspends.length, 'pot')} over` : 'Nothing over'
  return `${over} · ${plural(plan.leftovers.length, 'pot')} with money left`
}

/** To do as Home lists it: without the rows the Amex review route card stands in for. */
export const homeTodo = (inbox: Pick<HomeInbox, 'todo' | 'review'>) => inbox.review ? inbox.todo.filter(task => !inbox.review!.replaces.includes(task.key)) : inbox.todo

/** The sidebar's Home count: every To do row Home lists, heads-ups included, the payday card, and the Amex review as one. */
export const homeCount = (inbox: Pick<HomeInbox, 'todo' | 'headsUp' | 'payday' | 'review'>) => homeTodo(inbox).length + inbox.headsUp.length + (inbox.payday ? 1 : 0) + (inbox.review ? 1 : 0)

/** The latest closed bill not settled yet, for "Settle Amex · By Sat 19 Dec". */
function statementKeysFor(document: BudgetDocument, cardId: string, today: string) {
  const tracker = cardTracker(document)
  const keys = [...new Set([...tracker.transactions.map(row => row.statementKey), ...Object.keys(tracker.statements)])].filter(key => key.startsWith(`${cardId}:`)).sort().reverse()
  return keys.map(key => statementSummary(document, key, today)).find(row => row && !row.open && !row.settled && row.transactions > 0) ?? null
}
