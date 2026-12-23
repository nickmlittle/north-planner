import type { BudgetDocument } from './budgetDocument'
import { lentToPaidBills } from './cardLoop'
import { cardTracker, parseStatementKey } from './cardTracker'
import type { BudgetDestination } from './monthlyBudget'
import { floatTopUpId } from './payFloat'
import { recordGapMove, setAsideCheck, undoGapMove } from './setAsideCheck'

/**
 * A top-up of the Amex pot made at Pay, recorded against what made the pot short. First earlier paid bills still owe it:
 * it's their top-up, so the pot still matches once this bill is paid. Then what a pot check found missing, which no bill
 * owes. The rest is for this bill. One send can be several records; its `id` ends each of theirs.
 */
export function recordPayTopUp<T extends Pick<BudgetDocument, 'budget' | 'card' | 'ticks'>>(document: T, statementKey: string, pence: number, now: Date, id: string, source: BudgetDestination, today: string): T {
  const card = cardTracker(document).cards.find(row => row.id === parseStatementKey(statementKey)?.cardId)
  if (!card) return document
  const missing = Math.max(0, -(setAsideCheck(document, card.id, today)?.gapPence ?? 0))
  let left = pence, next = document
  const record = (most: number, recordId: string) => {
    const part = Math.min(left, most)
    if (part <= 0) return
    next = recordGapMove(next, card.id, -part, now, recordId, source)
    left -= part
  }
  for (const bill of lentToPaidBills(document, card, today)) record(bill.pence, floatTopUpId(bill.statementKey, id))
  record(missing, `top-up:${id}`)
  record(left, floatTopUpId(statementKey, id))
  return next
}

/** Undo one send of a top-up made at Pay: all its records. */
export function undoPayTopUp<T extends Pick<BudgetDocument, 'card'>>(document: T, id: string): T {
  return (cardTracker(document).gapMoves ?? []).filter(row => row.id.endsWith(`:${id}`)).reduce((next, row) => undoGapMove(next, row.id), document)
}
