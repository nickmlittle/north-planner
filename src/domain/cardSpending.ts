import type { BudgetDocument } from './budgetDocument'
import { cardTracker, daysInMonth, localDate, destinationKey, monthOf, shiftMonth, type CardTracker, type CardTransaction, type PacePolicy, type PotKind, withSort } from './cardTracker'
import { resolveBudget, type BudgetDestination, type BudgetPot } from './monthlyBudget'
import { monthBills, potBillTotals } from './recurringBills'
import { potBalance } from './potBalances'
import { potGroup, potKind } from './potKinds'
import { heldOut } from './expectingBack'
import { potTrendsFor, type PotTrend } from './spendingTrend'
import { monthTransactions, plannedByDestination, spentByDestination, PACE_AHEAD_MIN_PENCE, PACE_AHEAD_SHARE } from './monthFigures'

export { monthTransactions, plannedByDestination, spentByDestination, PACE_AHEAD_MIN_PENCE, PACE_AHEAD_SHARE }

/** The estimate (heading over by the month's end) or an even pace (ahead of it today). */
export type PaceBasis = 'estimate' | 'pace'

export type PotSettings = { pace: PacePolicy; carriesOver: boolean }

/**
 * A pot's tracking settings with their defaults. Tracked pots have pace. The stored carries-over kind keeps its
 * carry-over calculations.
 */
export function potSettings(document: Pick<BudgetDocument, 'budget' | 'card'>, potId: string): PotSettings {
  return { pace: potGroup(document, potId) === 'tracked' ? 'steady' : 'none', carriesOver: potKind(document, potId) === 'carries-over' }
}

/** A saving pot has no Left or pace. */
export type PaceStatus = 'over' | 'ahead' | 'on-track' | 'left' | 'one-offs' | 'saving'

export type DestinationSpending = {
  destination: BudgetDestination
  key: string
  /** 'joint', a person's id, or 'accounts' (spend sorted straight to an account). */
  group: string
  plannedPence: number
  /** Card spend sorted here, plus the bills North assumes went out. */
  spentPence: number
  /** The part of Spent that's assumed bills: direct debits and payments on another card whose day has come. */
  billsPaidPence: number
  /** This month's bills to the pot that haven't come out yet, tracked or not: "£172.00 of it due". Part of Left. */
  duePence: number
  /** Taken by the previous month's "next month" covers (R1): "£35.00 taken by October". */
  takenPence: number
  /** Planned − Spent − Taken. Negative is over. */
  leftPence: number
  pace: PacePolicy
  carriesOver: boolean
  /** The pot's kind. Absent for an account's one-offs. */
  kind?: PotKind
  status: PaceStatus
  /** Steady pots in the current month. */
  expectedPence?: number
  /** What `status` was judged on: the month's estimate once any month is sorted, else an even pace. Steady pots in the current month. */
  paceBasis?: PaceBasis
  /** Ahead on the estimate: how far it is over plan. Ahead on an even pace: how far spending is past it. */
  aheadPence?: number
  /** YYYY-MM-DD when the line would reach Planned before the month ends: the straight estimate line, or with an even pace the daily average. */
  runsOut?: string
  needsCare: boolean
}

export type MonthSpending = {
  month: string
  /** The day the figures were worked out for (YYYY-MM-DD). */
  today: string
  /** 'past', 'current' or 'future' against today. */
  when: 'past' | 'current' | 'future'
  /** Day of the month today (current month), else the month's length or 0. */
  day: number
  daysInMonth: number
  daysLeft: number
  rows: DestinationSpending[]
  plannedPence: number
  spentPence: number
  needsCare: number
  /** The latest transaction date uploaded: "Sorted to 10 Nov". */
  sortedTo?: string
}

/** Who a destination belongs to on this screen: joint pots, each person's pots, then accounts. */
function groupOf(document: Pick<BudgetDocument, 'budget'>, destination: BudgetDestination): string {
  if (destination.kind === 'account') return 'accounts'
  const pot = document.budget.pots.find(row => row.id === destination.potId)
  const owners = document.budget.accounts.find(row => row.id === pot?.accountId)?.ownerPersonIds ?? []
  return owners.length === 1 ? owners[0]! : 'joint'
}

