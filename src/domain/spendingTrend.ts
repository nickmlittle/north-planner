import type { BudgetDocument } from './budgetDocument'
import { cardTracker, daysBetween, daysInMonth, firstDayOf, isWaiting, lastDayOf, monthOf, needsSort, parseStatementKey, shiftMonth, statementWindow, type CardTracker } from './cardTracker'
import { countedTotals, heldOut, heldPence, type Held } from './expectingBack'
import { monthTransactions, PACE_AHEAD_MIN_PENCE, PACE_AHEAD_SHARE, plannedByDestination } from './monthFigures'
import { accountSide, potSide, type Side } from './ownership'
import { potGroup, potKind } from './potKinds'
import { monthBills, potBillTotals, type MonthBill } from './recurringBills'
import { reviewFlow } from './reviewFlow'

/**
 * Spending as a trend: a running total for the month, where it's heading, and how the sorted months did. Pence
 * throughout. This module must not import `cardSpending.ts`: `monthSpending` asks it for a pot's estimate.
 */

type Doc = Pick<BudgetDocument, 'budget' | 'card' | 'household' | 'ticks'>

/** What a trend is compared with: the average of two or three sorted months, the one sorted month, or an even pace. */
export type TrendComparison = { kind: 'usual' | 'month' | 'pace'; months: string[] }

export type TrendFigures = {
  /** Running total by day (index = day of the month, 0 = nothing yet), to the recorded day. Empty when nothing is recorded in the month. */
  runningPence: number[]
  /** The comparison's running total, day 0 to the month's last day. */
  comparisonPence: number[]
  comparison: TrendComparison
  /** Spent so far plus what the comparison adds from the recorded day. Absent with no sorted month, or nothing recorded yet. */
  estimatePence?: number
  plannedPence: number
  /** The running total at the recorded day: what `monthSpending` counts as spent, plus what the previous month's covers took. */
  spentPence: number
  /** What `heavy` and `overPence` were judged on: the estimate once any month is sorted, else an even pace. */
  basis: 'estimate' | 'pace'
  /** At least £10 and 10% of plan over it (the estimate), or past an even pace (no sorted month, current month only). Never with no plan. */
  heavy: boolean
  /** Over the plan, to the pound it is shown at, but not heavy. Estimate basis only. */
  close: boolean
  /** Signed: the estimate less the plan, or with an even pace what's spent less what an even pace would have spent. */
  overPence: number
  /** The month is fully recorded: its line runs to the last day, with no dot or estimate to draw. */
  ended: boolean
  /** Days of the month after the recorded day (the whole month when nothing is recorded). */
  daysLeft: number
}

export type PotTrend = TrendFigures

export type SideTrend = TrendFigures & {
  /** The side's tracked pots that have a plan or any spending, in budget order. */
  potIds: string[]
  heavyPotIds: string[]
  /** Each of those pots' own trend, in the same order. */
  pots: Array<{ potId: string; trend: PotTrend }>
  /** What was spent from the side's savings pots this month, for the ones with any. */
  savingsSpent: Array<{ potId: string; pence: number }>
  /** The month's rows still to sort or waiting on the card, less expected back. Only on the side that pays the card. */
  toSortPence: number
  /** What is still to sort could take the side over its plan: more than the room left, with nothing heavy yet. Drives the status and the sentence. */
  sortTips: boolean
  /** `undefined` once the month is fully recorded, or when nothing is recorded yet and the upload is fresh. */
  status: 'on-track' | 'attention' | 'stale' | undefined
  /** The side's bills to bills-and-savings pots: paid and all, and how many are still to come. */
  fixedCosts: { paidPence: number; allPence: number; toCome: number }
  /** Days of card spending not uploaded yet while the upload is behind, as the pot panel counts them; 0 when it is up to date. */
  missingDays: number
}

/** The newest day with card spending, as Home's "spending recorded to". */
export const recordedDay = (document: Doc, today: string): string | undefined => reviewFlow(document, today)?.bringIn.through

/** The earliest day any uploaded statement window starts. Manual entries never count. */
function uploadedFrom(tracker: CardTracker): string | undefined {
  const keys = new Set([...tracker.transactions.filter(row => !row.id.startsWith('manual:')).map(row => row.statementKey), ...tracker.imports.map(row => row.statementKey)])
  let from: string | undefined
  for (const key of keys) {
    const parsed = parseStatementKey(key)
    const closeDay = tracker.cards.find(card => card.id === parsed?.cardId)?.closeDay
    if (!parsed || !closeDay) continue
    const start = statementWindow(parsed.closeDate, closeDay).from
    if (!from || start < from) from = start
  }
  return from
}

