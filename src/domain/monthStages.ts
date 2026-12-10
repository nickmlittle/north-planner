import type { BudgetDocument } from './budgetDocument'
import { budgetTransfers } from './budgetTransfers'
import { monthSpending, spentByDestination, monthTransactions, type MonthSpending } from './cardSpending'
import { statementSummary } from './cardStatements'
import { heldOut } from './expectingBack'
import { potBalance } from './potBalances'
import { bufferOf, cardTracker, destinationKey, isWaiting, lastDayOf, monthOf, type CardTracker, type CoverSource, type MonthCover, type MonthRecord } from './cardTracker'
import { moneyArrives } from './workingDays'
import { resolveBudget, type BudgetDestination } from './monthlyBudget'
import { orderTransferAccounts, paydayPlans } from './personTransfers'
import { buildTransferInstructions, type TransferInstructions } from './transferInstructions'
import { householdProgress, personProgress, stepStatus, type StepTick } from './transferTicks'

// ——— Funding: the month's payday steps (Transfers) ———

export type Funding = { total: number; done: number; changed: number }

/** A month's payday plans: the same steps as Month › Payday, from the month's items and transfers. */
export function monthPaydayPlans(document: Pick<BudgetDocument, 'budget' | 'household' | 'ticks'>, month: string) {
  const ids = document.household.adults.map(person => person.id)
  const items = resolveBudget(document.budget, month).items
  const transfers = budgetTransfers(document.budget, ids, month, items)
  let instructions: TransferInstructions | undefined
  try { instructions = buildTransferInstructions(document as BudgetDocument, month) } catch { /* No steps when they can't be worked out. */ }
  const plans = paydayPlans(document, month, orderTransferAccounts(transfers.accounts, instructions, document.budget.accounts, ids, new Map()), instructions)
  return { items, transfers, plans }
}

/** How far through a month's payday steps the household is: the same steps and ticks as Transfers. */
export function paydayProgress(document: Pick<BudgetDocument, 'budget' | 'household' | 'ticks'>, month: string): Funding {
  const { plans } = monthPaydayPlans(document, month)
  const ticks = document.ticks?.[month]
  return [...plans.people.map(plan => personProgress(plan, ticks)), householdProgress(plans, ticks)].reduce((sum, row) => ({ total: sum.total + row.total, done: sum.done + row.done, changed: sum.changed + row.changed }), { total: 0, done: 0, changed: 0 })
}

// ——— Stages (§6.9) ———

export type MonthStage = 'upcoming' | 'funding' | 'funded' | 'in-progress' | 'closing' | 'to-settle' | 'settled'
export type MonthStatus = {
  month: string
  stage: MonthStage
  funding: Funding
  closedAt?: string
  /** Statements holding any of the month's transactions. */
  statements: string[]
  unsettled: string[]
}

/** The statements a month's purchases and refunds sit on. */
export const monthStatementKeys = (tracker: Pick<CardTracker, 'transactions'>, month: string) => [...new Set(monthTransactions(tracker, month).map(row => row.statementKey))].sort()

/**
 * A month's stage: upcoming / funding / funded before it starts (by its payday ticks), in progress while
 * today is in it, then closing until it's closed, to settle until every statement holding its transactions
 * is settled, then settled.
 */
export function monthStage(document: Pick<BudgetDocument, 'budget' | 'card' | 'household' | 'ticks'>, month: string, today: string): MonthStatus {
  const tracker = cardTracker(document)
  const funding = paydayProgress(document, month)
  const record = tracker.months[month]
  const statements = monthStatementKeys(tracker, month)
  const unsettled = statements.filter(key => !statementSummary(document, key, today)?.settled)
  const base = { month, funding, statements, unsettled, ...record?.closedAt ? { closedAt: record.closedAt } : {} }
  const current = monthOf(today)
  if (month > current) return { ...base, stage: funding.total > 0 && funding.done === funding.total ? 'funded' : funding.done > 0 ? 'funding' : 'upcoming' }
  if (month === current) return { ...base, stage: 'in-progress' }
  if (!record?.closedAt) return { ...base, stage: 'closing' }
  return { ...base, stage: unsettled.length ? 'to-settle' : 'settled' }
}

// ——— Closing a month (§6.10) ———

export type CoverOption = { source: CoverSource; leftPence?: number }
export type Overspend = { potId: string; overPence: number; cover: MonthCover; options: CoverOption[]; stepKey: string }
export type Leftover = { potId: string; leftPence: number; plannedPence: number; builtUpPence: number }
/**
 * Close is available from the 1st (sections plan C7): there's no late-posting wait. Rows to sort hold it up; rows waiting
 * don't (audit 8, D4, reverses W10). A row that posts or is sorted after Close counts then, as Changed since closed.
 */
