import type { BudgetDocument } from './budgetDocument'
import type { BillPayment } from './cardTracker'
import { addDays, daysBetween, daysInMonth, monthOf, shiftMonth } from './cardTracker'
import { itemVersions } from './datedItems'
import { moneyArrivesDates, monthPaydayPlans } from './monthStages'
import { payDateOverride } from './payConfirmation'
import { paydaySteps } from './transferTicks'
import { sameValue, undoing, type Press } from './undo'
import { moneyArrives } from './workingDays'
import { DEFAULT_REMIND_WEEKS, monthlyContributionPence, potFirst, resolveBudget, updateBudgetAtMonth, type BillDay, type BillPaidBy, type BudgetDestination, type BudgetItem, type MonthlyBudget, type RecurringBill } from './monthlyBudget'

/**
 * Recurring bills: plan items that come out on a set date. The details live on the
 * item (`BudgetItem.bill`), so they change by month as it does. Everything here is pure.
 */

/** A bill is seen through a card's statement only when it's on a card North tracks; otherwise it's assumed paid on its day. */
export function billTracked(bill: RecurringBill, document: Pick<BudgetDocument, 'card'>): boolean {
  return bill.paidBy === 'card' && !!bill.cardId && !!document.card?.cards.some(card => card.id === bill.cardId)
}

/**
 * The names of the items, in any month, whose bill is paid on this card: what removing it would change. Each item is
 * counted once, by its latest name.
 */
export function billsOnCard(document: Pick<BudgetDocument, 'budget'>, cardId: string): string[] {
  return document.budget.items.flatMap(item => {
    const paid = itemVersions(item).filter(row => row.bill?.paidBy === 'card' && row.bill.cardId === cardId)
    return paid.length ? [paid.at(-1)!.name] : []
  })
}

/** A bill's date in a month (YYYY-MM-DD): its day, or the month's last day (the 28th or 29th in February). */
export function billDate(month: string, day: BillDay): string {
  return `${month}-${String(day === 'last' ? daysInMonth(month) : day).padStart(2, '0')}`
}

/** `paid` once its day has come (North assumes it went out, unless it's on a tracked card); `due` until then. */
export type BillState = 'paid' | 'due'

export type MonthBill = {
  itemId: string
  name: string
  destination: BudgetDestination
  /** YYYY-MM-DD. */
  date: string
  /** Monthly: the item's amount. Yearly: the full yearly price, in its renewal month only. */
  amountPence: number
  paidBy: BillPaidBy
  cardId?: string
  /** On a card North tracks: its charge comes through Upload and Sort, so it's never assumed. */
  tracked: boolean
  state: BillState
  /** Marked paid by hand: the amount above is what really left. */
  payment?: BillPayment
}

/**
 * The bills that come out in a month, from that month's own plan: every
 * monthly bill, and each yearly bill in its renewal month. Paid when the date is on or before today, so every bill in
 * a past month is paid and every bill in a future month is due. Sorted by date, then name.
 */
export function monthBills(document: Pick<BudgetDocument, 'budget' | 'card'>, month: string, today: string): MonthBill[] {
  const bills: MonthBill[] = []
  for (const item of resolveBudget(document.budget, month).items) {
    const bill = item.bill
    if (!bill) continue
    const yearly = item.frequency === 'annually'
    if (yearly && bill.month !== Number(month.slice(5))) continue
    const date = billDate(month, bill.day)
    const payment = document.card?.billPayments?.find(row => row.itemId === item.id && row.month === month)
    bills.push({
      itemId: item.id, name: item.name, destination: item.destination, date, amountPence: payment?.pence ?? (yearly ? item.entryAmountPence : item.amountPence),
      paidBy: bill.paidBy, ...bill.cardId ? { cardId: bill.cardId } : {}, tracked: billTracked(bill, document), state: payment || date <= today ? 'paid' : 'due',
      ...payment ? { payment } : {},
    })
  }
  return bills.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name, 'en-GB'))
}

/**
 * When the next payday's money lands: the first pay date after today, for any month's money. Absent
 * when nobody's pay has a date. `after`: only pay for the months after that one, whose own pay can still have a date to come.
 */
