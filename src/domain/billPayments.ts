import type { BudgetDocument } from './budgetDocument'
import { cardTracker, checkTime, localDate, monthOf, sameDestination, shiftMonth, type BillPayment, type CardTracker, type PotCheck } from './cardTracker'
import { monthlyContributionPence, potFirst, updateBudgetAtMonth, type BudgetDestination } from './monthlyBudget'
import { checkedOf, isPotHere } from './potBalances'
import { monthBills } from './recurringBills'

/**
 * A bill someone has said is paid: what it really cost, when, and what paid it. It takes the place of the payment North
 * would assume on the bill's date. One per bill per month.
 */

const same = (itemId: string, month: string) => (row: BillPayment) => row.itemId === itemId && row.month === month

/** What a payment's source held when it was last entered. */
export function sourceCheck(document: Pick<BudgetDocument, 'budget' | 'card'>, source: BudgetDestination): PotCheck | undefined {
  return source.kind === 'pot' ? checkedOf(document, source.potId) : cardTracker(document).accounts?.[source.accountId]?.checkedBalance
}

/**
 * Record it, replacing what the same bill held for that month. A correction from the same source keeps the time it was
 * first recorded, so a check made since still counts it, unless it's now to come off a balance entered since. An account
 * and its main pot are the same source.
 */
export function recordBillPayment<T extends Pick<BudgetDocument, 'budget' | 'card'>>(document: T, payment: Omit<BillPayment, 'at'>, now: Date): T {
  const before = cardTracker(document).billPayments?.find(same(payment.itemId, payment.month))
  const check = sourceCheck(document, payment.source), stamp = now.toISOString()
  const keeps = before && before.at < stamp && sameDestination(potFirst(document.budget, before.source), potFirst(document.budget, payment.source)) && (payment.inBalance || !check || checkTime(check) <= before.at)
  const tracker = cardTracker(removeBillPayment(document, payment.itemId, payment.month))
  return { ...document, card: { ...tracker, billPayments: [...tracker.billPayments ?? [], { ...payment, at: keeps ? before.at : stamp }] } }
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

const billKey = (itemId: string, month: string) => `${itemId}:${month}`

/**
 * The bills North has as gone from a pot now, by item and month: every one recorded as paid from it, and its own that
 * North assumes went out in the last twelve months.
 */
export function billsAlreadyOut(document: Pick<BudgetDocument, 'budget' | 'card'>, potId: string, now: Date): Record<string, number> {
  const today = localDate(now), here = isPotHere(document.budget, potId)
  const out: Record<string, number> = {}
  for (let back = 0; back < 12; back++) {
    const month = shiftMonth(monthOf(today), -back)
    for (const bill of monthBills(document, month, today)) if (bill.state === 'paid' && !bill.tracked && !bill.payment && bill.destination.kind === 'pot' && bill.destination.potId === potId) out[billKey(bill.itemId, month)] = bill.amountPence
  }
  for (const payment of cardTracker(document).billPayments ?? []) if (here(payment.source)) out[billKey(payment.itemId, payment.month)] = payment.pence
  return out
}

/**
 * How much of a check's gap is explained by bills recorded since as paid from the pot and already out of the checked
 * balance: what each cost beyond what North already had as gone, negative when it cost less.
 */
export function laterBills(document: Pick<BudgetDocument, 'budget' | 'card'>, potId: string, checkedAt: string, alreadyOut: Readonly<Record<string, number>>): number {
  const here = isPotHere(document.budget, potId)
  return (cardTracker(document).billPayments ?? []).filter(row => row.at > checkedAt && row.inBalance && here(row.source))
    .reduce((total, row) => total + row.pence - (alreadyOut[billKey(row.itemId, row.month)] ?? 0), 0)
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
