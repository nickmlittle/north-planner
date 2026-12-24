// @vitest-environment jsdom
// What the screens are handed once a pot follows the bank, and what is saved when someone edits.
import type { SetStateAction } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook } from '@testing-library/react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { SURPRISE_LABEL } from '../domain/surprises'
import { transfer, transfers } from '../test/northMoves'
import { baselineDocument } from '../test/baseline'
import type { AccountRows, MoveRow, RefreshOutcome } from './accountsApi'
import type { HouseholdBudgetScope } from './householdBudgetApi'
import type { HouseholdBudgetDraft } from './householdBudgetDraft'
import { keepRows, readKeptRows } from './keptAccountRows'
import { useBankView } from './useBankView'
import type { ApplyResult, EditBase, SharedBudgetAccess, SharedBudgetSave, useSharedHouseholdBudget } from './useSharedHouseholdBudget'
import { useSurpriseView } from './useSurpriseView'

const api = vi.hoisted(() => ({ readAccountRows: vi.fn(), refresh: vi.fn() }))
vi.mock('./accountsApi', () => api)
/** The line the server tells this screen on. `ring` is a message, or the line coming back. */
const line = vi.hoisted(() => ({ watchBank: vi.fn(), ring: (): void => undefined, stopped: 0 }))
vi.mock('./bankSignal', () => ({ watchBank: line.watchBank }))
const surprisesApi = vi.hoisted(() => ({ readSurprises: vi.fn() }))
vi.mock('./surprisesApi', () => surprisesApi)

type Update = SetStateAction<BudgetDocument>
const NOW = new Date('2026-11-10T12:00:00.000Z')
const ben: HouseholdBudgetScope = { userId: 'user-ben', householdId: 'household-1', membershipId: 'membership-ben', adultId: 'ben' }
const ADA_PURCHASE = 'AT268000000000000000027'

/** The joint account at a made-up bank, with Bills and Groceries linked. */
const bank = (pence: number, confirmedAt = '2026-11-10T11:30:00+00:00', more: Partial<AccountRows> = {}): AccountRows => ({
  connections: [{ id: 'connection-1', membershipId: 'membership-ben', adultId: 'ben', provider: 'made-up', state: 'active', signedIn: true, lastGoodUpdateAt: confirmedAt }],
  accounts: [{ id: 'source-joint', provider: 'made-up', connectionId: 'connection-1', kind: 'current', currency: 'GBP', joint: true, closed: false }],
  pots: ['bills', 'groceries'].map(id => ({ id: `source-${id}`, accountId: 'source-joint', provider: 'made-up', name: id, closed: false, spentFromDirectly: false, unexplainedPence: 0, northPotId: id, countsFrom: '2026-11-01T09:00:00+00:00', movedBeforePence: 0, heldAtStartPence: 0 })),
  readings: [{ kind: 'pot', sourceId: 'source-bills', pence, currency: 'GBP', trueAt: confirmedAt, confirmedAt }, { kind: 'pot', sourceId: 'source-groceries', pence: 20000, currency: 'GBP', trueAt: confirmedAt, confirmedAt }],
  moves: [], ...more,
})
const between: MoveRow[] = [['out', 'bills', -1500], ['in', 'groceries', 1500]].map(([id, pot, pence]) => ({ accountId: 'source-joint', providerId: `move-${id}`, potId: `source-${pot}`, pence: pence as number, at: '2026-11-08T10:00:00+00:00', label: 'person', pairId: 'pair-1', fromOtherAccount: false, afterPaymentIn: false }))
const nothing: AccountRows = { connections: [], accounts: [], pots: [], readings: [], moves: [] }
const loaded = (rows: AccountRows) => ({ kind: 'loaded' as const, ...rows })
const outcome = (value: RefreshOutcome) => ({ kind: 'done' as const, outcomes: [{ connectionId: 'connection-1', outcome: value }] })
const later = <T,>() => { let answer!: (value: T) => void; const promise = new Promise<T>(resolve => { answer = resolve }); return { promise, answer } }
const renamed = (document: BudgetDocument, name: string): BudgetDocument => ({ ...document, household: { ...document.household, name } })
const check = (document: BudgetDocument | null, potId = 'bills') => document?.card?.pots[potId]?.checkedBalance

