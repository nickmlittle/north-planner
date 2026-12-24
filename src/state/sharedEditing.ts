import { createContext, useContext, useState, type Dispatch, type SetStateAction } from 'react'
import type { BudgetDocument } from '../domain/budgetDocument'
import type { HouseholdBudgetScope } from './householdBudgetApi'
import type { ApplyResult, EditBase } from './useSharedHouseholdBudget'

/** What screens need to know about a shared household. Absent in local and per-account budgets. */
export type SharedEditing = {
  /** The adult linked to the signed-in account: who a new tick or confirmation is recorded against. */
  adultId: string
  /** Who is asking, for what is read beside the budget. */
  scope?: HouseholdBudgetScope
  activeAdultIds: string[]
  /** Linked now or before. They can be renamed, not removed. */
  protectedAdultIds: string[]
  capture: () => EditBase | null
  /** The saved budget on screen. Absent while it has changes that aren't saved. */
  revision?: number
  /** Reads the saved budget again, for when the server says it has moved on. */
  reread?: () => Promise<void>
  apply: (base: EditBase, update: SetStateAction<BudgetDocument>) => ApplyResult
}

export const SharedEditingContext = createContext<SharedEditing | null>(null)
export const useSharedEditing = () => useContext(SharedEditingContext)

export function sharedEditing(
  editor: { captureEditBase: SharedEditing['capture']; applyFromBase: SharedEditing['apply']; revision?: number | null; refresh?: () => Promise<void> },
  people: Pick<SharedEditing, 'adultId' | 'scope' | 'activeAdultIds' | 'protectedAdultIds'>,
): SharedEditing {
  return { ...people, capture: editor.captureEditBase, ...editor.revision != null ? { revision: editor.revision } : {}, ...editor.refresh ? { reread: editor.refresh } : {}, apply: editor.applyFromBase }
}

export const heldMessage = 'The shared budget changed, so North kept this as a draft and didn’t save it to the shared budget. Close this and open it again to make the change.'
/** While the editor is in conflict, opening the form again would meet the same conflict. */
export const heldInConflictMessage = 'The shared budget changed, so North kept this as a draft and didn’t save it to the shared budget. Close this, choose Open latest budget, then make the change again.'
export const unavailableMessage = 'North can’t save this right now. What you typed is still here.'

/**
 * For a form or confirmation that submits what it showed when it opened. `capture` then; `apply` on submit.
 * `apply` returns why it didn't save, so the form keeps its input, or nothing when it did. Without a shared
 * household it's a plain `setDocument`. A change that says when it was made takes `time`: submitted again after it was
 * held, it's then the same change, so the same draft.
 */
export function useFormEdit(setDocument: Dispatch<SetStateAction<BudgetDocument>>) {
  const shared = useSharedEditing()
  const [held] = useState(() => new WeakMap<EditBase, Date>())
  return {
    capture: (): EditBase | null => shared?.capture() ?? null,
    time(base: EditBase | null, now: () => Date = () => new Date()): Date {
      const at = base && held.get(base) || now()
      if (base) held.set(base, at)
      return at
    },
    apply(base: EditBase | null, update: (current: BudgetDocument) => BudgetDocument): string | undefined {
      if (!shared) { setDocument(update); return undefined }
      const result = base ? shared.apply(base, update) : { kind: 'unavailable' as const }
      if (base && result.kind !== 'held') held.delete(base)
      if (result.kind === 'applied') return undefined
      return result.kind !== 'held' ? unavailableMessage : result.conflict ? heldInConflictMessage : heldMessage
    },
  }
}