/** "Sorted to" date: the latest transaction date uploaded (the posted lag is a few days). */
export const sortedTo = (tracker: Pick<CardTracker, 'transactions'>) => tracker.transactions.reduce<string | undefined>((latest, row) => !latest || row.date > latest ? row.date : latest, undefined)

/**
 * Planned vs spent for each destination in a month, with pace for steady pots in the current month.
 * Shows pots with a plan that are paced, pots with a bill this month, and anything with spending; accounts show only
 * what was spent on them. A pot's Spent includes the bills North assumes went out; its Due is the bills still to come.
 */
export function monthSpending(document: Pick<BudgetDocument, 'budget' | 'card' | 'household' | 'ticks'>, month: string, today: string): MonthSpending {
  const tracker = cardTracker(document)
  const length = daysInMonth(month)
  const when = month < monthOf(today) ? 'past' : month > monthOf(today) ? 'future' : 'current'
  const day = when === 'current' ? Number(today.slice(8)) : when === 'past' ? length : 0
  const planned = plannedByDestination(document, month)
  const spent = spentByDestination(monthTransactions(tracker, month), heldOut(tracker, today))
  const taken = new Map<string, number>()
  for (const cover of tracker.months[shiftMonth(month, -1)]?.covers ?? []) if (cover.source.kind === 'next-month') taken.set(`pot:${cover.potId}`, (taken.get(`pot:${cover.potId}`) ?? 0) + cover.amountPence)
  const bills = monthBills(document, month, today)
  const billPots = new Set(bills.flatMap(bill => bill.destination.kind === 'pot' ? [`pot:${bill.destination.potId}`] : []))
  const keys = new Set([...planned.keys(), ...spent.keys(), ...taken.keys(), ...billPots])
  // Once a month is sorted, a steady pot is judged by its estimate, built once for all the pots.
  let trends: ReturnType<typeof potTrendsFor> | false | undefined
  const trendFor = (potId: string) => {
    if (trends === undefined) trends = potTrendsFor(document, month, today) ?? false
    return trends ? trends(potId) : undefined
  }
  const rows: DestinationSpending[] = []
  for (const key of keys) {
    const destination = planned.get(key)?.destination ?? spent.get(key)?.destination ?? { kind: 'pot' as const, potId: key.slice(4) }
    if (destination.kind === 'pot' && !document.budget.pots.some(pot => pot.id === destination.potId)) continue
    const plannedPence = destination.kind === 'pot' ? planned.get(key)?.pence ?? 0 : 0
    const potBills = destination.kind === 'pot' ? potBillTotals(document.budget, bills, destination.potId) : undefined
    const billsPaidPence = potBills?.assumedPaidPence ?? 0
    const spentPence = (spent.get(key)?.pence ?? 0) + billsPaidPence
    const takenPence = taken.get(key) ?? 0
    const settings = destination.kind === 'pot' ? potSettings(document, destination.potId) : { pace: 'none' as const, carriesOver: false }
    // A pot shows when it's paced and planned, has a bill this month, or anything was spent or taken; accounts only with spending.
    const kind = destination.kind === 'pot' ? potKind(document, destination.potId) : undefined
    const shown = spentPence !== 0 || takenPence !== 0 || !!potBills?.count || plannedPence > 0 && settings.pace === 'steady'
    if (!shown) continue
    const noLeft = kind === 'saving'
    const leftPence = noLeft ? 0 : plannedPence - spentPence - takenPence
    const row: DestinationSpending = { destination, key, group: groupOf(document, destination), plannedPence, spentPence, billsPaidPence, duePence: potBills?.duePence ?? 0, takenPence, leftPence, pace: settings.pace, carriesOver: settings.carriesOver, ...kind ? { kind } : {}, status: 'left', needsCare: false }
    if (destination.kind === 'account' || plannedPence === 0 && !settings.carriesOver && !noLeft) row.status = 'one-offs'
    else if (kind === 'saving') row.status = 'saving'
    else if (settings.carriesOver) row.status = 'left'
    else if (leftPence < 0) row.status = 'over'
    else if (settings.pace === 'steady' && when === 'current') {
      // Bills come out on their day, not steadily: expect the ones so far, plus the rest of Planned at a steady pace.
      const billsSoFar = potBills?.soFarPence ?? 0, billsAll = potBills?.allPence ?? 0
      const steadyPlanned = Math.max(0, plannedPence - billsAll)
      const expected = billsSoFar + Math.round(steadyPlanned * day / length)
      row.expectedPence = expected
      const trend = destination.kind === 'pot' ? trendFor(destination.potId) : undefined
      if (trend) {
        row.paceBasis = 'estimate'
        row.status = trend.heavy ? 'ahead' : 'on-track'
        if (trend.heavy) {
          row.aheadPence = trend.overPence
          const runsOut = estimateRunsOut(trend, month, length, day)
          if (runsOut) row.runsOut = runsOut
        }
      } else {
        row.paceBasis = 'pace'
        const ahead = spentPence + takenPence - expected
        row.status = ahead >= Math.max(PACE_AHEAD_MIN_PENCE, plannedPence * PACE_AHEAD_SHARE) ? 'ahead' : 'on-track'
        if (row.status === 'ahead') row.aheadPence = ahead
        // "Runs out" is the steady spending only: what isn't an assumed bill, against what's planned beyond the bills.
        const average = (spentPence - billsPaidPence + takenPence) / day
        if (average > 0) {
          const runOutDay = Math.ceil(steadyPlanned / average)
          if (runOutDay < length) row.runsOut = `${month}-${String(Math.max(runOutDay, day)).padStart(2, '0')}`
        }
      }
    }
    row.needsCare = row.status === 'over' || row.status === 'ahead'
    rows.push(row)
  }
  const groupOrder = ['joint', ...document.household.adults.map(person => person.id), 'accounts']
  const name = (row: DestinationSpending) => row.destination.kind === 'pot' ? document.budget.pots.find(pot => pot.id === (row.destination as { potId: string }).potId)?.name ?? '' : ''
  rows.sort((a, b) => groupOrder.indexOf(a.group) - groupOrder.indexOf(b.group) || Number(a.carriesOver) - Number(b.carriesOver) || name(a).localeCompare(name(b), 'en-GB') || a.key.localeCompare(b.key))
  return {
    month, today, when, day, daysInMonth: length, daysLeft: when === 'current' ? length - day : when === 'future' ? length : 0, rows,
    // Spending this month counts Tracked pots only: bills, saving and a person's own pot are not part of it.
    plannedPence: rows.filter(row => row.kind === 'tracked').reduce((sum, row) => sum + row.plannedPence, 0), spentPence: rows.filter(row => row.kind === 'tracked').reduce((sum, row) => sum + row.spentPence, 0),
    needsCare: rows.filter(row => row.needsCare).length, sortedTo: sortedTo(tracker),
  }
}