/** A stand-in for the shared editor: it holds the saved budget and notes what it is given. */
function editorWith(initial: BudgetDocument) {
  const editor = {
    access: 'ready' as SharedBudgetAccess, save: 'saved' as SharedBudgetSave, document: initial as BudgetDocument | null, drafts: [] as HouseholdBudgetDraft[], revision: 1, editVersion: 1,
    setDocument: vi.fn((update: Update) => { editor.document = typeof update === 'function' ? update(editor.document!) : update; editor.editVersion++ }),
    captureEditBase: vi.fn((): EditBase | null => editor.document && { document: editor.document, revision: editor.revision, editVersion: editor.editVersion }),
    applyFromBase: vi.fn<(base: EditBase, update: Update) => ApplyResult>(() => ({ kind: 'applied' })),
    reviewDraft: vi.fn((id: string) => editor.drafts.find(draft => draft.id === id) ?? null),
    refresh: vi.fn(async () => {}), retry: vi.fn(async () => {}), openLatest: vi.fn(async () => 'opened' as const), discardDraft: vi.fn(async () => true),
    state(): ReturnType<typeof useSharedHouseholdBudget> {
      const { access, save, document, drafts, setDocument, captureEditBase, applyFromBase, reviewDraft, refresh, retry, openLatest, discardDraft } = editor
      return { access, document, revision: 1, save, localOnly: false, problem: null, drafts, heldDraftId: null, draftsUnreadable: false, setDocument, captureEditBase, applyFromBase, reviewDraft, refresh, retry, openLatest, discardDraft }
    },
  }
  return editor
}

let clock = NOW
const now = () => clock
const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(0) })
async function open(real = baselineDocument()) {
  const editor = editorWith(real)
  const view = renderHook(({ state }) => useBankView(state, ben, now), { initialProps: { state: editor.state() } })
  await settle()
  const redraw = async () => { view.rerender({ state: editor.state() }); await settle() }
  return { real, editor, view, current: () => view.result.current, redraw }
}
const comeBack = async () => { act(() => { window.document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('focus')) }); await settle() }
const pass = (ms: number) => act(async () => { clock = new Date(clock.getTime() + ms); await vi.advanceTimersByTimeAsync(ms) })

beforeEach(() => {
  clock = NOW
  vi.useFakeTimers({ now: NOW })
  vi.stubEnv('VITE_ACCOUNT_PROVIDERS', 'made-up')
  api.readAccountRows.mockReset().mockResolvedValue(loaded(bank(41000)))
  api.refresh.mockReset().mockResolvedValue(outcome('good'))
  surprisesApi.readSurprises.mockReset().mockResolvedValue({ kind: 'loaded', marks: [] })
  line.stopped = 0
  line.watchBank.mockReset().mockImplementation((_: HouseholdBudgetScope, changed: () => void) => { line.ring = changed; return () => { line.stopped += 1 } })
})
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllEnvs(); localStorage.clear() })

it('gives the screens the bank’s balance and records, and the editor never has them', async () => {
  api.readAccountRows.mockResolvedValue(loaded(bank(41000, undefined, { moves: between })))
  const { real, editor, current } = await open()
  expect(check(current().state.document)).toMatchObject({ pence: 41000, by: 'bank:made-up', confirmedAt: '2026-11-10T11:30:00.000Z' })
  expect(current().state.document!.card!.potMoves).toEqual([expect.objectContaining({ id: 'bank:made-up:pair-1', pence: 1500 })])
  expect(editor.document).toBe(real)
  expect(editor.setDocument).not.toHaveBeenCalled()
  expect(api.readAccountRows).toHaveBeenCalledWith(ben)
})

it.each([
  ['a change to the budget as it is', (shown: BudgetDocument): Update => { void shown; return current => renamed(current, 'Edited') }],
  ['a whole budget built from the one on screen', (shown: BudgetDocument): Update => renamed(shown, 'Edited')],
])('saves %s as it would be with no bank', async (_, edit) => {
  api.readAccountRows.mockResolvedValue(loaded(bank(41000, undefined, { moves: between })))
  const { real, editor, current } = await open()
  act(() => current().state.setDocument(edit(current().state.document!)))
  expect(editor.setDocument).toHaveBeenCalledTimes(1)
  expect(JSON.stringify(editor.document)).toBe(JSON.stringify(renamed(real, 'Edited')))
})

