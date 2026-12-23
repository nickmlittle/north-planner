import { NO_POTS } from './bankMakes'
import type { BudgetDocument } from './budgetDocument'
import { cardLoop, loopCard } from './cardLoop'
import { cancelMatch } from './cardRefunds'
import { waitingRows } from './cardSorting'
import { cardTracker } from './cardTracker'
import { isMade, movesModel, type MoveRow } from './moves'
import { destinationSide } from './ownership'

/** What one adult still has to send into the household's Amex pot, or has coming back from it. */
export type Owes = {
  /** Open Moves rows from this person's own pots and accounts. */
  sendPence: number
  /** Open Back to rows into them. */
  backPence: number
  /** The Amex pot's own account. */
  accountId: string
  /** Amex rows not sorted yet, waiting ones included. */
  unsorted: number
  /** What's missing could still change it: unsorted rows, or spending not uploaded. */
  soFar: boolean
  card: string
}

/**
 * What `personId` owes the household for the card, in the figures Moves shows. `stale`: card spending isn't all uploaded.
 * `stalePots`: linked pots whose amounts can't be asked for now, so they're left out.
 * Undefined with nobody to owe: one adult, or a card not paid from a pot of the household's.
 */
export function owes(document: BudgetDocument, personId: string, today: string, stale: boolean, stalePots: ReadonlySet<string> = NO_POTS): Owes | undefined {
  const tracker = cardTracker(document), card = loopCard(tracker)
  const pot = document.budget.pots.find(row => row.id === card?.setAside?.potId)
  if (!card || !pot || document.household.adults.length < 2 || destinationSide(document, { kind: 'pot', potId: pot.id }) !== 'household') return undefined
  const model = movesModel(document, today, undefined, stalePots)
  const open = (rows: readonly MoveRow[]) => rows.filter(row => !isMade(row) && destinationSide(document, row.destination) === personId).reduce((sum, row) => sum + row.pence, 0)
  const waiting = waitingRows(document).filter(row => row.cardId === card.id && !cancelMatch(tracker, row)).length
  const unsorted = (cardLoop(document, today)?.toSort ?? 0) + waiting
  return { sendPence: open(model.accounts.flatMap(account => account.rows)), backPence: open(model.backTo), accountId: pot.accountId, unsorted, soFar: stale || unsorted > 0, card: card.name }
}
