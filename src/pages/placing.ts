import type { BudgetDocument } from '../domain/budgetDocument'
import { restoreSort } from '../domain/cardSorting'
import type { CardTransaction } from '../domain/cardTracker'

/** The newest thing that happened to a row, said above the rows on Sort and Spending. A placement has its Undo. */
export type RowEvent = {
  text: string
  undo?: (current: BudgetDocument) => BudgetDocument
  /** The row Undo puts back, to say so and to return to it. */
  row?: { id: string; undone: string }
  /** The rules when it happened: one made with the placement would outlive its Undo, so it has none. */
  rules?: string
}

/** Undo for a row as it is now: back where it was, in To sort or still waiting. */
export const restoring = (row: CardTransaction, rules: string): Pick<RowEvent, 'undo' | 'row' | 'rules'> => row.kind !== 'purchase' ? {} : {
  undo: current => restoreSort(current, row.id, row.sort, row.waiting),
  row: { id: row.id, undone: `${row.description} is back ${row.sort ? 'where it was' : row.waiting ? 'in Waiting' : 'in To sort'}` }, rules,
}

/** Whether the event can still be undone: not once a rule was made with it. */
export const undoable = (event: RowEvent | null, rules: string) => !!event?.undo && (event.rules === undefined || event.rules === rules)

/** A sentence without its full stop, as a status line. */
export const withoutStop = (text: string) => text.replace(/\.$/, '')