it('keeps a payday open for the screens while a move of North’s isn’t over with, and never saves that', async () => {
  const unsure = { ...transfer('t', 'bills', 100, 'unsure', '2026-11-09T10:00:00.000Z'), process: 'payday' as const }
  api.readAccountRows.mockResolvedValue(loaded(bank(41000, undefined, { transfers: transfers([unsure]) })))
  const { real, editor, current } = await open()
  expect(current().state.document!.openPayday).toBe('2026-11')
  act(() => current().state.setDocument(renamed(current().state.document!, 'Ours')))
  expect(editor.document).toEqual(renamed(real, 'Ours'))
})

it('saves nothing for a change that changes nothing', async () => {
  const { real, editor, current } = await open()
  act(() => current().state.setDocument(document => document))
  expect(editor.document).toBe(real)
})

it('lets rows arrive under an open form: its base stays good, and nothing is saved', async () => {
  const { real, editor, current } = await open()
  const base = current().state.captureEditBase()!
  expect(base).toBe(editor.captureEditBase.mock.results.at(-1)!.value)
  expect(check(current().bank!.appliedBase(base))).toMatchObject({ pence: 41000 })

  api.readAccountRows.mockResolvedValue(loaded(bank(39000)))
  await act(async () => { await current().bank!.reload() })
  expect(check(current().state.document)).toMatchObject({ pence: 39000 })
  expect(editor.setDocument).not.toHaveBeenCalled()
  // The form opened on £410.00, and can tell that it has moved.
  expect(check(current().bank!.appliedBase(base))).toMatchObject({ pence: 41000 })

  current().state.applyFromBase(base, document => renamed(document, `Now ${check(document)!.pence}`))
  const [given, update] = editor.applyFromBase.mock.calls[0]!
  expect(given).toBe(base)
  expect(JSON.stringify((update as (document: BudgetDocument) => BudgetDocument)(real))).toBe(JSON.stringify(renamed(real, 'Now 39000')))
})

it('saves the same from two tabs that last read the bank at different times', async () => {
  const older = await open()
  api.readAccountRows.mockResolvedValue(loaded(bank(4200, '2026-11-10T11:50:00+00:00', { moves: between })))
  const newer = await open()
  expect([older, newer].map(tab => check(tab.current().state.document)?.pence)).toEqual([41000, 4200])
  const saves = [older, newer].map(({ editor, current }) => {
    act(() => current().state.setDocument(document => renamed(document, 'Edited')))
    return editor.document
  })
  expect(saves[0]).toEqual(renamed(older.real, 'Edited'))
  expect(saves[1]).toEqual(saves[0])
  // Each sees the other's save with its own rows, until it reads again.
  older.editor.document = renamed(saves[1]!, 'By the other tab')
  older.editor.revision = 2
  await older.redraw()
  expect(older.current().state.document).toMatchObject({ household: { name: 'By the other tab' } })
  expect(check(older.current().state.document)?.pence).toBe(4200)
  // One kept copy, the newest.
  expect(readKeptRows(ben)!.readings[0]!.pence).toBe(4200)
})

it('keeps nothing on the device from an answer that comes after access has ended', async () => {
  const { editor, redraw, current } = await open()
  const late = later<unknown>()
  api.readAccountRows.mockReturnValue(late.promise)
  act(() => { void current().bank!.reload() })
  editor.access = 'unavailable'
  editor.document = null
  await redraw()
  await act(async () => late.answer(loaded(bank(4200))))
  expect(readKeptRows(ben)).toBeNull()
  expect(Object.keys(localStorage).filter(key => key.includes('account-rows'))).toEqual([])
})

it('applies the bank to drafts and to the one being reviewed, and leaves an unresolved save as it was sent', async () => {
  const real = baselineDocument(), edited = renamed(real, 'Draft')
  const sent = { baseRevision: 1, requestId: 'request-1', document: JSON.parse(JSON.stringify(edited)) }
  const { editor, current, redraw } = await open(real)
  editor.drafts = [{ id: 'draft-1', versionId: 'version-1', scope: ben, base: { revision: 1, document: real }, document: edited, attempt: sent }]
  await redraw()
  for (const draft of [current().state.drafts[0]!, current().state.reviewDraft('draft-1')!]) {
    expect(check(draft.document)).toMatchObject({ pence: 41000 })
    expect(check(draft.base.document)).toMatchObject({ pence: 41000 })
    expect(draft.attempt).toBe(sent)
  }
  expect(current().state.reviewDraft('draft-2')).toBeNull()
})