function sortedBefore(tracker: CardTracker, recorded: string | undefined, month: string): string[] {
  const from = uploadedFrom(tracker)
  if (!from || !recorded) return []
  const found: string[] = []
  for (let back = 1; back <= 6 && found.length < 3; back++) {
    const earlier = shiftMonth(month, -back)
    const covered = from <= firstDayOf(earlier) && recorded >= lastDayOf(earlier)
    if (covered && !tracker.transactions.some(row => monthOf(row.date) === earlier && (needsSort(row) || isWaiting(row)))) found.push(earlier)
  }
  return found
}

/** Up to three fully sorted months within the six before `month`, newest first. */
export const sortedMonths = (document: Doc, month: string, today: string): string[] => sortedBefore(cardTracker(document), recordedDay(document, today), month)

type Context = {
  document: Doc
  month: string
  today: string
  length: number
  tracker: CardTracker
  held: Held
  /** The last day index of the month's line: -1 when nothing is recorded in it yet. */
  last: number
  sorted: string[]
  stale: boolean
  /** Days from the recorded day to today while stale. */
  missingDays: number
  cardId?: string
  payerSide?: Side
  bills: (month: string) => MonthBill[]
  planned: (month: string) => ReturnType<typeof plannedByDestination>
}

function context(document: Doc, month: string, today: string): Context {
  const tracker = cardTracker(document)
  const flow = reviewFlow(document, today)
  const recorded = flow?.bringIn.through
  const length = daysInMonth(month)
  const last = !recorded || recorded < firstDayOf(month) ? -1 : monthOf(recorded) > month ? length : Number(recorded.slice(8))
  const bills = new Map<string, MonthBill[]>(), planned = new Map<string, ReturnType<typeof plannedByDestination>>()
  return {
    document, month, today, length, tracker, held: heldOut(tracker, today), last, sorted: sortedBefore(tracker, recorded, month),
    // Without a card there is nothing to be behind on.
    stale: !!flow && !flow.bringIn.fresh,
    missingDays: flow && !flow.bringIn.fresh && recorded ? daysBetween(recorded, today) : 0,
    ...flow ? { cardId: flow.card.id, payerSide: accountSide(document, flow.card.payFromAccountId) } : {},
    bills: key => bills.get(key) ?? bills.set(key, monthBills(document, key, today)).get(key)!,
    planned: key => planned.get(key) ?? planned.set(key, plannedByDestination(document, key)).get(key)!,
  }
}

/**
 * A pot's running total for a month, to day index `last`: card spend on its day (less anything held as expected back),
 * the bills North assumes went out on theirs, and what the previous month's covers took, on the 1st. Anything dated
 * after `last` but already counted lands on the last day, so the end is what `monthSpending` counts.
 */
function running(ctx: Context, potId: string, month: string, last: number, withBills = true): number[] {
  if (last < 0) return []
  const key = `pot:${potId}`
  const steps = Array<number>(last + 1).fill(0)
  const put = (date: string, pence: number) => { steps[Math.min(Number(date.slice(8)), last)]! += pence }
  for (const row of monthTransactions(ctx.tracker, month)) put(row.date, countedTotals(row, ctx.held).get(key)?.pence ?? 0)
  if (withBills) for (const bill of ctx.bills(month)) if (bill.destination.kind === 'pot' && bill.destination.potId === potId) put(bill.date, potBillTotals([bill], potId).assumedPaidPence)
  for (const cover of ctx.tracker.months[shiftMonth(month, -1)]?.covers ?? []) if (cover.potId === potId && cover.source.kind === 'next-month') put(`${month}-01`, cover.amountPence)
  let total = 0
  return steps.map(step => total += step)
}

const at = (line: readonly number[], day: number) => line[Math.min(day, line.length - 1)] ?? 0
const sumLines = (lines: readonly (readonly number[])[], length: number) => Array.from({ length }, (_, day) => lines.reduce((sum, line) => sum + (line[day] ?? 0), 0))
const limitFor = (plannedPence: number) => Math.max(PACE_AHEAD_MIN_PENCE, plannedPence * PACE_AHEAD_SHARE)
/** Today's even-pace day: the days gone in the current month, none before it, all after. */
const paceDay = (ctx: Context) => ctx.month < monthOf(ctx.today) ? ctx.length : ctx.month > monthOf(ctx.today) ? 0 : Number(ctx.today.slice(8))

type PotFigures = TrendFigures & { expectedPence: number; hasBills: boolean }

function potFigures(ctx: Context, potId: string): PotFigures {
  const figures = unendedFigures(ctx, potId)
  // A month that is over says how it ended: what was spent against the plan.
  return figures.ended ? { ...figures, overPence: figures.spentPence - figures.plannedPence } : figures
}

