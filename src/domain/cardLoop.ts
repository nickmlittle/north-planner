import type { BudgetDocument } from './budgetDocument'
import { potBills } from './billSum'
import { cancelMatch } from './cardRefunds'
import { transactionsToSort } from './cardSorting'
import { cardTracker, type CardTracker } from './cardTracker'
import { toMove, type ToMoveRow } from './setAside'
import { formatGBP } from '../formatting/money'

/**
 * The card's loop, as the sidebar line says it: "4 to sort · £140.59 to move". To sort: the card's transactions still to
 * sort (Spending's count). To move: what's sorted and not in the card's pot yet, across its bills not paid yet (`toMove`).
 * Lines sorted to the card's pot itself are already there, so they're not to move.
 */
export type CardLoop = { toSort: number; toMovePence: number }

/** The card the review is for: the one paid from a pot, else the first. Undefined with no card. */
export const loopCard = (tracker: Pick<CardTracker, 'cards'>) => tracker.cards.find(row => row.setAside) ?? tracker.cards[0]

/** The loop for the card the review is for (`loopCard`). Undefined with no card. */
export function cardLoop(document: Pick<BudgetDocument, 'budget' | 'card' | 'ticks'>, today: string): CardLoop | undefined {
  const tracker = cardTracker(document)
  const card = loopCard(tracker)
  if (!card) return undefined
  // A refund that cancels its purchase out is placed for you (Sort's Placed for you), so it isn't to sort.
  const toSort = transactionsToSort(tracker).filter(row => row.cardId === card.id && !cancelMatch(tracker, row)).length
  const potId = card.setAside?.potId
  const toMovePence = loopMoveRows(document, card.id, today).flatMap(row => row.lines)
    .filter(line => !(line.destination.kind === 'pot' && line.destination.potId === potId)).reduce((sum, line) => sum + line.amountPence, 0)
  return { toSort, toMovePence }
}

/**
 * The rows the loop's to-move counts: sorted and not in the card's pot yet, on bills not paid yet. Moves lists the same.
 * Rows the buffer covered at Pay (a stored Front) pay their source back, not the pot: they're left out.
 */
export function loopMoveRows(document: Pick<BudgetDocument, 'budget' | 'card' | 'ticks'>, cardId: string, today: string): ToMoveRow[] {
  const unpaid = new Set(potBills(document, cardId, today).map(bill => bill.statementKey))
  return toMove(document, cardId, undefined, today).filter(row => !row.front && unpaid.has(row.transaction.statementKey))
}

/** "4 to sort · £140.59 to move", naming only the parts that aren't zero. */
export const loopText = (loop: CardLoop) => [loop.toSort ? `${loop.toSort} to sort` : '', loop.toMovePence ? `${formatGBP(loop.toMovePence / 100)} to move` : ''].filter(Boolean).join(' · ')
