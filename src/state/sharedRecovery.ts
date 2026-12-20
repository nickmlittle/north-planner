import { createContext } from 'react'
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
