import type { BudgetDocument } from './budgetDocument'
import { countedTotals, type Held } from './expectingBack'
import { destinationKey, monthOf, type CardTracker, type CardTransaction } from './cardTracker'
import { resolveBudget, type BudgetDestination } from './monthlyBudget'

/** Pace thresholds, in one place: ahead of pace when spent − expected ≥ max(£10, 10% of Planned). */
export const PACE_AHEAD_MIN_PENCE = 1000
export const PACE_AHEAD_SHARE = 0.1

/** Transactions that count in a month: purchases and refunds dated in it. Payments never count. */
export const monthTransactions = (tracker: Pick<CardTracker, 'transactions'>, month: string) => tracker.transactions.filter(row => row.kind !== 'payment' && monthOf(row.date) === month)

/** Σ split lines by destination for these transactions, less anything held as expecting back (`heldOut`). */
export function spentByDestination(transactions: readonly CardTransaction[], held?: Held): Map<string, { destination: BudgetDestination; pence: number }> {
  const spent = new Map<string, { destination: BudgetDestination; pence: number }>()
  for (const transaction of transactions) for (const [key, line] of countedTotals(transaction, held)) {
    const row = spent.get(key) ?? { destination: line.destination, pence: 0 }
    row.pence += line.pence
    spent.set(key, row)
  }
  return spent
}

/** Planned per destination: the month's resolved items, monthly amounts. */
export function plannedByDestination(document: Pick<BudgetDocument, 'budget'>, month: string): Map<string, { destination: BudgetDestination; pence: number }> {
  const planned = new Map<string, { destination: BudgetDestination; pence: number }>()
  for (const item of resolveBudget(document.budget, month).items) {
    const key = destinationKey(item.destination)
    const row = planned.get(key) ?? { destination: item.destination, pence: 0 }
    row.pence += item.amountPence
    planned.set(key, row)
  }
  return planned
}
