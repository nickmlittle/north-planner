/** A stand-in household server and the shared editor around one screen, for stale-form regressions. */
import { act, render } from '@testing-library/react'
import { vi, type Mock } from 'vitest'
import type { Dispatch, ReactNode, SetStateAction } from 'react'
import { decodeBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import type { HouseholdBudgetAttempt } from '../state/householdBudgetApi'
import { SharedEditingContext, sharedEditing, type SharedEditing } from '../state/sharedEditing'
import { SharedRecoveryContext } from '../state/sharedRecovery'
import { useSharedHouseholdBudget } from '../state/useSharedHouseholdBudget'

type Api = { getHouseholdBudgetRoute: Mock; readHouseholdBudget: Mock; submitHouseholdBudget: Mock }
const scope = { userId: 'user-1', householdId: 'household-1', membershipId: 'membership-1', adultId: 'ada' }

/** A signed-in adult with no live editor, for tests of who gets recorded. */
export const sharedAs = (adultId: string): SharedEditing => ({ adultId, activeAdultIds: [adultId], protectedAdultIds: [adultId], capture: () => null, apply: () => ({ kind: 'unavailable' }) })

/** The server keeps `jsonb`, which gives every object's keys back in an order of its own. */
const reordered = (value: unknown): unknown => Array.isArray(value) ? value.map(reordered)
  : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).reverse().map(([key, child]) => [key, reordered(child)])) : value
const asRead = (document: BudgetDocument) => decodeBudgetDocument(reordered(JSON.parse(JSON.stringify(document))))!

export function renderShared(api: Api, initial: BudgetDocument, screen: (document: BudgetDocument, setDocument: Dispatch<SetStateAction<BudgetDocument>>) => ReactNode) {
  const server = { revision: 1, document: initial }
  api.getHouseholdBudgetRoute.mockResolvedValue({ kind: 'shared', scope, activeAdultIds: [], protectedAdultIds: [] })
  api.readHouseholdBudget.mockImplementation(async () => ({ kind: 'loaded', current: { revision: server.revision, document: asRead(server.document) }, previous: null }))
  api.submitHouseholdBudget.mockImplementation(async (_: unknown, attempt: HouseholdBudgetAttempt) => {
    if (attempt.baseRevision !== server.revision) return { kind: 'conflict', revision: server.revision }
    server.document = decodeBudgetDocument(attempt.document)!
    return { kind: 'saved', revision: server.revision += 1 }
  })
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
    /** This tab is left, the other person saves, and it's opened again. */
    async comesBack(change: (document: BudgetDocument) => BudgetDocument) {
      const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
      document.dispatchEvent(new Event('visibilitychange'))
      server.revision += 1
      server.document = change(server.document)
      visibility.mockRestore()
      await act(async () => { document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('focus')) })
    },
  }
}
