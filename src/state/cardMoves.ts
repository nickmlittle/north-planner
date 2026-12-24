import type { BudgetDocument } from '../domain/budgetDocument'
import { cardTracker } from '../domain/cardTracker'
import type { BudgetDestination } from '../domain/monthlyBudget'
import { isMade, lastMovedAt, type MoveRow, type MovesModel } from '../domain/moves'
import type { AskedMove } from '../domain/northMoves'
import type { AccountRows } from './accountsApi'
import { moveEnds } from './bankRows'
import type { HouseholdBudgetScope } from './householdBudgetApi'

type Viewer = Pick<HouseholdBudgetScope, 'membershipId' | 'adultId'>

/** The moves inside the Amex pot's own account: the only ones North could make. */
export const homeRows = (model: MovesModel): MoveRow[] => [...model.accounts.flatMap(account => account.rows), ...model.backTo].filter(row => !row.transfer)

/** A row's two ends at the bank, or nothing with no Amex pot. */
export function cardMoveEnds(document: BudgetDocument, model: MovesModel, row: MoveRow, rows: AccountRows, viewer: Viewer) {
  const potId = cardTracker(document).cards.find(card => card.setAside)?.setAside?.potId
  if (!potId) return undefined
  const hub: BudgetDestination = { kind: 'pot', potId }, [from, to] = model.backTo.includes(row) ? [hub, row.destination] : [row.destination, hub]
  return moveEnds(rows, document, viewer, from, to)
}

/** What Moves asks North for: each of those still to make. */
export const askedCardMoves = (document: BudgetDocument, model: MovesModel, rows: AccountRows, viewer: Viewer): AskedMove[] => homeRows(model).filter(row => !isMade(row)).flatMap(row => {
  const ends = cardMoveEnds(document, model, row, rows, viewer), movedAt = lastMovedAt(document, row.key)
  return ends ? [{ key: row.key, pence: row.pence, ...ends, ...movedAt ? { movedAt } : {} }] : []
})
