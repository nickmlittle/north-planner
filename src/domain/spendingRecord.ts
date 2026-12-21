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

/**
 * Spending's month menu, for the trend and the record alike: the months with anything in them, the month in view and the
 * calendar month, newest first. A month that hasn't started isn't in it, even once Home has turned to it after payday.
 */
export const recordMonths = (tracker: Pick<CardTracker, 'transactions'>, month: string, today: string) =>
  [...new Set([month, monthOf(today), ...tracker.transactions.map(row => monthOf(row.date))])].filter(value => value <= monthOf(today)).sort((a, b) => b.localeCompare(a))

/** Whether a payment to the card came from the Amex pot: the first bill the pot covers had closed by then. */
export function paidFromAmexPot(tracker: Pick<CardTracker, 'cards'>, payment: Pick<CardTransaction, 'cardId' | 'date'>): boolean {
  const from = tracker.cards.find(card => card.id === payment.cardId)?.setAside?.fromCloseDate
  return !!from && payment.date > from
}
