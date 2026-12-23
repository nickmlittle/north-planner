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

/** A save that hasn't settled by now isn't going to while someone waits. */
const SETTLES_MS = 30_000

/**
 * Waits for the edit just made to be in the shared budget: true once everything is saved, false as soon as it can't be, with
 * a draft held, a refusal, the server out of reach, or no room on this device to keep the edit until it's sent. It always
 * answers: false when nothing has settled in time. Ask straight after the edit.
 */
export function useSaveLanded(): () => Promise<boolean> {
  const recovery = useContext(SharedRecoveryContext), [asked, setAsked] = useState<(landed: boolean) => void>()
  const { save = 'saved', localOnly = false, heldDraftId = null, problem = null } = recovery ?? {}
  // A promise settles once, so what happens to the budget after its answer changes nothing.
  useEffect(() => {
    if (!asked) return
    if (heldDraftId || problem || save === 'conflict' || save === 'rejected') asked(false)
    else if (save === 'saved') asked(true)
    else if (localOnly) asked(false)
  }, [asked, save, localOnly, heldDraftId, problem])
  useEffect(() => {
    if (!asked) return
    const timer = window.setTimeout(() => asked(false), SETTLES_MS)
    return () => window.clearTimeout(timer)
  }, [asked])
  return useCallback(() => new Promise(resolve => { setAsked(() => resolve) }), [])
}
