/** A stand-in household server and the shared editor around one screen, for stale-form regressions. */
import { act, render } from '@testing-library/react'
import type { Dispatch, ReactNode, SetStateAction } from 'react'
import type { Mock } from 'vitest'
import type { BudgetDocument } from '../domain/budgetDocument'
import { SharedEditingContext, sharedEditing, type SharedEditing } from '../state/sharedEditing'
import { SharedRecoveryContext } from '../state/sharedRecovery'
import { useSharedHouseholdBudget } from '../state/useSharedHouseholdBudget'

type Api = { getHouseholdBudgetRoute: Mock; readHouseholdBudget: Mock; submitHouseholdBudget: Mock }
const scope = { userId: 'user-1', householdId: 'household-1', membershipId: 'membership-1', adultId: 'ada' }

/** A signed-in adult with no live editor, for tests of who gets recorded. */
export const sharedAs = (adultId: string): SharedEditing => ({ adultId, activeAdultIds: [adultId], protectedAdultIds: [adultId], capture: () => null, apply: () => ({ kind: 'unavailable' }) })

export function renderShared(api: Api, initial: BudgetDocument, screen: (document: BudgetDocument, setDocument: Dispatch<SetStateAction<BudgetDocument>>) => ReactNode) {
  const server = { revision: 1, document: initial }
  api.getHouseholdBudgetRoute.mockResolvedValue({ kind: 'shared', scope, activeAdultIds: [], protectedAdultIds: [] })
  api.readHouseholdBudget.mockImplementation(async () => ({ kind: 'loaded', current: { ...server }, previous: null }))
  api.submitHouseholdBudget.mockImplementation(async () => ({ kind: 'saved', revision: server.revision += 1 }))
  const editor = {} as { current: ReturnType<typeof useSharedHouseholdBudget> }
  function Shared() {
    const state = useSharedHouseholdBudget(scope)
    editor.current = state
    if (!state.document) return null
    return <SharedRecoveryContext.Provider value={state}><SharedEditingContext.Provider value={sharedEditing(state, { adultId: scope.adultId, activeAdultIds: [], protectedAdultIds: [] })}>{screen(state.document, state.setDocument)}</SharedEditingContext.Provider></SharedRecoveryContext.Provider>
  }
  render(<Shared/>)
  return {
    server,
    editor,
    /** The other person saves, and this tab refreshes. */
    async otherSaves(change: (document: BudgetDocument) => BudgetDocument) {
      server.revision += 1
      server.document = change(server.document)
      await act(async () => { await editor.current.refresh() })
    },
  }
}