function unendedFigures(ctx: Context, potId: string): PotFigures {
  const key = `pot:${potId}`
  const plannedPence = ctx.planned(ctx.month).get(key)?.pence ?? 0
  const line = running(ctx, potId, ctx.month, ctx.last)
  const spentPence = line.at(-1) ?? 0
  // Only the sorted months in which the pot had a plan are comparable.
  const months = ctx.sorted.filter(month => (ctx.planned(month).get(key)?.pence ?? 0) > 0)
  const history = months.map(month => running(ctx, potId, month, daysInMonth(month)))
  // What the sorted months add from here, less their bills: this month's own bills are counted separately.
  const plain = months.map(month => running(ctx, potId, month, daysInMonth(month), false))
  const comparisonPence = months.length
    ? Array.from({ length: ctx.length + 1 }, (_, day) => Math.round(history.reduce((sum, row) => sum + at(row, day), 0) / history.length))
    : Array.from({ length: ctx.length + 1 }, (_, day) => Math.round(plannedPence * day / ctx.length))
  const comparison: TrendComparison = { kind: months.length > 1 ? 'usual' : months.length ? 'month' : 'pace', months }
  const bills = potBillTotals(ctx.bills(ctx.month), potId)
  // Bills come out on their day, not steadily: expect the ones so far, plus the rest of the plan at an even pace.
  const expectedPence = bills.soFarPence + Math.round(Math.max(0, plannedPence - bills.allPence) * paceDay(ctx) / ctx.length)
  const basis = ctx.sorted.length ? 'estimate' as const : 'pace' as const
  const base = { runningPence: line, comparisonPence, comparison, plannedPence, spentPence, basis, ended: ctx.last === ctx.length, daysLeft: ctx.length - Math.max(ctx.last, 0), expectedPence, hasBills: bills.count > 0 }
  if (basis === 'pace') {
    const over = spentPence - expectedPence
    return { ...base, heavy: plannedPence > 0 && ctx.month === monthOf(ctx.today) && over >= limitFor(plannedPence), close: false, overPence: over }
  }
  if (ctx.last < 0) return { ...base, heavy: false, close: false, overPence: 0 }
  // No plan, no estimate: it's shown as spent. With sorted months, the estimate is what's spent (bills to today included),
  // plus what they add from here apart from bills, plus this month's bills still to come.
  if (plannedPence <= 0) return { ...base, heavy: false, close: false, overPence: 0 }
  const average = (day: number) => plain.reduce((sum, row) => sum + at(row, day), 0) / plain.length
  const estimatePence = months.length
    ? spentPence + Math.round(average(ctx.length) - average(ctx.last)) + potBillTotals(ctx.bills(ctx.month), potId).assumedDuePence
    : spentPence + at(comparisonPence, ctx.length) - at(comparisonPence, ctx.last)
  const over = estimatePence - plannedPence
  const heavy = plannedPence > 0 && over >= limitFor(plannedPence)
  return { ...base, estimatePence, heavy, close: plannedPence > 0 && !heavy && Math.round(estimatePence / 100) * 100 > plannedPence, overPence: over }
}

function strip(figures: PotFigures): PotTrend {
  const { expectedPence, hasBills, ...trend } = figures
  void expectedPence; void hasBills
  return trend
}

export const potTrend = (document: Doc, potId: string, month: string, today: string): PotTrend => strip(potFigures(context(document, month, today), potId))

/**
 * Many pots' trends for one month from one context, so the history is read once: `undefined` when no month is sorted
 * (there is no estimate to judge by). `monthSpending` asks this for each row.
 */
export function potTrendsFor(document: Doc, month: string, today: string): ((potId: string) => PotTrend) | undefined {
  const ctx = context(document, month, today)
  if (!ctx.sorted.length) return undefined
  const done = new Map<string, PotTrend>()
  return potId => done.get(potId) ?? done.set(potId, strip(potFigures(ctx, potId))).get(potId)!
}

/** The side's tracked pots that have a plan, spending or a bill this month, in budget order. */
function sidePots(ctx: Context, side: Side): Array<{ potId: string; figures: PotFigures }> {
  return ctx.document.budget.pots
    .filter(pot => potGroup(ctx.document, pot.id) === 'tracked' && potSide(ctx.document, pot.id) === side)
    .map(pot => ({ potId: pot.id, figures: potFigures(ctx, pot.id) }))
    .filter(({ figures }) => figures.plannedPence > 0 || figures.spentPence !== 0 || figures.hasBills)
}

/** The month's rows on the card still to sort or waiting, less what is held as expected back. */
function toSortOf(ctx: Context): number {
  const rows = ctx.tracker.transactions.filter(row => row.cardId === ctx.cardId && row.kind !== 'payment' && monthOf(row.date) === ctx.month && (needsSort(row) || isWaiting(row)))
  return rows.reduce((total, row) => total + row.amountPence, 0) - heldPence(ctx.held, rows)
}

/** The money in a month still to sort or waiting on the card, whoever's side pays it: what `monthSpending` can't place yet. */
export const monthToSort = (document: Doc, month: string, today: string): number => toSortOf(context(document, month, today))

