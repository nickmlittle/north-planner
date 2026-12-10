import type { BudgetDocument } from './budgetDocument'
import { addDays, cardTracker, needsSort, daysInMonth, lastDayOf, localDate, monthOf, shiftMonth, type MonthCover, type PotKind } from './cardTracker'
import { monthSpending, monthTransactions, plannedByDestination } from './cardSpending'
import { potBalance, potFlows, startOfDay, type WaitingShare } from './potBalances'
import { potGroup, potKind } from './potKinds'
import { beforePlan, planStartMonth } from './monthlyBudget'

/**
 * One sum per pot (month-health plan D2, D13, P1): In the pot = Left this month + Waiting to move + Carried over.
 * - Left this month: the month's Left (Tracked pots only).
 * - Waiting to move: card spend on the pot that hasn't moved out of it yet (to the Amex pot, or at settle up).
 * - Carried over: ended months' leftovers still in the pot, after subtracting money moved out.
 * - Expected: current Left, Waiting to move and Carried over.
 * - In the pot: the balance worked out from the last check (`potBalance`).
 * - Not explained: In the pot − Expected, once checked (P1).
 * Carries over pots show Spare instead: In the pot − waiting to move − bills still due (what "free" was).
 * Rules: docs/card-tracker-rules.md, "Bill and pot sums".
 */

export type PotSum = {
  potId: string
  kind?: PotKind
  /** Tracked pots: the month's Left (negative is over). */
  leftPence?: number
  /** The month's purchases and refunds to sort (not waiting), card-wide: shown beside Left, not part of the sum. */
  toSortPence: number
  toSort: number
  waiting: WaitingShare[]
  waitingPence: number
  /** Tracked pots: leftovers of ended months still in the pot. */
  carriedOverPence?: number
  /** Tracked pots: the expected balance from Left, carry-over and moves still waiting. */
  expectedPence?: number
  /** Worked out from the last check; absent until the pot has been checked. */
  inPotPence?: number
  checkedAt?: string
  /** Checked, and nothing has moved since: the figure is the bank's, not worked out. */
  fresh: boolean
  /** Tracked pots, this month, once checked: In the pot − Expected. 0 when it adds up. */
  notExplainedPence?: number
  /** Carries over pots, once checked: In the pot − waiting to move − bills still due. */
  sparePence?: number
  billsDuePence: number
}

/** A pot's sum for a month (D2). The parts that need a check are absent until the pot has one. */
export function potSum(document: Pick<BudgetDocument, 'budget' | 'card' | 'household' | 'ticks'>, potId: string, month: string, today: string = localDate()): PotSum {
  const tracker = cardTracker(document)
  const kind = potKind(document, potId)
  const balance = potBalance(document, potId, today)
  const unsorted = monthTransactions(tracker, month).filter(needsSort)
  const base: PotSum = {
    potId, ...kind ? { kind } : {}, toSortPence: unsorted.reduce((sum, row) => sum + row.amountPence, 0), toSort: unsorted.length,
    waiting: balance.waiting, waitingPence: balance.waitingPence, billsDuePence: balance.billsDuePence, fresh: !!balance.checked && balance.since.length === 0,
    ...balance.balancePence !== undefined ? { inPotPence: balance.balancePence, checkedAt: balance.checked!.at } : {},
  }
  if (kind === 'carries-over') return { ...base, ...balance.freePence !== undefined ? { sparePence: balance.freePence } : {} }
  if (potGroup(document, potId) !== 'tracked') return base
  const row = monthSpending(document, month, today).rows.find(item => item.key === `pot:${potId}`)
  const leftPence = row?.leftPence ?? 0
  const carry = carriedOverByMonth(document, potId, month, today)
  if (!carry.known) return { ...base, leftPence }
  const carriedOverPence = carry.totalPence
  const expectedPence = leftPence + base.waitingPence + carriedOverPence
  // The checked balance and its flows are today's.
  const notExplained = base.inPotPence !== undefined && month === monthOf(today) ? { notExplainedPence: base.inPotPence - expectedPence } : {}
  return { ...base, leftPence, carriedOverPence, expectedPence, ...notExplained }
}

/** The week's allowance (P3): "This week" Monday to Thursday, "This weekend" Friday to Sunday. */
/**
 * Home's guidance (audit 9, §1.4): "about £96 a week" = Left × 7 ÷ the days left in the month, counting today, to the
 * pound. In the month's last week it's all of Left (a week can't spend more than is left). Only while there's something
 * left and the month is still going (today within it).
 */