it('turns to the new day at midnight, with nothing read', async () => {
  // Confirmed just after midnight, by a clock a little ahead of this one.
  clock = new Date(2026, 10, 10, 23, 59, 0)
  vi.setSystemTime(clock)
  api.readAccountRows.mockResolvedValue(loaded(bank(41000, new Date(2026, 10, 11, 0, 0, 5).toISOString())))
  const { real, current } = await open()
  expect(check(current().state.document)).toEqual(check(real))
  const reads = api.readAccountRows.mock.calls.length
  await pass(61_000)
  expect(check(current().state.document)).toMatchObject({ pence: 41000 })
  expect(api.readAccountRows).toHaveBeenCalledTimes(reads)
})

it('holds the budget back on a device that has never had the rows, and shows no figures if they can’t be read', async () => {
  const first = later<unknown>()
  api.readAccountRows.mockReturnValue(first.promise)
  const { editor, current } = await open()
  expect(current().state.document).toBeNull()
  expect(current().bank!.first).toBe('waiting')
  await act(async () => first.answer({ kind: 'failed' }))
  await settle()
  expect(current().state.document).toBeNull()
  expect(current().bank!).toMatchObject({ first: 'failed', refresh: 'failed', rows: null })
  expect(editor.setDocument).not.toHaveBeenCalled()

  const again = later<unknown>()
  api.readAccountRows.mockReturnValue(again.promise)
  act(() => { void current().bank!.update() })
  expect(current().bank!.first).toBe('waiting')
  api.readAccountRows.mockResolvedValue(loaded(bank(41000)))
  await act(async () => again.answer(loaded(bank(41000))))
  await settle()
  expect(current().bank!.first).toBeUndefined()
  expect(check(current().state.document)).toMatchObject({ pence: 41000 })
})

it('opens on the rows this device had before, and keeps them and their age while nothing can be read', async () => {
  keepRows(ben, bank(41000))
  api.readAccountRows.mockResolvedValue({ kind: 'failed' })
  api.refresh.mockResolvedValue({ kind: 'failed' })
  const { current } = await open()
  expect(check(current().state.document)).toMatchObject({ pence: 41000 })
  expect(current().bank!.refresh).toBe('failed')
  expect(current().bank!.first).toBeUndefined()
  expect(current().bank!.lastGoodAt()).toBe('2026-11-10T11:30:00.000Z')
  expect(current().bank!.lastGoodAt('bills')).toBe('2026-11-10T11:30:00.000Z')
  expect(current().bank!.data.links.map(link => link.potId)).toEqual(['bills', 'groceries'])
})

it('keeps the rows it reads for next time, and forgets them when access ends', async () => {
  const { editor, current, redraw } = await open()
  expect(readKeptRows(ben)!.readings[0]!.pence).toBe(41000)
  const late = later<unknown>()
  api.readAccountRows.mockReturnValue(late.promise)
  act(() => { void current().bank!.reload() })
  editor.access = 'unavailable'
  editor.document = null
  await redraw()
  expect(readKeptRows(ben)).toBeNull()
  expect(current().bank!.rows).toBeNull()
  // An answer already on its way isn't kept either.
  await act(async () => late.answer(loaded(bank(39000))))
  expect(readKeptRows(ben)).toBeNull()
  expect(current().bank!.rows).toBeNull()

  api.readAccountRows.mockResolvedValue(loaded(bank(38000)))
  editor.access = 'ready'
  editor.document = baselineDocument()
  await redraw()
  expect(check(current().state.document)).toMatchObject({ pence: 38000 })
})