export function nextPayLands(document: Pick<BudgetDocument, 'budget' | 'payDates'>, today: string, after?: string): string | undefined {
  const from = after && after >= monthOf(today) ? shiftMonth(after, 1) : monthOf(today)
  const sources = document.budget.incomeSources.filter(source => source.type === 'employment' && source.payday)
  const dates = [0, 1, 2].flatMap(step => {
    const month = shiftMonth(from, step)
    return sources.map(source => payDateOverride(document, month, source.personId) ?? moneyArrives(month, source.payday!))
  })
  return dates.filter(date => date > today).sort()[0]
}

type PaydayDocument = Pick<BudgetDocument, 'budget' | 'card' | 'payDates' | 'ticks'> & Partial<Pick<BudgetDocument, 'household'>>

/** Whether a month's pay is all in but its payday move into a pot is still to make. Made in part, it counts as made. */
function awaitsMove({ household, ...rest }: PaydayDocument, potId: string, month: string, today: string): boolean {
  if (!household) return false
  const document = { ...rest, household }
  return moneyArrivesDates(document, month).every(date => date <= today) && paydaySteps(monthPaydayPlans(document, month).plans)
    .some(step => step.kind === 'move' && step.potId === potId && !document.ticks?.[month]?.[step.key])
}

/**
 * A pot's bills still to leave it before the next payday's money lands: every
 * untracked bill after today and before that day, so after a payday it includes the next month's early bills, once the
 * payday move that pays for them is made. Until then they're left out, up to the 1st. With no pay dates, it's the rest
 * of this month's.
 */
export function billsBeforePayday(document: PaydayDocument, potId: string, today: string): { pence: number; payday?: string; bills: MonthBill[] } {
  const payday = nextPayLands(document, today)
  const months = [monthOf(today)]
  while (payday && months.at(-1)! < monthOf(payday)) months.push(shiftMonth(months.at(-1)!, 1))
  const bills = months.flatMap(month => {
    const due = monthBills(document, month, today)
      .filter(bill => bill.state === 'due' && !bill.tracked && bill.destination.kind === 'pot' && bill.destination.potId === potId && (!payday || bill.date < payday))
    return due.length && month > monthOf(today) && awaitsMove(document, potId, month, today) ? [] : due
  })
  return { pence: bills.reduce((total, bill) => total + bill.amountPence, 0), ...payday ? { payday } : {}, bills }
}

/** One pot's bills in a month, as Spending counts them. Bills to an account aren't counted. */
export type PotBillTotals = {
  /** Paid and not tracked: what North assumes went out. It counts as Spent and lowers the balance. */
  assumedPaidPence: number
  /** Not out yet, tracked or not: "£172.00 of it due". */
  duePence: number
  /** Not out yet and not tracked: what's about to leave the pot itself. */
  assumedDuePence: number
  /** Every bill dated on or before today, tracked or not (pace). */
  soFarPence: number
  /** Every bill this month, tracked or not (pace). */
  allPence: number
  count: number
}

export function potBillTotals(budget: Pick<MonthlyBudget, 'pots'>, bills: readonly MonthBill[], potId: string): PotBillTotals {
  const totals: PotBillTotals = { assumedPaidPence: 0, duePence: 0, assumedDuePence: 0, soFarPence: 0, allPence: 0, count: 0 }
  for (const bill of bills) {
    if (bill.destination.kind !== 'pot' || bill.destination.potId !== potId) continue
    totals.count++
    totals.allPence += bill.amountPence
    if (bill.state === 'paid') {
      totals.soFarPence += bill.amountPence
      // Paid from somewhere else, the pot keeps its money.
      const source = bill.payment && potFirst(budget, bill.payment.source)
      const elsewhere = source && !(source.kind === 'pot' && source.potId === potId)
      if (!bill.tracked && !elsewhere) totals.assumedPaidPence += bill.amountPence
    } else {
      totals.duePence += bill.amountPence
      if (!bill.tracked) totals.assumedDuePence += bill.amountPence
    }
  }
  return totals
}

