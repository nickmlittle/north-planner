import type { BudgetDocument } from './budgetDocument'
import { cardTracker, localDate, type BillPayment, type CardTracker } from './cardTracker'
import { monthlyContributionPence, updateBudgetAtMonth } from './monthlyBudget'

/**
 * A bill someone has said is paid: what it really cost, when, and what paid it. It takes the place of the payment North
 * would assume on the bill's date. One per bill per month.
 */

const same = (itemId: string, month: string) => (row: BillPayment) => row.itemId === itemId && row.month === month

/** Record it, replacing what the same bill held for that month. */
export function recordBillPayment<T extends Pick<BudgetDocument, 'card'>>(document: T, payment: Omit<BillPayment, 'at'>, now: Date): T {
  const tracker = cardTracker(removeBillPayment(document, payment.itemId, payment.month))
  return { ...document, card: { ...tracker, billPayments: [...tracker.billPayments ?? [], { ...payment, at: now.toISOString() }] } }
}

/** Back to what North assumes. */
export function removeBillPayment<T extends Pick<BudgetDocument, 'card'>>(document: T, itemId: string, month: string): T {
  const tracker = cardTracker(document)
  if (!tracker.billPayments?.some(same(itemId, month))) return document
  const billPayments = tracker.billPayments.filter(row => !same(itemId, month)(row))
  const next: CardTracker = { ...tracker, billPayments }
  if (!billPayments.length) delete next.billPayments
  return { ...document, card: next }
}

/**
 * Whether a payment made on `date` was already out of a balance entered at `checkedAt`: yes before that day, no after
 * it. On the day itself only the person knows.
 */
export function alreadyInBalance(date: string, checkedAt: string): boolean | undefined {
  const entered = localDate(new Date(checkedAt))
  return date < entered ? true : date > entered ? false : undefined
}

/** The item's price from `fromMonth` until its next change of price: the yearly price for a yearly bill, otherwise the monthly amount. */
export function updateBillPrice<T extends Pick<BudgetDocument, 'budget'>>(document: T, itemId: string, fromMonth: string, pence: number): T {
  return { ...document, budget: updateBudgetAtMonth(document.budget, fromMonth, items => items.map(item => item.id === itemId
    ? { ...item, entryAmountPence: pence, amountPence: monthlyContributionPence(pence, item.frequency) }
    : item)) }
}
