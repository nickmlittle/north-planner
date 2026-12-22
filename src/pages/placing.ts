import { useState, type Dispatch, type SetStateAction } from 'react'
import { flushSync } from 'react-dom'
import type { BudgetDocument } from '../domain/budgetDocument'
import { clearWaiting, restoreSort } from '../domain/cardSorting'
import { cardTracker, type CardTransaction } from '../domain/cardTracker'
import type { BudgetDestination } from '../domain/monthlyBudget'
import { sameValue, undoing, type Press } from '../domain/undo'
import { useFormEdit } from '../state/sharedEditing'
import type { EditBase } from '../state/useSharedHouseholdBudget'

type SetDocument = Dispatch<SetStateAction<BudgetDocument>>

/** The newest thing that happened to a row, said above the rows on Sort and Spending. A placement has its Undo. */
export type RowEvent = {
  text: string
  undo?: (current: BudgetDocument) => BudgetDocument
  /** The row Undo puts back, to say so and to return to it. */
  row?: { id: string; undone: string }
  /** What the placement did: a rule made with it would outlive its Undo, so it has none. */
  press?: Press
}

/** What a press did to a row, and so what its Undo may put back. */
const placedAs = (id: string) => (document: BudgetDocument) => { const row = cardTracker(document).transactions.find(item => item.id === id); return row && { sort: row.sort, waiting: row.waiting } }

/** Undo for a row as it is now: back where it was, in To sort or still waiting. */
export const restoring = (row: CardTransaction, press: Press): Pick<RowEvent, 'undo' | 'row' | 'press'> => row.kind !== 'purchase' ? {} : {
  undo: undoing(press, placedAs(row.id), current => restoreSort(current, row.id, row.sort, row.waiting)),
  row: { id: row.id, undone: `${row.description} is back ${row.sort ? 'where it was' : row.waiting ? 'in Waiting' : 'in To sort'}` }, press,
}

/** Undo for a row just marked waiting: back in To sort. */
export const unmarking = (row: CardTransaction, press: Press): Pick<RowEvent, 'undo' | 'row'> => ({
  undo: undoing(press, placedAs(row.id), current => clearWaiting(current, row.id)), row: { id: row.id, undone: `${row.description} is back in To sort` },
})

const rulesOf = (document: BudgetDocument | undefined) => document && cardTracker(document).rules
/** Whether the event can be undone: not when a rule was made or changed with it. */
export const undoable = (event: RowEvent | null) => !!event?.undo && sameValue(rulesOf(event.press?.before), rulesOf(event.press?.after))

/** Said in place of what an Undo did, when someone has changed what it would put back. */
export const CHANGED_SINCE = 'Changed since, so it wasn’t undone'

/** Makes an Undo on screen at once, and says whether it did anything. */
export function madeUndo(setDocument: SetDocument, undo: (current: BudgetDocument) => BudgetDocument): boolean {
  let undone = false
  flushSync(() => setDocument(current => { const next = undo(current); undone = next !== current; return next }))
  return undone
}

/**
 * The row open in place: the pot chosen for it so far, and the budget it was opened on. Placing it submits what it
 * showed, so someone else's change since keeps it open and says why. This page's own changes elsewhere don't count: they
 * go through `write`.
 */
export function useOpenRow(setDocument: SetDocument) {
  const edit = useFormEdit(setDocument)
  const [open, setOpen] = useState<{ id: string; choice?: BudgetDestination; base: EditBase | null; kept?: string } | null>(null)
  const write: SetDocument = update => {
    const upToDate = open?.base?.editVersion === edit.capture()?.editVersion
    setDocument(update)
    if (upToDate) setOpen(row => row && { ...row, base: edit.capture() })
  }
  return {
    open, write,
    openRow: (id: string, choice?: BudgetDestination) => setOpen({ id, base: edit.capture(), ...choice ? { choice } : {} }),
    choose: (choice: BudgetDestination) => setOpen(row => row && { ...row, choice }),
    close: () => setOpen(null),
    /** Whether the open row was placed. If not, it says why. */
    place(change: (current: BudgetDocument, at: Date) => BudgetDocument) {
      const base = open?.base ?? null, at = edit.time(base)
      const kept = edit.apply(base, current => change(current, at))
      setOpen(row => kept && row ? { ...row, kept } : null)
      return !kept
    },
  }
}
/** A sentence without its full stop, as a status line. */
export const withoutStop = (text: string) => text.replace(/\.$/, '')
