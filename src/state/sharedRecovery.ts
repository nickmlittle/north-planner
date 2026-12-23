import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { onlyInTab, savedOnDevice } from '../components/saveStatus'
import type { OpenLatestResult, SharedBudgetProblem, SharedBudgetSave, SharedBudgetState } from './useSharedHouseholdBudget'

/** The shared editor's save state and drafts, for the notice on every screen and the list in Settings. */
export type SharedRecovery = Pick<SharedBudgetState, 'save' | 'localOnly' | 'problem' | 'drafts' | 'heldDraftId' | 'draftsUnreadable'> & {
  refresh: () => Promise<unknown>
  retry: () => Promise<unknown>
  openLatest: () => Promise<OpenLatestResult>
  discardDraft: (id: string, versionId: string) => Promise<boolean>
}

export const SharedRecoveryContext = createContext<SharedRecovery | null>(null)

/** The header's words for the shared editor. Anything not in the shared budget is never "Saved". */
export function sharedStatusLabel({ save, localOnly, problem }: { save: SharedBudgetSave; localOnly: boolean; problem: SharedBudgetProblem | null }) {
  if (localOnly) return onlyInTab
  if (save === 'saved') return 'Saved'
  if (save === 'saving') return 'Saving…'
  return save === 'unsaved' && !problem ? 'Unsaved changes' : savedOnDevice
}

/**
 * Waits for the edit just made to be in the shared budget: true once everything is saved, false as soon as it can't be, with
 * a draft held, a refusal, or the server out of reach. Ask straight after the edit.
 */
export function useSaveLanded(): () => Promise<boolean> {
  const recovery = useContext(SharedRecoveryContext), [asked, setAsked] = useState<(landed: boolean) => void>()
  const { save = 'saved', heldDraftId = null, problem = null } = recovery ?? {}
  // A promise settles once, so what happens to the budget after its answer changes nothing.
  useEffect(() => {
    if (!asked) return
    if (heldDraftId || problem || save === 'conflict' || save === 'rejected') asked(false)
    else if (save === 'saved') asked(true)
  }, [asked, save, heldDraftId, problem])
  return useCallback(() => new Promise(resolve => { setAsked(() => resolve) }), [])
}