export function sideTrend(document: Doc, side: Side, month: string, today: string): SideTrend {
  const ctx = context(document, month, today)
  const pots = sidePots(ctx, side)
  const all = pots.map(pot => pot.figures)
  const sum = (pick: (figures: PotFigures) => number) => all.reduce((total, figures) => total + pick(figures), 0)
  const plannedPence = sum(figures => figures.plannedPence), spentPence = sum(figures => figures.spentPence)
  const runningPence = ctx.last < 0 ? [] : sumLines(all.map(figures => figures.runningPence), ctx.last + 1)
  const comparisonPence = sumLines(all.map(figures => figures.comparisonPence), ctx.length + 1)
  const months = [...new Set(all.flatMap(figures => figures.comparison.months))].sort().reverse()
  const comparison: TrendComparison = { kind: months.length > 1 ? 'usual' : months.length ? 'month' : 'pace', months }
  const basis = ctx.sorted.length ? 'estimate' as const : 'pace' as const
  const estimatePence = basis === 'estimate' && ctx.last >= 0 ? sum(figures => figures.estimatePence ?? figures.spentPence) : undefined
  // Heavy, close and the gap are judged on the planned pots only: a pot with no plan never makes its side heavy on its
  // own, as on Home. The line, the estimate and the sums still include it, so the rows add up to the section.
  const planned = all.filter(figures => figures.plannedPence > 0)
  const judge = (pick: (figures: PotFigures) => number) => planned.reduce((total, figures) => total + pick(figures), 0)
  const judgedPlanned = judge(figures => figures.plannedPence), judgedSpent = judge(figures => figures.spentPence)
  const judgedEstimate = estimatePence === undefined ? undefined : judge(figures => figures.estimatePence ?? figures.spentPence)
  let heavy = false, close = false, overPence = 0
  if (judgedEstimate !== undefined) {
    overPence = judgedEstimate - judgedPlanned
    heavy = judgedPlanned > 0 && overPence >= limitFor(judgedPlanned)
    close = judgedPlanned > 0 && !heavy && Math.round(judgedEstimate / 100) * 100 > judgedPlanned
  } else if (basis === 'pace') {
    overPence = judgedSpent - judge(figures => figures.expectedPence)
    heavy = judgedPlanned > 0 && month === monthOf(today) && overPence >= limitFor(judgedPlanned)
  }
  const heavyPotIds = pots.filter(pot => pot.figures.heavy).map(pot => pot.potId)

  // What's still to sort counts against the side that pays the card, using only this month's rows.
  const toSortPence = ctx.payerSide === side ? toSortOf(ctx) : 0

  const ended = ctx.last === ctx.length
  // Money not placed yet could be the difference: more than the room left under the plan, when nothing is heavy already.
  const sortTips = !heavy && judgedPlanned > 0 && toSortPence > 0 && toSortPence > judgedPlanned - (judgedEstimate ?? judgedSpent)
  const status: SideTrend['status'] = ended ? undefined
    : ctx.last < 0 ? ctx.stale ? 'stale' : undefined
      : heavy || heavyPotIds.length ? 'attention'
        : ctx.stale || sortTips ? 'stale' : 'on-track'

  const bills = ctx.bills(month).filter(bill => bill.destination.kind === 'pot' && potGroup(document, bill.destination.potId) === 'bills-and-savings' && potSide(document, bill.destination.potId) === side)
  const fixedCosts = { paidPence: bills.filter(bill => bill.state === 'paid').reduce((total, bill) => total + bill.amountPence, 0), allPence: bills.reduce((total, bill) => total + bill.amountPence, 0), toCome: bills.filter(bill => bill.state === 'due').length }

  // Spent from this side's savings pots: card spending placed there, which no tracked pot counts.
  const rows = monthTransactions(ctx.tracker, month)
  const savingsSpent = document.budget.pots
    .filter(pot => potKind(document, pot.id) === 'saving' && potSide(document, pot.id) === side)
    .map(pot => ({ potId: pot.id, pence: rows.reduce((total, row) => total + (countedTotals(row, ctx.held).get(`pot:${pot.id}`)?.pence ?? 0), 0) }))
    .filter(row => row.pence > 0)

  return {
    runningPence, comparisonPence, comparison, ...estimatePence !== undefined ? { estimatePence } : {}, plannedPence, spentPence, basis, heavy, close, overPence: ended ? spentPence - plannedPence : overPence, ended, daysLeft: ctx.length - Math.max(ctx.last, 0),
    potIds: pots.map(pot => pot.potId), heavyPotIds, pots: pots.map(pot => ({ potId: pot.potId, trend: strip(pot.figures) })), savingsSpent, toSortPence, sortTips, status, fixedCosts, missingDays: ended ? 0 : ctx.missingDays,
  }
}
