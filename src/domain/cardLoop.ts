import type { BudgetDocument } from './budgetDocument'
import { potBills } from './billSum'
import { transactionsToSort } from './cardSorting'
import { cardTracker } from './cardTracker'
import { toMove, type ToMoveRow } from './setAside'
import { formatGBP } from '../formatting/money'

/**
 * The card's loop, as the sidebar line says it: "4 to sort · £140.59 to move". To sort: the card's transactions still to
 * sort (Spending's count). To move: what's sorted and not in the card's pot yet, across its bills not paid yet (`toMove`).
 */
export type CardLoop = { toSort: number; toMovePence: number }

/** The loop for the card the review is for: the one paid from a pot, else the first. Undefined with no card. */
export function cardLoop(document: Pick<BudgetDocument, 'budget' | 'card' | 'ticks'>, today: string): CardLoop | undefined {
  const tracker = cardTracker(document)
  const card = tracker.cards.find(row => row.setAside) ?? tracker.cards[0]
  if (!card) return undefined
  const toSort = transactionsToSort(tracker).filter(row => row.cardId === card.id).length
  const toMovePence = loopMoveRows(document, card.id, today).reduce((sum, row) => sum + row.pence, 0)
  return { toSort, toMovePence }
}

/** The rows the loop's to-move counts: sorted and not in the card's pot yet, on bills not paid yet. Moves lists the same. */
export function loopMoveRows(document: Pick<BudgetDocument, 'budget' | 'card' | 'ticks'>, cardId: string, today: string): ToMoveRow[] {
  const unpaid = new Set(potBills(document, cardId, today).map(bill => bill.statementKey))
  return toMove(document, cardId, undefined, today).filter(row => unpaid.has(row.transaction.statementKey))
}

/** "4 to sort · £140.59 to move", naming only the parts that aren't zero. */
export const loopText = (loop: CardLoop) => [loop.toSort ? `${loop.toSort} to sort` : '', loop.toMovePence ? `${formatGBP(loop.toMovePence / 100)} to move` : ''].filter(Boolean).join(' · ')
