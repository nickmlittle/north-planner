import type { BudgetDocument } from '../domain/budgetDocument'
import { cardTracker, type CardTransaction } from '../domain/cardTracker'
import type { BudgetDestination } from '../domain/monthlyBudget'

/**
 * The pot or account a merchant went to last time, when it went to one: the one suggestion that fills Sort's picker.
 * Without one the picker reads "Pot" and waits for a choice.
 */
export function lastTimeSuggestion(document: Pick<BudgetDocument, 'card'>, row: CardTransaction): BudgetDestination | undefined {
  const previous = cardTracker(document).transactions.filter(other => other.id !== row.id && other.merchant === row.merchant && other.sort?.lines.length === 1)
    .sort((a, b) => b.date.localeCompare(a.date))[0]
  return previous?.sort?.lines[0]?.destination
}