it('reads the rows again and asks the bank once each time North comes back', async () => {
  const { current } = await open()
  expect(api.refresh).toHaveBeenCalledTimes(1)
  await pass(5000)
  api.readAccountRows.mockResolvedValue(loaded(bank(39000)))
  const reads = api.readAccountRows.mock.calls.length
  await comeBack()
  expect(api.refresh).toHaveBeenCalledTimes(2)
  expect(api.readAccountRows.mock.calls.length).toBeGreaterThan(reads)
  expect(check(current().state.document)).toMatchObject({ pence: 39000 })
})

it('reads the rows again after a save, this adult’s or the other’s, without asking the bank', async () => {
  const { editor, redraw } = await open()
  const reads = api.readAccountRows.mock.calls.length
  editor.document = renamed(editor.document!, 'Edited')
  editor.save = 'unsaved'
  await redraw()
  expect(api.readAccountRows).toHaveBeenCalledTimes(reads)
  editor.save = 'saved'
  editor.revision = 2
  await redraw()
  expect(api.readAccountRows).toHaveBeenCalledTimes(reads + 1)
  editor.document = renamed(editor.document!, 'By Ada')
  editor.revision = 3
  await redraw()
  expect(api.readAccountRows).toHaveBeenCalledTimes(reads + 2)
  expect(api.refresh).toHaveBeenCalledTimes(1)
})

it('saves what the bank shows as the person’s own when asked to, once, whatever is on screen', async () => {
  api.readAccountRows.mockResolvedValue(loaded(bank(4200, undefined, { moves: between })))
  const { editor, current, redraw } = await open()
  const shown = current().state.document!
  const links = bank(4200).pots.map(row => ({ kind: 'pot' as const, sourceId: row.id }))
  let done = false
  const keep = (from = links) => act(() => { done = current().bank!.keep('ben', from) })
  // One that isn't ending leaves everything to the bank.
  keep([])
  expect(done).toBe(true)
  expect(JSON.stringify(editor.document)).not.toContain('kept:')
  expect(check(editor.document)?.by).not.toBe('ben')
  keep()
  expect(done).toBe(true)
  const kept = editor.document!
  expect(JSON.stringify(kept)).not.toContain('bank:')
  expect(check(kept)).toMatchObject({ pence: 4200, by: 'ben' })
  expect(kept.card!.potMoves!.filter(move => move.id.startsWith('kept:'))).toHaveLength(1)
  // Asked again, as after a save that didn't land, it adds nothing.
  keep()
  expect(editor.document!.card!.potMoves).toEqual(kept.card!.potMoves)
  // With the link gone, each pot has what it had.
  api.readAccountRows.mockResolvedValue(loaded(nothing))
  await act(async () => { await current().bank!.reload() })
  await redraw()
  expect(check(current().state.document)!.pence).toBe(check(shown)!.pence)
})

it('says a refresh is running, gives everyone who asks the same one, and answers once the rows are in', async () => {
  const { current } = await open()
  const asked = later<unknown>()
  api.refresh.mockReturnValue(asked.promise)
  let first!: Promise<unknown>, second!: Promise<unknown>
  act(() => { first = current().bank!.update(); second = current().bank!.update() })
  expect(second).toBe(first)
  expect(current().bank!.refresh).toBe('running')
  await settle()
  api.readAccountRows.mockResolvedValue(loaded(bank(39000, '2026-11-10T12:00:00+00:00')))
  await act(async () => asked.answer(outcome('good')))
  await expect(first).resolves.toBe('good')
  expect(current().bank!.refresh).toBe('idle')
  expect(check(current().state.document)).toMatchObject({ pence: 39000 })
  expect(api.refresh).toHaveBeenCalledTimes(2)
})

it('looks again a few seconds later when another refresh was already running', async () => {
  const { current } = await open()
  await pass(5000)
  api.refresh.mockResolvedValue(outcome('busy'))
  let answer: unknown
  act(() => { void current().bank!.update().then(value => { answer = value }) })
  await settle()
  expect(current().bank!.refresh).toBe('running')
  api.readAccountRows.mockResolvedValue(loaded(bank(39000, '2026-11-10T12:00:03+00:00')))
  await pass(5000)
  expect(answer).toBe('good')
  expect(current().bank!.refresh).toBe('idle')
  expect(check(current().state.document)).toMatchObject({ pence: 39000 })
})

