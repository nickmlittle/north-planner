import { resolveBudget } from './monthlyBudget'
import type { BudgetDocument } from './budgetDocument'
import { cardTracker, checkTime, needsSort, daysInMonth, localDate, monthOf, shiftMonth, type MonthCover, type PotKind } from './cardTracker'
import { monthSpending, monthTransactions, plannedByDestination } from './cardSpending'
import { isPotHere, potBalance, type WaitingShare } from './potBalances'
import { potGroup, potKind } from './potKinds'
import { planStartMonth } from './monthlyBudget'

/**
 * One sum per pot: In the pot = Left this month + Waiting to move + Carried over.
 * - Left this month: the month's Left (Tracked pots only).
 * - Waiting to move: card spend on the pot that hasn't moved out of it yet (to the Amex pot, or at settle up).
 * - Carried over: ended months' leftovers still in the pot, after subtracting money moved out.
 * - Moved ahead: what the bank shows already in the Amex pot from this one, for purchases not sorted yet. It comes off.
 * - Expected: current Left, Waiting to move and Carried over, less Moved ahead.
 * - In the pot: the balance worked out from the last check (`potBalance`).
 * - Not explained: In the pot − Expected, once checked.
 * Carries over pots show Spare instead: In the pot − waiting to move − bills still due (what "free" was).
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
  /** Tracked pots: moved to the Amex pot before its purchases were sorted, by the bank's own moves. Absent when none. */
  movedAheadPence?: number
  /** Tracked pots: the expected balance from Left, carry-over and moves still waiting, less money moved ahead. */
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

/** A pot's sum for a month. The parts that need a check are absent until the pot has one. */
export function potSum(document: Pick<BudgetDocument, 'budget' | 'card' | 'household' | 'ticks'>, potId: string, month: string, today: string = localDate()): PotSum {
  const tracker = cardTracker(document)
  const kind = potKind(document, potId)
  const balance = potBalance(document, potId, today)
  const unsorted = monthTransactions(tracker, month).filter(needsSort)
  const base: PotSum = {
    potId, ...kind ? { kind } : {}, toSortPence: unsorted.reduce((sum, row) => sum + row.amountPence, 0), toSort: unsorted.length,
    waiting: balance.waiting, waitingPence: balance.waitingPence, billsDuePence: balance.billsDuePence, fresh: !!balance.checked && balance.since.length === 0,
    ...balance.balancePence !== undefined ? { inPotPence: balance.balancePence, checkedAt: checkTime(balance.checked!) } : {},
  }
  if (kind === 'carries-over') return { ...base, ...balance.freePence !== undefined ? { sparePence: balance.freePence } : {} }
  if (potGroup(document, potId) !== 'tracked') return base
  const row = monthSpending(document, month, today).rows.find(item => item.key === `pot:${potId}`)
  const leftPence = row?.leftPence ?? 0
  const carry = carriedOverByMonth(document, potId, month, today)
  if (!carry.known) return { ...base, leftPence }
  const carriedOverPence = carry.totalPence
  const here = isPotHere(document.budget, potId)
  const movedAheadPence = (tracker.movedAhead?.from ?? []).filter(row => here(row.source)).reduce((sum, row) => sum + row.pence, 0)
  const expectedPence = leftPence + base.waitingPence + carriedOverPence - movedAheadPence
  // The checked balance and its flows are today's.
  const notExplained = base.inPotPence !== undefined && month === monthOf(today) ? { notExplainedPence: base.inPotPence - expectedPence } : {}
  return { ...base, leftPence, carriedOverPence, ...movedAheadPence ? { movedAheadPence } : {}, expectedPence, ...notExplained }
}

/**
 * Home's guidance: "about £96 a week" = Left × 7 ÷ the days left in the month, counting today, to the
 * pound. In the month's last week it's all of Left (a week can't spend more than is left). Only while there's something
 * left and the month is still going (today within it).
 */
export function weeklyPace(leftPence: number, month: string, today: string): number | undefined {
  if (leftPence <= 0 || monthOf(today) !== month) return undefined
  const daysLeft = daysInMonth(month) - Number(today.slice(8)) + 1
  return Math.round(leftPence * Math.min(7, daysLeft) / daysLeft / 100) * 100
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
  // Imported items apply indefinitely into the past and have no reliable starting month.
  let known = document.budget.items.every(item => item.spans[0]!.from !== undefined)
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
  // Money found for or from the pot on Home stays with it too, so its figures still add up.
  const between = (tracker.potMoves ?? []).filter(row => row.at.slice(0, 10) <= today && monthOf(row.at) <= month)
    .reduce((sum, row) => sum + (row.to.kind === 'pot' && row.to.potId === potId ? row.pence : 0) - (row.from.kind === 'pot' && row.from.potId === potId ? row.pence : 0), 0)
  // A bill this pot paid for another one: its own bills are already in what it spent.
  const here = isPotHere(document.budget, potId)
  const lent = (tracker.billPayments ?? []).filter(row => here(row.source) && row.date <= today && monthOf(row.date) <= month)
    .filter(row => { const to = resolveBudget(document.budget, row.month).items.find(item => item.id === row.itemId)?.destination; return !(to?.kind === 'pot' && to.potId === potId) })
    .reduce((sum, row) => sum + row.pence, 0)
  const totalPence = months.reduce((sum, row) => sum + row.pence, 0) - movedOut.reduce((sum, row) => sum + row.pence, 0) + between - lent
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