export type CloseReadiness = { toSort: number; waiting: number; canClose: boolean }
export type ClosePlan = {
  month: string
  figures: MonthSpending
  readiness: CloseReadiness
  overspends: Overspend[]
  leftovers: Leftover[]
  carryOver: Array<{ potId: string; freePence?: number; checkedAt?: string }>
  closedAt?: string
  /** Destinations whose spending changed after the month was closed. */
  changedSinceClosed: Array<{ key: string; destination: BudgetDestination; closedPence: number; nowPence: number }>
}

export const coverKey = (potId: string) => `cover:${potId}`

/** Money left in a monthly pot at close: Planned − Spent − what last month took − what covers took from it. */
function leftAfterCovers(figures: MonthSpending, covers: readonly MonthCover[], potId: string) {
  const row = figures.rows.find(item => item.key === `pot:${potId}`)
  if (!row) return 0
  const given = covers.filter(cover => cover.source.kind === 'pot' && cover.source.potId === potId).reduce((sum, cover) => sum + cover.amountPence, 0)
  return row.leftPence - given
}

/** Built up in a monthly pot: Σ leftovers of closed months, without `exceptMonth`, minus what was moved out (D8). */
export function builtUp(tracker: Pick<CardTracker, 'months' | 'pots'>, potId: string, exceptMonth?: string): number {
  const left = Object.entries(tracker.months).filter(([month]) => month !== exceptMonth).reduce((sum, [, record]) => sum + (record.leftovers?.[potId] ?? 0), 0)
  return left - (tracker.pots[potId]?.movedOut ?? []).reduce((sum, row) => sum + row.pence, 0)
}

/**
 * A month's close: readiness, overspends with their covers, and leftovers. Close has no screen: month end is automatic.
 * This reads and writes the stored Close records that still count (`closeMonth`).
 */
export function closeMonthPlan(document: Pick<BudgetDocument, 'budget' | 'card' | 'household' | 'ticks'>, month: string, today: string): ClosePlan | null {
  const tracker = cardTracker(document)
  const card = tracker.cards[0]
  if (!card) return null
  const record = tracker.months[month]
  const figures = monthSpending(document, month, today)
  // Close covers and leftovers are for Tracked pots only: Funded only and Saving pots have no Left (D3).
  const monthly = figures.rows.filter(row => row.destination.kind === 'pot' && row.kind === 'tracked' && row.plannedPence > 0)
  const potId = (row: { destination: BudgetDestination }) => (row.destination as { potId: string }).potId
  const unsorted = monthTransactions(tracker, month).filter(row => row.kind !== 'payment' && !row.sort)
  const waiting = unsorted.filter(isWaiting).length, toSort = unsorted.length - waiting
  const readiness: CloseReadiness = { toSort, waiting, canClose: today > lastDayOf(month) && toSort === 0 }
  const buffer = bufferOf(card)
  const stored = record?.covers ?? []
  const overRows = monthly.filter(row => row.leftPence < 0)
  // A cover keeps its chosen source, at today's overspend.
  const covers: MonthCover[] = overRows.map(row => {
    const chosen = stored.find(cover => cover.potId === potId(row))
    return { potId: potId(row), amountPence: -row.leftPence, source: chosen?.source ?? buffer }
  })
  const overspends: Overspend[] = overRows.map((row, index) => {
    const others = monthly.filter(other => other.leftPence > 0 && potId(other) !== potId(row)).sort((a, b) => b.leftPence - a.leftPence)
    const options: CoverOption[] = [{ source: buffer }, ...others.map(other => ({ source: other.destination, leftPence: leftAfterCovers(figures, covers.filter((_, at) => at !== index), potId(other)) })), { source: { kind: 'next-month' } }]
    return { potId: potId(row), overPence: -row.leftPence, cover: covers[index]!, options: options.filter((option, at) => options.findIndex(other => sourceKey(other.source) === sourceKey(option.source)) === at), stepKey: coverKey(potId(row)) }
  })
  const leftovers: Leftover[] = monthly.filter(row => row.leftPence > 0).map(row => {
    const left = Math.max(0, leftAfterCovers(figures, covers, potId(row)))
    return { potId: potId(row), leftPence: left, plannedPence: row.plannedPence, builtUpPence: builtUp(tracker, potId(row), month) + left }
  }).filter(row => row.leftPence > 0)
  const carryOver = figures.rows.filter(row => row.carriesOver && row.destination.kind === 'pot').map(row => { const free = potBalance(document, potId(row), today); return { potId: potId(row), ...free.freePence !== undefined ? { freePence: free.freePence, checkedAt: free.checked!.at } : {} } })
  const spentNow = spentByDestination(monthTransactions(tracker, month), heldOut(tracker, today))
  const changedSinceClosed = record?.closedSpent ? [...new Set([...Object.keys(record.closedSpent), ...spentNow.keys()])].flatMap(key => {
    const closedPence = record.closedSpent![key] ?? 0, nowPence = spentNow.get(key)?.pence ?? 0
    const destination = spentNow.get(key)?.destination ?? (key.startsWith('pot:') ? { kind: 'pot' as const, potId: key.slice(4) } : { kind: 'account' as const, accountId: key.slice(8) })
    return closedPence !== nowPence ? [{ key, destination, closedPence, nowPence }] : []
  }) : []
  return { month, figures, readiness, overspends, leftovers, carryOver, ...record?.closedAt ? { closedAt: record.closedAt } : {}, changedSinceClosed }
}