/** The day the straight line from the recorded day's total to the month-end estimate reaches the plan; none when that is the last day or later. */
function estimateRunsOut(trend: PotTrend, month: string, length: number, today: number): string | undefined {
  const last = trend.runningPence.length - 1
  if (trend.estimatePence === undefined || last < 0 || trend.estimatePence <= trend.spentPence) return undefined
  const runOutDay = Math.ceil(last + (trend.plannedPence - trend.spentPence) / (trend.estimatePence - trend.spentPence) * (length - last))
  return runOutDay < length ? `${month}-${String(Math.max(runOutDay, today)).padStart(2, '0')}` : undefined
}

/** The document as it would be with this transaction placed whole in `destination`, for "what would this change". */
function withPlaced<T extends Pick<BudgetDocument, 'card'>>(document: T, transaction: Pick<CardTransaction, 'id'>, destination: BudgetDestination): T {
  const tracker = cardTracker(document)
  return { ...document, card: { ...tracker, transactions: tracker.transactions.map(row => row.id === transaction.id ? withSort(row, { lines: [{ amountPence: row.amountPence, destination }], by: 'person', at: '' }) : row) } }
}

export type PlacedPace = {
  destination: BudgetDestination
  /** The transaction's month, where it counts. */
  figures: Pick<MonthSpending, 'month' | 'when'>
  /** The destination's row now and with the transaction in it. `before` is absent for a pot the month doesn't list yet. */
  before?: DestinationSpending
  after?: DestinationSpending
  /** What a pot the month doesn't list yet has left now, when it holds less than its plan. */
  leftBefore?: number
  /** Carry-over pots once their balance is checked: what's free now and after. */
  freeBefore?: number
  freeAfter?: number
  /** Already there: placing it changes nothing. */
  same: boolean
}