/** A yearly bill's next renewal: the first date with its day and month on or after today (YYYY-MM-DD). */
export function nextRenewal(bill: Pick<RecurringBill, 'day' | 'month'>, today: string): string {
  const month = String(bill.month ?? 1).padStart(2, '0')
  const thisYear = billDate(`${today.slice(0, 4)}-${month}`, bill.day)
  return thisYear >= today ? thisYear : billDate(`${Number(today.slice(0, 4)) + 1}-${month}`, bill.day)
}

/** When Home starts reminding about a renewal (YYYY-MM-DD), or undefined when the reminder is off. */
export function reminderFrom(renews: string, bill: Pick<RecurringBill, 'remindWeeks'>): string | undefined {
  const weeks = bill.remindWeeks ?? DEFAULT_REMIND_WEEKS
  return weeks ? addDays(renews, -weeks * 7) : undefined
}

// ——— Renewals ———

/** Who's answered which renewal: item id → the renewal date (YYYY-MM-DD) answered with Same price or Save new price. */
export type BillRenewals = Record<string, string>
/** When a renewal was answered, and whether the price stayed the same. */
export type RenewalAnswer = { at: string; same: boolean }
/** `answers` is optional and additive: older documents (and answers given before it) simply don't have it. */
export type BillsState = { renewals: BillRenewals; answers?: Record<string, RenewalAnswer> }

export function validBillsState(value: unknown): value is BillsState {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const renewals = (value as { renewals?: unknown }).renewals
  if (!renewals || typeof renewals !== 'object' || Array.isArray(renewals)) return false
  const answers = (value as { answers?: unknown }).answers
  if (answers !== undefined && (!answers || typeof answers !== 'object' || Array.isArray(answers) || !Object.values(answers).every(row => !!row && typeof row === 'object' && typeof (row as RenewalAnswer).at === 'string' && typeof (row as RenewalAnswer).same === 'boolean'))) return false
  return Object.entries(renewals).every(([id, date]) => !!id && typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date))
}

/** How long a renewal that passed unanswered stays on To do, titled "… renewed 6 Dec". */
const RENEWAL_LATE_DAYS = 28

/**
 * Whether an answer covers a renewal. One answer covers its year: a renewal within six months of the answered date
 * counts as answered, so moving the renewal date while answering doesn't ask again.
 */
export function renewalAnswered(answered: string | undefined, date: string): boolean {
  return !!answered && Math.abs(daysBetween(answered, date)) < 183
}

/**
 * The renewal Home is asking about for a yearly bill, if any: one that passed in the last 4 weeks, or the next one
 * once its reminder has started. Answered or not: the caller checks `renewalAnswered`. None with the reminder off.
 */
export function renewalInView(bill: Pick<RecurringBill, 'day' | 'month' | 'remindWeeks'>, today: string): { date: string; late: boolean } | undefined {
  if ((bill.remindWeeks ?? DEFAULT_REMIND_WEEKS) === 0 || bill.month === undefined) return undefined
  const next = nextRenewal(bill, today)
  const previous = billDate(`${Number(next.slice(0, 4)) - 1}-${next.slice(5, 7)}`, bill.day)
  if (previous < today && daysBetween(previous, today) <= RENEWAL_LATE_DAYS) return { date: previous, late: true }
  const from = reminderFrom(next, bill)
  return from && today >= from ? { date: next, late: false } : undefined
}

export type RenewalInView = { item: BudgetItem; bill: RecurringBill; date: string; late: boolean; tracked: boolean; answered: boolean }

/** Every yearly bill in this month's plan with a renewal in view, soonest first. */
export function renewalsInView(document: Pick<BudgetDocument, 'budget' | 'card' | 'bills'>, today: string): RenewalInView[] {
  const rows: RenewalInView[] = []
  for (const item of resolveBudget(document.budget, today.slice(0, 7)).items) {
    if (!item.bill || item.frequency !== 'annually') continue
    const view = renewalInView(item.bill, today)
    if (!view) continue
    rows.push({ item, bill: item.bill, ...view, tracked: billTracked(item.bill, document), answered: renewalAnswered(document.bills?.renewals[item.id], view.date) })
  }
  return rows.sort((a, b) => a.date.localeCompare(b.date) || a.item.name.localeCompare(b.item.name, 'en-GB'))
}