it('gives up on a refresh that stays busy', async () => {
  const { current } = await open()
  api.refresh.mockResolvedValue(outcome('busy'))
  let answer: unknown
  act(() => { void current().bank!.update().then(value => { answer = value }) })
  await pass(30_000)
  expect(answer).toBe('failed')
  expect(check(current().state.document)).toMatchObject({ pence: 41000 })
})

it.each(['limited', 'failed', 'approve-again', 'stopped', 'waiting'] as const)('counts a refresh that ends %s as failed, and says which', async value => {
  api.refresh.mockResolvedValue(outcome(value))
  const { current } = await open()
  expect(current().bank!).toMatchObject({ refresh: 'failed', outcomes: { 'connection-1': value } })
  expect(check(current().state.document)).toMatchObject({ pence: 41000 })
})

it('doesn’t call it a failure when a connection that feeds nothing linked can’t be refreshed', async () => {
  const rows = bank(41000)
  api.readAccountRows.mockResolvedValue(loaded({ ...rows, connections: [...rows.connections, { id: 'connection-2', membershipId: 'membership-ben', adultId: 'ben', provider: 'monzo', state: 'awaiting-approval', signedIn: true }] }))
  api.refresh.mockResolvedValue({ kind: 'done', outcomes: [{ connectionId: 'connection-1', outcome: 'good' }, { connectionId: 'connection-2', outcome: 'waiting' }] })
  const { current } = await open()
  expect(current().bank!.refresh).toBe('idle')
})

const ring = async () => { act(() => line.ring()); await settle() }

it('shows what the bank has when it’s told of a change, with no return to North, and never asks the bank', async () => {
  const { editor, current } = await open()
  expect(line.watchBank).toHaveBeenCalledExactlyOnceWith(ben, expect.any(Function))
  api.readAccountRows.mockResolvedValue(loaded(bank(39000)))
  await ring()
  expect(check(current().state.document)).toMatchObject({ pence: 39000 })
  expect(current().bank!.refresh).toBe('idle')
  expect(api.refresh).toHaveBeenCalledTimes(1)
  expect(editor.setDocument).not.toHaveBeenCalled()
})

it('leaves an open form as it was when it’s told of a change, and the form still saves', async () => {
  const { real, editor, current } = await open()
  const base = current().state.captureEditBase()!
  api.readAccountRows.mockResolvedValue(loaded(bank(39000)))
  await ring()
  expect(check(current().bank!.appliedBase(base))).toMatchObject({ pence: 41000 })
  expect(current().state.applyFromBase(base, document => renamed(document, 'Edited'))).toEqual({ kind: 'applied' })
  const [given, update] = editor.applyFromBase.mock.calls[0]!
  expect(given).toBe(base)
  expect(JSON.stringify((update as (document: BudgetDocument) => BudgetDocument)(real))).toBe(JSON.stringify(renamed(real, 'Edited')))
})

it('reads once for the first of a burst and once for the rest, and the same news again changes nothing', async () => {
  const { current } = await open()
  const reads = api.readAccountRows.mock.calls.length, before = current().state.document
  const slow = later<unknown>()
  api.readAccountRows.mockReturnValue(slow.promise)
  act(() => { for (let times = 0; times < 10; times += 1) line.ring() })
  expect(api.readAccountRows).toHaveBeenCalledTimes(reads + 1)
  api.readAccountRows.mockResolvedValue(loaded(bank(41000)))
  await act(async () => slow.answer(loaded(bank(41000))))
  act(() => { for (let times = 0; times < 10; times += 1) line.ring() })
  await pass(10_000)
  expect(api.readAccountRows).toHaveBeenCalledTimes(reads + 2)
  expect(current().state.document).toEqual(before)
  await ring()
  expect(api.readAccountRows).toHaveBeenCalledTimes(reads + 3)
})

const minutes = (count: number) => count * 60_000
/** Read in full at the clock's own time, as a refresh now would leave it. */
const readNow = () => loaded(bank(41000, clock.toISOString()))
const seen = (state: 'visible' | 'hidden') => vi.spyOn(window.document, 'visibilityState', 'get').mockReturnValue(state)
/** Opened with everything read just now. */
const openFresh = async () => {
  api.readAccountRows.mockImplementation(async () => readNow())
  const opened = await open()
  const last = clock.toISOString()
  api.readAccountRows.mockImplementation(async () => loaded(bank(41000, last)))
  return { ...opened, reads: api.readAccountRows.mock.calls.length, last }
}

