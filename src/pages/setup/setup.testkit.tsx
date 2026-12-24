/** Guided setup against a stand-in for the server, with the real shared editor and the bank over it, as the app has them. */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { vi, type Mock } from 'vitest'
import type { Dispatch, ReactNode, SetStateAction } from 'react'
import { decodeBudgetDocument, type BudgetDocument } from '../../domain/budgetDocument'
import type { SetupAnswers } from '../../domain/setup/setupData'
import type { AccountConnection, AccountRows, SetupRows } from '../../state/accountsApi'
import { BankContext } from '../../state/bank'
import { withoutLinks } from '../../state/bankRows'
import type { HouseholdBudgetAttempt } from '../../state/householdBudgetApi'
import { SharedEditingContext, sharedEditing } from '../../state/sharedEditing'
import { SharedRecoveryContext } from '../../state/sharedRecovery'
import { useBankView } from '../../state/useBankView'
import { useSharedHouseholdBudget } from '../../state/useSharedHouseholdBudget'
import { BEGAN, finishOnServer } from '../../test/guidedSetup'

export const scopeOf = (adultId: string) => ({ userId: `user-${adultId}`, householdId: 'household-1', membershipId: `membership-${adultId}`, adultId })
export const CONNECTED: AccountConnection = { id: 'c', membershipId: 'membership-ada', adultId: 'ada', provider: 'made-up', state: 'active', signedIn: true, connectedAt: '2026-12-16T20:50:00Z', approvalEndsOn: '2027-03-17', lastGoodUpdateAt: BEGAN }

type Mocks = Record<string, Mock>

/** What the server keeps, and what each request does to it. `budget` is the shared budget it saves. */
export function setupServer(api: Mocks, budgetApi: Mocks, { document, found, connection = CONNECTED }: { document: BudgetDocument; found: SetupRows; connection?: AccountConnection | null }) {
  const nothing: AccountRows = { connections: [], accounts: [], pots: [], readings: [], moves: [] }
  const server = {
    revision: 1, budget: document, found, connection, linked: nothing, run: 1, draft: {} as unknown, finished: [] as SetupAnswers[],
    /** What the bank has changed by the next refresh. */
    onRefresh: undefined as (() => void) | undefined, outcome: 'good', stopped: undefined as AccountRows['stopped'],
  }
  const setupId = () => `setup-${server.run}`, isOver = () => server.connection?.finishedSetup?.id === setupId() || !!server.connection?.setupUndone
  const seen = (): AccountRows => {
    const accounts = server.found.accounts.map(row => ({ ...row, connectionId: 'c', ...server.linked.accounts.find(other => other.id === row.id && other.northAccountId) }))
    const pots = server.found.pots.map(row => ({ ...row, provider: 'made-up', ownerAdultId: 'ada', ...server.linked.pots.find(other => other.id === row.id && other.northPotId) }))
    const linkedPots = new Set(server.linked.pots.filter(row => row.northPotId).map(row => row.id))
    return {
      connections: server.connection ? [server.connection] : [], ...server.connection && server.connection.lastGoodUpdateAt ? { accounts, pots, readings: server.found.readings, moves: server.found.moves.filter(move => linkedPots.has(move.potId) && Date.parse(move.at) >= Date.parse(server.linked.pots.find(row => row.id === move.potId)!.countsFrom!)) } : { accounts: [], pots: [], readings: [], moves: [] },
      ...server.stopped ? { stopped: server.stopped } : {},
    }
  }
  api.readAccountRows!.mockImplementation(async () => ({ kind: 'loaded', ...seen() }))
  api.readSetup!.mockImplementation(async () => {
    if (isOver()) { server.run += 1; server.draft = {}; server.connection = { ...server.connection!, setupUndone: undefined } }
    const { accounts, pots } = seen()
    return { kind: 'loaded', ...server.found, setup: { id: setupId(), run: server.run, draft: JSON.parse(JSON.stringify(server.draft)), lookedBackAt: server.found.setup.lookedBackAt }, accounts, pots }
  })
  api.saveSetupDraft!.mockImplementation(async (_: unknown, id: string, draft: unknown) => { if (id !== setupId() || isOver()) return { kind: 'refused' }; server.draft = draft; return { kind: 'done' } })
  api.refresh!.mockImplementation(async () => { server.onRefresh?.(); server.onRefresh = undefined; return { kind: 'done', outcomes: [{ connectionId: 'c', outcome: server.outcome }] } })
  api.finishSetup!.mockImplementation(async (_: unknown, id: string, answers: SetupAnswers) => {
    if (id !== setupId()) return { kind: 'refused' }
    if (server.connection?.finishedSetup?.id === id) return { kind: 'done' }
    if (answers.lookedBackAt !== server.found.setup.lookedBackAt) return { kind: 'refused' }
    server.linked = finishOnServer(server.found, answers, server.budget, server.linked)
    server.finished.push(answers)
    server.connection = { ...server.connection!, finishedSetup: { id, finishedAt: new Date().toISOString(), canUndo: true } }
    return { kind: 'done' }
  })
  api.undoSetup!.mockImplementation(async (_: unknown, id: string) => {
    if (server.connection?.finishedSetup?.id !== id || !server.connection.finishedSetup.canUndo) return { kind: 'refused' }
    server.linked = withoutLinks(server.linked, server.finished.at(-1)!.links)
    server.connection = { ...server.connection, finishedSetup: undefined, setupUndone: true }
    return { kind: 'done' }
  })
  api.checkConnection!.mockResolvedValue({ kind: 'loaded', state: 'awaiting-approval' })
  budgetApi.getHouseholdBudgetRoute!.mockImplementation(async (userId: string) => ({ kind: 'shared', scope: scopeOf(userId.replace('user-', '')), activeAdultIds: ['ada', 'ben'], protectedAdultIds: ['ada', 'ben'] }))
  budgetApi.readHouseholdBudget!.mockImplementation(async () => ({ kind: 'loaded', current: { revision: server.revision, document: decodeBudgetDocument(JSON.parse(JSON.stringify(server.budget))) }, previous: null }))
  budgetApi.submitHouseholdBudget!.mockImplementation(async (_: unknown, attempt: HouseholdBudgetAttempt) => {
    if (attempt.baseRevision !== server.revision) return { kind: 'conflict', revision: server.revision }
    server.budget = decodeBudgetDocument(attempt.document)!
    return { kind: 'saved', revision: server.revision += 1 }
  })
  return server
}
export type SetupServer = ReturnType<typeof setupServer>