/** A new yearly price, and optionally a new renewal day and month, from the renewal's month. */
export type RenewalChange = { entryAmountPence: number; day: BillDay; month: number }

/**
 * Answer a renewal: Same price records it; with a change, Save new price also edits
 * the item from the renewal's month on. Unchanged when the item isn't a yearly bill that month.
 */
export function answerRenewal(document: BudgetDocument, itemId: string, date: string, change?: RenewalChange, now: Date = new Date()): BudgetDocument {
  const month = date.slice(0, 7)
  const item = resolveBudget(document.budget, month).items.find(row => row.id === itemId)
  if (!item?.bill || item.frequency !== 'annually') return document
  const same = !change || change.entryAmountPence === item.entryAmountPence && change.day === item.bill.day && change.month === item.bill.month
  const answered: BudgetDocument = { ...document, bills: { renewals: { ...document.bills?.renewals, [itemId]: date }, answers: { ...document.bills?.answers, [itemId]: { at: now.toISOString(), same } } } }
  if (same) return answered
  return { ...answered, budget: updateBudgetAtMonth(document.budget, month, items => items.map(row => row.id === itemId && row.bill
    ? { ...row, entryAmountPence: change.entryAmountPence, amountPence: monthlyContributionPence(change.entryAmountPence, 'annually'), bill: { ...row.bill, day: change.day, month: change.month } }
    : row)) }
}

/** Whether Save new price can change the item's price: not when it's split by fixed amounts that must add up to it. */
export function renewalPriceEditable(item: Pick<BudgetItem, 'funding'>): boolean {
  return item.funding !== 'fixed'
}

/** The next renewal after the one being answered, for a chosen day and month (YYYY-MM-DD). */
export function renewalAfter(date: string, day: BillDay, month: number): string {
  const mm = String(month).padStart(2, '0'), year = Number(date.slice(0, 4))
  const same = billDate(`${year}-${mm}`, day)
  return same > date ? same : billDate(`${year + 1}-${mm}`, day)
}

/**
 * Undo for an answer: puts back the answer before it and, when the price changed, this item in the renewal month's plan.
 * It does nothing once the answer, or an item whose price it changed, has been changed again.
 */
export function undoRenewalAnswer(press: Press, itemId: string, date: string): (current: BudgetDocument) => BudgetDocument {
  const month = date.slice(0, 7)
  const itemIn = (document: BudgetDocument) => resolveBudget(document.budget, month).items.find(row => row.id === itemId)
  const repriced = () => !sameValue(itemIn(press.before!), itemIn(press.after!))
  return undoing(press, document => [document.bills?.renewals[itemId], document.bills?.answers?.[itemId], repriced() && itemIn(document)], (current, before) => {
    const renewals = { ...current.bills?.renewals }
    const answered = before.bills?.renewals[itemId]
    if (answered) renewals[itemId] = answered
    else delete renewals[itemId]
    const answers = { ...current.bills?.answers }
    const answer = before.bills?.answers?.[itemId]
    if (answer) answers[itemId] = answer
    else delete answers[itemId]
    const undone: BudgetDocument = { ...current, bills: { renewals, ...Object.keys(answers).length ? { answers } : {} } }
    if (!repriced()) return undone
    // The item goes back whole, dates and all, unless another month of it has changed since. Then only this one does.
    const dated = (document: BudgetDocument) => document.budget.items.find(row => row.id === itemId)
    if (!sameValue(dated(current), dated(press.after!))) return { ...undone, budget: updateBudgetAtMonth(current.budget, month, items => items.map(row => row.id === itemId ? itemIn(before)! : row)) }
    return { ...undone, budget: { ...current.budget, items: current.budget.items.map(row => row.id === itemId ? dated(before)! : row) } }
  })
}