it('reads again shortly before what it has is an hour old, and doesn’t ask the bank when it was read meanwhile', async () => {
  const { current, reads } = await openFresh()
  await pass(minutes(57))
  expect(api.readAccountRows).toHaveBeenCalledTimes(reads)
  // A refresh 20 minutes ago found nothing new, so no message came.
  const quiet = new Date(clock.getTime() - minutes(20)).toISOString()
  api.readAccountRows.mockResolvedValue(loaded(bank(41000, quiet)))
  await pass(minutes(1))
  expect(api.readAccountRows).toHaveBeenCalledTimes(reads + 1)
  expect(api.refresh).toHaveBeenCalledTimes(1)
  expect(current().bank!.lastGoodAt()).toBe(quiet)
  // And again as that nears an hour.
  await pass(minutes(36))
  expect(api.readAccountRows).toHaveBeenCalledTimes(reads + 1)
  await pass(minutes(2))
  expect(api.refresh).toHaveBeenCalledTimes(2)
})

it('asks the bank before the hour when nothing else has, so what it shows never gets there', async () => {
  const { current } = await openFresh()
  api.refresh.mockImplementation(async () => { api.readAccountRows.mockResolvedValue(readNow()); return outcome('good') })
  for (let hour = 0; hour < 5; hour += 1) {
    for (let minute = 0; minute < 58; minute += 1) {
      await pass(minutes(1))
      expect(clock.getTime() - Date.parse(current().bank!.lastGoodAt()!)).toBeLessThan(minutes(60))
    }
    expect(api.refresh).toHaveBeenCalledTimes(2 + hour)
  }
})

it('asks once when the bank doesn’t answer, and not over and over', async () => {
  const { current, last } = await openFresh()
  api.refresh.mockResolvedValue(outcome('failed'))
  await pass(minutes(58))
  expect(api.refresh).toHaveBeenCalledTimes(2)
  expect(current().bank!).toMatchObject({ refresh: 'failed' })
  expect(current().bank!.lastGoodAt()).toBe(last)
  for (let minute = 0; minute < 50; minute += 1) await pass(minutes(1))
  expect(api.refresh).toHaveBeenCalledTimes(2)
})

it('doesn’t go round and round when the server’s clock is an hour behind this one', async () => {
  let behind = 0
  api.readAccountRows.mockImplementation(async () => loaded(bank(41000, new Date(clock.getTime() - minutes(59) + (behind += 1)).toISOString())))
  await open()
  const asked = api.refresh.mock.calls.length
  for (let minute = 0; minute < 30; minute += 1) await pass(minutes(1))
  expect(api.refresh.mock.calls.length - asked).toBeLessThanOrEqual(1)
})

it('leaves a hidden page alone, and asks when it’s looked at again', async () => {
  const { reads } = await openFresh()
  seen('hidden')
  await pass(minutes(180))
  expect(api.readAccountRows).toHaveBeenCalledTimes(reads)
  expect(api.refresh).toHaveBeenCalledTimes(1)
  seen('visible')
  await comeBack()
  expect(api.refresh).toHaveBeenCalledTimes(2)
})

it('stops listening when access ends and when the screen goes, and reads nothing more', async () => {
  const { editor, redraw, view } = await open()
  editor.access = 'unavailable'
  editor.document = null
  await redraw()
  expect(line.stopped).toBe(1)
  editor.access = 'ready'
  editor.document = baselineDocument()
  await redraw()
  expect(line.watchBank).toHaveBeenCalledTimes(2)
  act(() => { line.ring(); line.ring() })
  const reads = api.readAccountRows.mock.calls.length
  view.unmount()
  expect(line.stopped).toBe(2)
  await pass(10_000)
  expect(api.readAccountRows).toHaveBeenCalledTimes(reads)
})