const sourceKey = (source: CoverSource) => source.kind === 'next-month' ? 'next-month' : destinationKey(source)

const withMonth = <T extends Pick<BudgetDocument, 'card'>>(document: T, month: string, change: (record: MonthRecord) => MonthRecord): T => {
  const tracker = cardTracker(document)
  return { ...document, card: { ...tracker, months: { ...tracker.months, [month]: change({ ...tracker.months[month] }) } } }
}

/** Choose where an overspend is covered from. A different source drops the cover's tick. */
export function setCover<T extends Pick<BudgetDocument, 'card'>>(document: T, month: string, cover: MonthCover): T {
  return withMonth(document, month, record => {
    const previous = record.covers?.find(row => row.potId === cover.potId)
    const covers = [...(record.covers ?? []).filter(row => row.potId !== cover.potId), cover]
    const coverTicks = { ...record.coverTicks }
    if (previous && sourceKey(previous.source) !== sourceKey(cover.source)) delete coverTicks[coverKey(cover.potId)]
    const next: MonthRecord = { ...record, covers }
    if (Object.keys(coverTicks).length) next.coverTicks = coverTicks
    else delete next.coverTicks
    return next
  })
}

/** Tick a cover step once the money has moved (or untick it). */
export function setCoverTick<T extends Pick<BudgetDocument, 'card'>>(document: T, month: string, potId: string, amountPence: number | null, now: Date): T {
  return withMonth(document, month, record => {
    const coverTicks: Record<string, StepTick> = { ...record.coverTicks }
    if (amountPence === null) delete coverTicks[coverKey(potId)]
    else coverTicks[coverKey(potId)] = { amountPence, at: now.toISOString() }
    const next: MonthRecord = { ...record, coverTicks }
    if (!Object.keys(coverTicks).length) delete next.coverTicks
    return next
  })
}

export const coverStepStatus = (record: MonthRecord | undefined, overspend: Overspend) => stepStatus(record?.coverTicks, overspend.stepKey, overspend.cover.amountPence)

/**
 * The household's one Close button (D11): records each overspend's cover, each monthly pot's leftover, and what
 * each destination had spent (so a later row shows "Changed since closed"), and who closed it (`by`, the device's
 * person). Closing again updates them.
 */
export function closeMonth<T extends Pick<BudgetDocument, 'budget' | 'card' | 'household' | 'ticks'>>(document: T, month: string, today: string, now: Date, by?: string): T {
  const plan = closeMonthPlan(document, month, today)
  if (!plan) return document
  const spent = spentByDestination(monthTransactions(cardTracker(document), month), heldOut(cardTracker(document), today))
  return withMonth(document, month, record => {
    const next: MonthRecord = {
      ...record,
      closedAt: now.toISOString(),
      covers: plan.overspends.map(row => row.cover),
      leftovers: Object.fromEntries(plan.leftovers.map(row => [row.potId, row.leftPence])),
      closedSpent: Object.fromEntries([...spent].map(([key, row]) => [key, row.pence])),
    }
    if (by) next.closedBy = by
    else delete next.closedBy
    return next
  })
}

/** When a month's money arrives: each employment source's payday, in the month before (D1). */
export function moneyArrivesDates(document: Pick<BudgetDocument, 'budget' | 'household'>, month: string): string[] {
  const adults = new Set(document.household.adults.map(person => person.id))
  const dates = document.budget.incomeSources.filter(source => source.type === 'employment' && source.payday && adults.has(source.personId)).map(source => moneyArrives(month, source.payday!))
  return [...new Set(dates)].sort()
}

/** Home asks for a bring-in once the last one is this many days old. */
export const BRING_IN_AFTER_DAYS = 3