export function weeklyPace(leftPence: number, month: string, today: string): number | undefined {
  if (leftPence <= 0 || monthOf(today) !== month) return undefined
  const daysLeft = daysInMonth(month) - Number(today.slice(8)) + 1
  return Math.round(leftPence * Math.min(7, daysLeft) / daysLeft / 100) * 100
}

/** A purchase this size or bigger counts as a shop (P4). */
const SHOP_MIN_PENCE = 3000
/** How many shops a typical shop needs (P4). */
const SHOPS_NEEDED = 3

/** A typical shop (P4): the average of the pot's purchases of £30 or more over the last 3 months; absent until there are 3. */
export function typicalShop(document: Pick<BudgetDocument, 'card'>, potId: string, today: string): { pence: number; count: number } | undefined {
  const from = `${shiftMonth(monthOf(today), -3)}-${String(Math.min(Number(today.slice(8)), daysInMonth(shiftMonth(monthOf(today), -3)))).padStart(2, '0')}`
  const shops = cardTracker(document).transactions.filter(row => row.kind === 'purchase' && row.date > from && row.date <= today)
    .flatMap(row => (row.sort?.lines ?? []).filter(line => line.destination.kind === 'pot' && line.destination.potId === potId && line.amountPence >= SHOP_MIN_PENCE))
  return shops.length >= SHOPS_NEEDED ? { pence: Math.round(shops.reduce((sum, line) => sum + line.amountPence, 0) / shops.length), count: shops.length } : undefined
}

/** Carried over by month: earlier ended months' Left, with saved leftovers taking precedence, less money moved out. */
export type CarriedOver = { months: Array<{ month: string; pence: number }>; movedOut: Array<{ at: string; pence: number }>; totalPence: number; known: boolean }

export function carriedOverByMonth(document: Pick<BudgetDocument, 'budget' | 'card' | 'household' | 'ticks'>, potId: string, month: string, today: string = localDate()): CarriedOver {
  const tracker = cardTracker(document)
  const current = monthOf(today)
  const end = month < current ? month : current
  const leftovers = new Map<string, number>()
  for (const [key, record] of Object.entries(tracker.months)) {
    const saved = record.leftovers?.[potId]
    if (key < end && saved !== undefined) leftovers.set(key, saved)
  }
  const start = planStartMonth(document.budget)
  // Imported baselines apply indefinitely into the past and have no reliable starting month.
  let known = !document.budget.importedBaseline?.length
  for (let key = start ?? end; key < end; key = shiftMonth(key, 1)) {
    if (leftovers.has(key)) continue
    const record = tracker.months[key]
    if (record?.closedAt && !record.closedSpent) {
      // An older Close record with no spend snapshot. Close saved only positive leftovers, so an omitted pot was
      // either closed at zero or not carried by its kind then. A recorded cover proves zero, and so does no plan
      // (a month with no plan has no Left). Otherwise today's spending can't tell those histories apart.
      const covered = record.covers?.some(cover => cover.potId === potId || cover.source.kind === 'pot' && cover.source.potId === potId)
      if (covered || !plannedByDestination(document, key).has(`pot:${potId}`)) continue
      known = false
      continue
    }
    const left = endedMonthLeft(document, potId, key, today)
    if (left !== undefined) leftovers.set(key, left)
  }
  const months = [...leftovers].filter(([, pence]) => pence !== 0).map(([key, pence]) => ({ month: key, pence })).sort((a, b) => b.month.localeCompare(a.month))
  const movedOut = (tracker.pots[potId]?.movedOut ?? []).filter(row => row.at.slice(0, 10) <= today && monthOf(row.at) <= month).sort((a, b) => b.at.localeCompare(a.at))
  const totalPence = months.reduce((sum, row) => sum + row.pence, 0) - movedOut.reduce((sum, row) => sum + row.pence, 0)
  return { months, movedOut, totalPence, known }
}

/**
 * An ended month's Left for a pot with no saved leftover, or undefined when the month has no Left (no plan). It's
 * monthSpending's Left, with the month's covers:
 * - Not closed: a "next month" cover raises Left by its amount, because next month's row already takes it (Taken).
 *   The deficit counts once, there.
 * - Closed: card spend is what Close recorded (`closedSpent` is complete, so a pot missing from it spent nothing by
 *   card). Every cover for the pot raises Left, and every cover it gave lowers it, as at Close.
 * A closed month with a positive Left and no saved leftover still counts. Close saved leftovers only for pots of the
 * Tracked kind with a plan, so the omission means the pot's kind then didn't carry (or its plan or bills were edited
 * since). Either way, the Left stayed in the pot, and every ended month's Left counts whatever its kind was.
 */
