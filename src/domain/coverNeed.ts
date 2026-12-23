import type { BudgetDocument } from './budgetDocument'
import { checkTime, localDate, monthOf } from './cardTracker'
import type { BudgetItem } from './monthlyBudget'
import { potBalance } from './potBalances'
import { nextPayLands } from './recurringBills'
import { paydayBehind } from './sectionsModel'

/** `known` is false when North doesn't know what the pot holds: then it may be short, by up to the whole payment. */
export type CoverNeed = { potId: string; pence: number; known: boolean }

/**
 * What a new item leaves its pot short by this month, as the pot was filled before the item was in the plan. Only the
 * item's own part: a shortfall that was already there is Home's to find. Null when there's nothing to move, and while
 * this month's payday moves are still being made, as those then ask for the extra themselves.
 */
export function coverNeed(before: BudgetDocument, after: BudgetDocument, item: BudgetItem, firstPayment: string, today: string): CoverNeed | null {
  const month = monthOf(today)
  if (monthOf(firstPayment) !== month || item.destination.kind !== 'pot') return null
  if (nextPayLands(after, today) && paydayBehind(after, today).live <= month) return null
  const { potId } = item.destination
  // The first payment is the whole of a yearly price, not the month's part of it.
  const payment = item.entryAmountPence
  const { checked, freePence } = potBalance(before, potId, today)
  if (!checked || freePence === undefined) return payment > 0 ? { potId, pence: payment, known: false } : null
  // The balance entered then already allows for it.
  if (firstPayment < localDate(new Date(checkTime(checked)))) return null
  const pence = Math.min(payment, payment - freePence)
  return pence > 0 ? { potId, pence, known: true } : null
}
