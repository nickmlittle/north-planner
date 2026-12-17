import type { BudgetDocument } from './budgetDocument'
import { cardTracker, monthOf, type CardTracker, type CardTransaction } from './cardTracker'
import { countedTotals, heldOut } from './expectingBack'

/**
 * What these transactions came to. Anything held as expecting back isn't spent yet, as in the pots' own figures. With
 * `destinations` (`destinationKey`), only the share that went to those counts, so a split adds its part and the total
 * is what that pot spent.
 */
export function recordPence(document: Pick<BudgetDocument, 'card'>, transactions: readonly CardTransaction[], today: string, destinations: readonly string[] = []): number {
  const held = heldOut(cardTracker(document), today)
  return transactions.reduce((total, row) => {
    if (!row.sort) return destinations.length ? total : total + row.amountPence
    return [...countedTotals(row, held)].reduce((sum, [key, part]) => !destinations.length || destinations.includes(key) ? sum + part.pence : sum, total)
  }, 0)
}

/** The months with anything in them, newest first, and any in `also` (the month in view, this month). */
export const recordMonths = (tracker: Pick<CardTracker, 'transactions'>, also: readonly string[] = []) =>
  [...new Set([...also, ...tracker.transactions.map(row => monthOf(row.date))])].sort((a, b) => b.localeCompare(a))

/** Whether a payment to the card came from the Amex pot: the first bill the pot covers had closed by then. */
export function paidFromAmexPot(tracker: Pick<CardTracker, 'cards'>, payment: Pick<CardTransaction, 'cardId' | 'date'>): boolean {
  const from = tracker.cards.find(card => card.id === payment.cardId)?.setAside?.fromCloseDate
  return !!from && payment.date > from
}