/** One adult's North around a screen. */
export function renderNorth(server: SetupServer, page: (document: BudgetDocument, setDocument: Dispatch<SetStateAction<BudgetDocument>>) => ReactNode, as = 'ada') {
  const scope = scopeOf(as), editor = {} as { refresh: () => Promise<unknown>; document: BudgetDocument | null }
  function North() {
    const shared = useSharedHouseholdBudget(scope), { state, bank } = useBankView(shared, scope)
    editor.refresh = shared.refresh; editor.document = state.document
    if (!state.document) return null
    return <SharedRecoveryContext.Provider value={state}><SharedEditingContext.Provider value={sharedEditing(state, { adultId: as, scope, activeAdultIds: ['ada', 'ben'], protectedAdultIds: ['ada', 'ben'] })}>
      <BankContext.Provider value={bank}><main id="content" tabIndex={-1}>{page(state.document, state.setDocument)}</main></BankContext.Provider></SharedEditingContext.Provider></SharedRecoveryContext.Provider>
  }
  const view = render(<North/>)
  return { ...view, editor, /** The other adult saves, and this tab refreshes. */ async otherSaves(change: (document: BudgetDocument) => BudgetDocument) {
    server.revision += 1; server.budget = change(server.budget)
    await act(async () => { await editor.refresh() })
  } }
}

export const heading = (name: string | RegExp) => screen.findByRole('heading', { level: 1, name })
/** Past the half second in which a press could be the tail of a double tap. */
export const press = async (name: string | RegExp, inside: Pick<ReturnType<typeof within>, 'getByRole'> = screen) => {
  await act(async () => { await new Promise(resolve => { setTimeout(resolve, 0) }) })
  const spy = vi.spyOn(performance, 'now').mockReturnValue(performance.now() + 10_000 * (pressed += 1))
  await act(async () => { fireEvent.click(inside.getByRole('button', { name })) })
  spy.mockRestore()
}
let pressed = 0
/** Answers one question by its label, or by its place. */
export const answer = async (pot: string | RegExp, choice: number | RegExp) => {
  const spy = vi.spyOn(performance, 'now').mockReturnValue(performance.now() + 10_000 * (pressed += 1))
  await act(async () => { const ask = within(screen.getByRole('group', { name: pot })); fireEvent.click(typeof choice === 'number' ? ask.getAllByRole('radio')[choice]! : ask.getByRole('radio', { name: choice })) })
  spy.mockRestore()
}
export { waitFor }