function endedMonthLeft(document: Pick<BudgetDocument, 'budget' | 'card' | 'household'>, potId: string, month: string, today: string): number | undefined {
  const row = monthSpending(document, month, today).rows.find(item => item.key === `pot:${potId}`)
  if (!row || row.status === 'one-offs') return undefined
  const record = cardTracker(document).months[month]
  const total = (covers: readonly MonthCover[]) => covers.reduce((sum, cover) => sum + cover.amountPence, 0)
  const covers = record?.covers ?? []
  const coveredFor = covers.filter(cover => cover.potId === potId)
  if (!record?.closedAt) return row.leftPence + total(coveredFor.filter(cover => cover.source.kind === 'next-month'))
  const cardSpentNow = row.spentPence - row.billsPaidPence
  const cardSpentAtClose = record.closedSpent?.[`pot:${potId}`] ?? 0
  const given = covers.filter(cover => cover.source.kind === 'pot' && cover.source.potId === potId)
  return row.leftPence + cardSpentNow - cardSpentAtClose + total(coveredFor) - total(given)
}

/** One of the last 3 months on a pot's page: planned, spent and what was left (negative is over). `beforePlan`: spend only. */
export type RecentMonth = { month: string; plannedPence: number; spentPence: number; leftPence: number; beforePlan?: boolean }

/** The 3 months before `month`, for a Tracked pot. A month with nothing spent and no close record is left out: its plan alone says nothing. */
export function recentMonths(document: Pick<BudgetDocument, 'budget' | 'card' | 'household'>, potId: string, month: string, today: string, count = 3): RecentMonth[] {
  return Array.from({ length: count }, (_, index) => shiftMonth(month, -(index + 1))).flatMap(key => {
    const row = monthSpending(document, key, today).rows.find(item => item.key === `pot:${potId}`)
    return row && (row.spentPence !== 0 || !!cardTracker(document).months[key]) ? [{ month: key, plannedPence: row.plannedPence, spentPence: row.spentPence, leftPence: row.leftPence, ...beforePlan(document.budget, key) ? { beforePlan: true } : {} }] : []
  })
}

/**
 * A Save-up pot's balance at the end of each of the `count` months before `month` (sections plan §1.4, "balance by
 * month"), worked back from the last check: checked + the moves between the check and the month's end. Nothing until
 * the pot has been checked. Newest first.
 */
export function balanceByMonth(document: Pick<BudgetDocument, 'budget' | 'card' | 'ticks'>, potId: string, month: string, today: string, count = 6): Array<{ month: string; pence: number }> {
  const checked = cardTracker(document).pots[potId]?.checkedBalance
  if (!checked) return []
  const months = Array.from({ length: count }, (_, index) => shiftMonth(month, -(index + 1))).filter(key => key <= monthOf(today))
  if (!months.length) return []
  const flows = potFlows(document, potId, today, [...months].sort()[0]!)
  return months.map(key => {
    const end = startOfDay(addDays(lastDayOf(key), 1))
    const pence = end >= checked.at
      ? checked.pence + flows.filter(row => row.at > checked.at && row.at < end).reduce((sum, row) => sum + row.pence, 0)
      : checked.pence - flows.filter(row => row.at >= end && row.at <= checked.at).reduce((sum, row) => sum + row.pence, 0)
    return { month: key, pence }
  })
}

/** What payday put in a Funded only or Saving pot this month: planned, and what its Move tick says went in. */
export type MoneyIn = { plannedPence: number; movedInPence?: number; /** Card spend sorted to the pot: "£115.30 on the Amex". */ onCardPence: number }

export function moneyIn(document: Pick<BudgetDocument, 'budget' | 'card' | 'household' | 'ticks'>, potId: string, month: string, today: string): MoneyIn {
  const row = monthSpending(document, month, today).rows.find(item => item.key === `pot:${potId}`)
  const ticked = Object.entries(document.ticks?.[month] ?? {}).filter(([key]) => key.endsWith(`:move:${potId}`))
  // A pot with nothing spent from it has no spending row: its plan still says what goes in.
  return { plannedPence: row?.plannedPence ?? plannedByDestination(document, month).get(`pot:${potId}`)?.pence ?? 0, ...ticked.length ? { movedInPence: ticked.reduce((sum, [, tick]) => sum + tick.amountPence, 0) } : {}, onCardPence: (row?.spentPence ?? 0) - (row?.billsPaidPence ?? 0) }
}