/**
 * What placing a transaction in a destination would do to its pace: the destination's row
 * in the transaction's month before and after. A refund lowers Spent, so it never tips a pot.
 */
export function paceIfPlaced(document: Pick<BudgetDocument, 'budget' | 'card' | 'household' | 'ticks'>, transaction: CardTransaction, destination: BudgetDestination, today: string): PlacedPace {
  const key = destinationKey(destination)
  const month = monthOf(transaction.date)
  const lines = transaction.sort?.lines ?? []
  const same = lines.length === 1 && destinationKey(lines[0]!.destination) === key
  const placed = withPlaced(document, transaction, destination)
  const now = monthSpending(document, month, today)
  const before = now.rows.find(row => row.key === key)
  const after = monthSpending(placed, month, today).rows.find(row => row.key === key)
  const result: PlacedPace = { destination, figures: { month, when: now.when }, ...before ? { before } : {}, ...after ? { after } : {}, same }
  if (destination.kind === 'pot' && potSettings(document, destination.potId).carriesOver) {
    const free = potBalance(document, destination.potId, today).freePence
    if (free !== undefined) { result.freeBefore = free; result.freeAfter = potBalance(placed, destination.potId, today).freePence }
  }
  return result
}

/** "£X left" for every Tracked pot with a plan, for the sort sheet's options (the transaction's month). Other kinds have no Left. */
export function leftByDestination(document: Pick<BudgetDocument, 'budget' | 'card'>, month: string, today: string = localDate()): Map<string, number> {
  const tracker = cardTracker(document)
  const spent = spentByDestination(monthTransactions(tracker, month), heldOut(tracker, today))
  const taken = new Map<string, number>()
  for (const cover of tracker.months[shiftMonth(month, -1)]?.covers ?? []) if (cover.source.kind === 'next-month') taken.set(`pot:${cover.potId}`, (taken.get(`pot:${cover.potId}`) ?? 0) + cover.amountPence)
  const left = new Map<string, number>()
  for (const [key, row] of plannedByDestination(document, month)) {
    if (row.destination.kind !== 'pot' || potKind(document, row.destination.potId) !== 'tracked') continue
    left.set(key, row.pence - (spent.get(key)?.pence ?? 0) - (taken.get(key) ?? 0))
  }
  return left
}

export const potName = (pots: readonly BudgetPot[], destination: BudgetDestination) => destination.kind === 'pot' ? pots.find(pot => pot.id === destination.potId)?.name : undefined

// ——— Carry-over pots: balances and what's free are in potBalances.ts ———

/** The annual costs a carry-over pot saves for: the month's Plan items to it that are entered yearly. */
export function annualCosts(document: Pick<BudgetDocument, 'budget'>, potId: string, month: string) {
  return resolveBudget(document.budget, month).items.filter(item => item.frequency === 'annually' && item.destination.kind === 'pot' && item.destination.potId === potId)
    .map(item => ({ id: item.id, name: item.name, yearlyPence: item.entryAmountPence, monthlyPence: item.amountPence }))
}