it('leaves the budget exactly as it is with nothing connected, and never asks a bank', async () => {
  api.readAccountRows.mockResolvedValue(loaded(nothing))
  const { real, editor, current } = await open()
  expect(current().state.document).toBe(real)
  act(() => current().state.setDocument(document => renamed(document, 'Edited')))
  expect(JSON.stringify(editor.document)).toBe(JSON.stringify(renamed(real, 'Edited')))
  expect(api.refresh).not.toHaveBeenCalled()
  // This device now knows, so a request that fails next time holds nothing back.
  cleanup()
  api.readAccountRows.mockResolvedValue({ kind: 'failed' })
  const next = await open()
  expect(next.current().state.document).toBe(next.real)
  expect(next.current().bank!.first).toBeUndefined()
})

it('reads nothing, keeps nothing and changes nothing in a build that offers no bank', async () => {
  vi.stubEnv('VITE_ACCOUNT_PROVIDERS', '')
  keepRows(ben, bank(41000))
  const { editor, view, current } = await open()
  const state = editor.state()
  view.rerender({ state })
  expect(current().state).toBe(state)
  expect(current().bank).toBeNull()
  await comeBack()
  expect(api.readAccountRows).not.toHaveBeenCalled()
  expect(api.refresh).not.toHaveBeenCalled()
  expect(line.watchBank).not.toHaveBeenCalled()
})

it('keeps a surprise hidden with the bank applied, and saves the real purchase and the saved check', async () => {
  const real = baselineDocument(), editor = editorWith(real)
  surprisesApi.readSurprises.mockResolvedValue({ kind: 'loaded', marks: [{ transactionId: ADA_PURCHASE, purchaserId: 'ada' }] })
  const view = renderHook(({ state }) => useBankView(useSurpriseView(state, ben, now).state, ben, now), { initialProps: { state: editor.state() } })
  await settle()
  const { state, bank: shown } = view.result.current
  const row = (document: BudgetDocument) => document.card!.transactions.find(({ id }) => id === ADA_PURCHASE)!
  expect(row(state.document!).description).toBe(SURPRISE_LABEL)
  expect(check(state.document)).toMatchObject({ pence: 41000 })

  const base = state.captureEditBase()!
  expect(row(shown!.appliedBase(base)).description).toBe(SURPRISE_LABEL)
  expect(check(shown!.appliedBase(base))).toMatchObject({ pence: 41000 })
  expect(state.applyFromBase(base, document => renamed(document, 'Edited'))).toEqual({ kind: 'applied' })
  const [given, update] = editor.applyFromBase.mock.calls[0]!
  expect(given).toBe(editor.captureEditBase.mock.results.at(-1)!.value)
  expect(JSON.stringify((update as (document: BudgetDocument) => BudgetDocument)(real))).toBe(JSON.stringify(renamed(real, 'Edited')))

  act(() => state.setDocument(renamed(state.document!, 'Edited')))
  expect(JSON.stringify(editor.document)).toBe(JSON.stringify(renamed(real, 'Edited')))
})

it('keeps the edit functions the same from one draw to the next, and stops when the screen goes', async () => {
  const { current, redraw, view } = await open()
  const before = current()
  await redraw()
  for (const name of ['setDocument', 'captureEditBase', 'applyFromBase', 'reviewDraft', 'document'] as const) expect(current().state[name]).toBe(before.state[name])
  expect(current().bank).toBe(before.bank)
  view.unmount()
  const reads = api.readAccountRows.mock.calls.length
  await comeBack()
  expect(api.readAccountRows).toHaveBeenCalledTimes(reads)
})

it('hands on the moves North was asked to make, and keeps on the device that it can, and which wasn’t settled', async () => {
  const moving = transfers([transfer('t-1', 'bills', 500, 'moving', NOW.toISOString())])
  api.readAccountRows.mockResolvedValue(loaded(bank(41000, undefined, { transfers: moving })))
  const { current } = await open()
  expect(current().bank!.rows!.transfers).toEqual(moving)
  expect(readKeptRows(ben)!.transfers).toMatchObject({ kept: true, list: [{ id: 't-1', state: 'unsure', canRetry: false }] })
  api.readAccountRows.mockResolvedValue(loaded(bank(41000, undefined, { transfers: { ...moving, list: [{ ...moving.list[0]!, state: 'done' }] } })))
  await act(async () => { await current().bank!.reload() })
  expect(readKeptRows(ben)!.transfers).toMatchObject({ kept: true, onAdultIds: ['ada', 'ben'], list: [] })
  expect(current().bank!.rows!.transfers!.kept).toBeUndefined()
})
