// @vitest-environment jsdom
import { Activity, StrictMode, useState, type ReactNode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook } from '@testing-library/react'
import { decodeBudgetDocument, exportV3Document, newBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import type { HouseholdBudgetAttempt, HouseholdBudgetScope, HouseholdBudgetSubmit } from './householdBudgetApi'
import { listHouseholdDrafts, storeHouseholdDraft } from './householdBudgetDraft'
import { updateBudgetAtMonth, type BudgetItem } from '../domain/monthlyBudget'
import { draftChanges } from '../components/draftChanges'
import { useSharedHouseholdBudget } from './useSharedHouseholdBudget'

const api = vi.hoisted(() => ({ getHouseholdBudgetRoute: vi.fn(), readHouseholdBudget: vi.fn(), submitHouseholdBudget: vi.fn() }))
vi.mock('./householdBudgetApi', async original => ({ ...await original<typeof import('./householdBudgetApi')>(), ...api }))

const scope: HouseholdBudgetScope = { userId: 'user-1', householdId: 'household-1', membershipId: 'membership-1', adultId: 'ada' }
const named = (name: string): BudgetDocument => ({
  ...newBudgetDocument(), household: { name, adults: [{ id: 'ada', name: 'Ada' }] },
})
const rename = (name: string) => (current: BudgetDocument) => ({ ...current, household: { ...current.household, name } })

/** A stand-in for the household RPCs: revision checks and exact-retry receipts. */
const server = { revision: 1, document: named('Start'), receipts: new Map<string, number>() }
function commit(attempt: HouseholdBudgetAttempt): HouseholdBudgetSubmit {
  const receipt = server.receipts.get(attempt.requestId)
  if (receipt !== undefined) return { kind: 'saved', revision: receipt }
  if (attempt.baseRevision !== server.revision) return { kind: 'conflict', revision: server.revision }
  server.revision += 1
  server.document = decodeBudgetDocument(attempt.document)!
  server.receipts.set(attempt.requestId, server.revision)
  return { kind: 'saved', revision: server.revision }
}
/** Someone else's save. */
function otherSave(name: string) {
  server.revision += 1
  server.document = named(name)
}
const snapshot = () => ({ kind: 'loaded' as const, current: { revision: server.revision, document: server.document }, previous: null })
const lost = { kind: 'uncertain', reason: 'transport-error' } as const
const offline = { kind: 'transport-error' } as const
/** The save lands but its response does not. */
const loseResponse = () => api.submitHouseholdBudget.mockImplementationOnce(async (_: unknown, attempt: HouseholdBudgetAttempt) => {
  commit(attempt)
  return lost
})
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}

const tick = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms))
async function open() {
  const hook = renderHook(() => useSharedHouseholdBudget(scope), { wrapper: StrictMode })
  await tick()
  return hook
}
type Editor = Awaited<ReturnType<typeof open>>
const edit = (hook: Editor, name: string) => act(() => hook.result.current.setDocument(rename(name)))
const call = (action: () => unknown) => act(async () => { await action() })
const nameOf = (hook: Editor) => hook.result.current.document?.household.name
const stored = () => listHouseholdDrafts(localStorage, scope) as Exclude<ReturnType<typeof listHouseholdDrafts>, { kind: 'storage-error' }>
const storedNames = () => stored().drafts.map(draft => draft.document.household.name).sort()
const sent = () => api.submitHouseholdBudget.mock.calls.map(([, attempt]) => attempt as HouseholdBudgetAttempt)
const blockStorage = () => vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Quota exceeded') })

/** jsdom has no Web Locks. Like a browser, this grants and releases asynchronously. */
function lockManager() {
  const held = new Set<string>()
  const waiting: (() => void)[] = []
  return {
    held,
    request: (name: string, options: { ifAvailable?: boolean }, callback: (lock: object | null) => unknown) =>
      Promise.resolve().then(async () => {
        while (held.has(name)) {
          if (options.ifAvailable) return callback(null)
          await new Promise<void>(free => waiting.push(free))
        }
        held.add(name)
        try { return await callback({ name }) } finally {
          held.delete(name)
          waiting.splice(0).forEach(free => free())
        }
      }),
  }
}
let locks: ReturnType<typeof lockManager>
const useLocks = (value: unknown) => Object.defineProperty(navigator, 'locks', { value, configurable: true })
const storageKeys = () => Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index)!)
const attemptDraft = (id: string, revision: number, name: string) => ({
  id, versionId: `${id}-version`, scope, base: { revision, document: named('Start') }, document: named(name),
  attempt: { baseRevision: revision, requestId: `${id}-request`, document: named(name) },
})

beforeEach(() => {
  locks = lockManager()
  useLocks(locks)
  vi.useFakeTimers()
  vi.resetAllMocks()
  Object.assign(server, { revision: 1, document: named('Start'), receipts: new Map() })
  api.getHouseholdBudgetRoute.mockImplementation(async () => ({ kind: 'shared', scope, activeAdultIds: ['ada'], protectedAdultIds: ['ada'] }))
  api.readHouseholdBudget.mockImplementation(async () => snapshot())
  api.submitHouseholdBudget.mockImplementation(async (_: unknown, attempt: HouseholdBudgetAttempt) => commit(attempt))
})
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); localStorage.clear() })

it('opens only an authorised snapshot, without writing anything', async () => {
  const pending = deferred<ReturnType<typeof snapshot>>()
  api.readHouseholdBudget.mockImplementation(() => pending.promise)
  const hook = await open()
  expect(hook.result.current).toMatchObject({ access: 'loading', document: null, drafts: [] })
  expect(hook.result.current.captureEditBase()).toBeNull()
  edit(hook, 'Too early')
  await act(async () => pending.resolve(snapshot()))
  expect(hook.result.current).toMatchObject({ access: 'ready', save: 'saved', localOnly: false })
  expect(nameOf(hook)).toBe('Start')
  await tick(1000)
  expect(api.submitHouseholdBudget).not.toHaveBeenCalled()
  expect(localStorage.length).toBe(0)
})

it('reports a failed open and loads on retry', async () => {
  api.readHouseholdBudget.mockResolvedValue(offline)
  const hook = await open()
  expect(hook.result.current).toMatchObject({ access: 'error', problem: 'transport-error', document: null })
  api.readHouseholdBudget.mockImplementation(async () => snapshot())
  await call(hook.result.current.retry)
  expect(hook.result.current).toMatchObject({ access: 'ready', problem: null })
})

it('debounces edits, stores the attempt before sending it and clears the draft once acknowledged', async () => {
  const hook = await open()
  let storedAtSend: unknown
  api.submitHouseholdBudget.mockImplementationOnce(async (_: unknown, attempt: HouseholdBudgetAttempt) => {
    storedAtSend = stored().drafts[0]?.attempt
    return commit(attempt)
  })
  edit(hook, 'One')
  edit(hook, 'Two')
  expect(hook.result.current.save).toBe('unsaved')
  await tick(499)
  expect(api.submitHouseholdBudget).not.toHaveBeenCalled()
  await tick(1)
  expect(sent()).toHaveLength(1)
  expect(storedAtSend).toEqual(sent()[0])
  expect(hook.result.current).toMatchObject({ save: 'saved', drafts: [] })
  expect(server.document.household.name).toBe('Two')
  expect(localStorage.length).toBe(0)
})

it('applies consecutive updater edits on top of each other', async () => {
  const hook = await open()
  act(() => {
    hook.result.current.setDocument(rename('A'))
    hook.result.current.setDocument(current => rename(current.household.name + 'B')(current))
  })
  expect(nameOf(hook)).toBe('AB')
})

it('keeps one save in flight and sends a later edit after it', async () => {
  const hook = await open()
  const first = deferred<HouseholdBudgetSubmit>()
  api.submitHouseholdBudget.mockImplementationOnce(() => first.promise)
  edit(hook, 'One')
  await tick(500)
  edit(hook, 'Two')
  await tick(2000)
  expect(sent()).toHaveLength(1)
  expect(hook.result.current.save).toBe('saving')
  await act(async () => first.resolve(commit(sent()[0]!)))
  expect(nameOf(hook)).toBe('Two')
  await tick(500)
  expect(sent()[1]).toMatchObject({ baseRevision: 2, document: { household: { name: 'Two' } } })
  expect(hook.result.current.save).toBe('saved')
  expect(localStorage.length).toBe(0)
})

it('keeps the last edit when the tab reloads inside the debounce window', async () => {
  const first = await open()
  edit(first, 'One')
  edit(first, 'Last keystroke')
  first.unmount()
  const second = await open()
  expect(nameOf(second)).toBe('Start')
  expect(second.result.current.drafts.map(draft => draft.document.household.name)).toEqual(['Last keystroke'])
  const id = second.result.current.drafts[0]!.id
  expect(second.result.current.reviewDraft(id)).toMatchObject({ base: { revision: 1 }, document: { household: { name: 'Last keystroke' } } })
  await tick(2000)
  expect(api.submitHouseholdBudget).not.toHaveBeenCalled()
})

it('holds later edits behind a lost response and resolves the same attempt on retry', async () => {
  const hook = await open()
  loseResponse()
  edit(hook, 'One')
  await tick(500)
  edit(hook, 'Two')
  await tick(2000)
  expect(hook.result.current.save).toBe('uncertain')
  expect(sent()).toHaveLength(1)
  expect(stored().drafts).toMatchObject([{ document: { household: { name: 'Two' } }, attempt: sent()[0] }])

  await call(hook.result.current.retry)
  expect(sent()[1]).toEqual(sent()[0])
  await tick(500)
  expect(sent()[2]).toMatchObject({ baseRevision: 2, document: { household: { name: 'Two' } } })
  expect(sent()[2]!.requestId).not.toBe(sent()[0]!.requestId)
  expect(hook.result.current).toMatchObject({ save: 'saved', drafts: [] })
  expect(localStorage.length).toBe(0)
})

it('requires an explicit retry after a reload, then saves the later edit', async () => {
  const first = await open()
  loseResponse()
  edit(first, 'One')
  await tick(500)
  edit(first, 'Two')
  first.unmount()

  const second = await open()
  expect(second.result.current).toMatchObject({ save: 'uncertain', drafts: [] })
  expect(nameOf(second)).toBe('Two')
  await call(() => window.dispatchEvent(new Event('online')))
  await tick(2000)
  expect(sent()).toHaveLength(1)

  await call(second.result.current.retry)
  expect(sent()[1]).toEqual(sent()[0])
  await tick(500)
  expect(server).toMatchObject({ revision: 3, document: { household: { name: 'Two' } } })
  expect(second.result.current).toMatchObject({ save: 'saved', drafts: [] })
  expect(storedNames()).toEqual([])
})

it('holds a later edit when another save overtook the replayed receipt', async () => {
  const first = await open()
  loseResponse()
  edit(first, 'One')
  await tick(500)
  edit(first, 'Two')
  first.unmount()
  otherSave('Theirs')

  const second = await open()
  await call(second.result.current.retry)
  await tick(2000)
  expect(sent()).toHaveLength(2)
  expect(second.result.current.save).toBe('conflict')
  expect(nameOf(second)).toBe('Two')
  expect(storedNames()).toEqual(['Two'])
  expect(stored().drafts[0]!.attempt).toBeNull()
  expect(server.document.household.name).toBe('Theirs')
})

it('adopts the newer budget when a replayed receipt has nothing left to save', async () => {
  const hook = await open()
  loseResponse()
  edit(hook, 'One')
  await tick(500)
  otherSave('Theirs')
  await call(hook.result.current.retry)
  expect(nameOf(hook)).toBe('Theirs')
  expect(hook.result.current).toMatchObject({ save: 'saved', drafts: [] })
  expect(localStorage.length).toBe(0)
})

it('waits for the latest budget before saving a later edit after a receipt', async () => {
  const hook = await open()
  loseResponse()
  edit(hook, 'One')
  await tick(500)
  edit(hook, 'Two')
  api.readHouseholdBudget.mockResolvedValueOnce(offline)
  await call(hook.result.current.retry)
  await tick(2000)
  expect(sent()).toHaveLength(2)
  expect(hook.result.current).toMatchObject({ save: 'unsaved', problem: 'transport-error' })
  await call(hook.result.current.retry)
  await tick(500)
  expect(server).toMatchObject({ revision: 3, document: { household: { name: 'Two' } } })
})

it('holds a conflict even when the snapshot read fails, and retrying only reads', async () => {
  const hook = await open()
  otherSave('Theirs')
  api.readHouseholdBudget.mockResolvedValueOnce(offline)
  edit(hook, 'Mine')
  await tick(500)
  expect(hook.result.current).toMatchObject({ save: 'conflict', problem: 'transport-error' })
  expect(nameOf(hook)).toBe('Mine')
  await call(hook.result.current.retry)
  await tick(2000)
  expect(hook.result.current).toMatchObject({ save: 'conflict', problem: null })
  expect(sent()).toHaveLength(1)
  expect(storedNames()).toEqual(['Mine'])
})

it('opens the latest budget without writing and keeps the held draft through a later save', async () => {
  const hook = await open()
  otherSave('Theirs')
  edit(hook, 'Mine')
  await tick(500)
  edit(hook, 'Mine, more')
  await tick(2000)
  expect(sent()).toHaveLength(1)

  await call(hook.result.current.openLatest)
  expect(nameOf(hook)).toBe('Theirs')
  expect(hook.result.current.save).toBe('saved')
  expect(sent()).toHaveLength(1)
  const held = hook.result.current.drafts[0]!
  expect(held).toMatchObject({ base: { revision: 1 }, document: { household: { name: 'Mine, more' } } })

  edit(hook, 'After')
  await tick(500)
  expect(server).toMatchObject({ revision: 3, document: { household: { name: 'After' } } })
  expect(hook.result.current.drafts).toEqual([held])
  expect(storedNames()).toEqual(['Mine, more'])
})

it('sends no writes when a held draft is reopened for review after reload', async () => {
  const first = await open()
  otherSave('Theirs')
  edit(first, 'Mine')
  await tick(500)
  first.unmount()
  api.submitHouseholdBudget.mockClear()
  const writes = vi.spyOn(Storage.prototype, 'setItem')

  const second = await open()
  const id = second.result.current.drafts[0]!.id
  expect(second.result.current.reviewDraft(id)!.document.household.name).toBe('Mine')
  await call(second.result.current.retry)
  await tick(2000)
  expect(api.submitHouseholdBudget).not.toHaveBeenCalled()
  expect(writes).not.toHaveBeenCalled()
  expect(nameOf(second)).toBe('Theirs')
})

it('keeps changes in the tab and sends nothing until they can be stored', async () => {
  const hook = await open()
  const blocked = blockStorage()
  edit(hook, 'Mine')
  await tick(2000)
  expect(hook.result.current).toMatchObject({ save: 'unsaved', localOnly: true })
  expect(nameOf(hook)).toBe('Mine')
  expect(api.submitHouseholdBudget).not.toHaveBeenCalled()
  await call(hook.result.current.retry)
  expect(api.submitHouseholdBudget).not.toHaveBeenCalled()

  blocked.mockRestore()
  await call(hook.result.current.retry)
  expect(sent()).toHaveLength(1)
  expect(hook.result.current).toMatchObject({ save: 'saved', localOnly: false })
})

it('keeps an unstorable held draft reviewable after opening the latest budget', async () => {
  const hook = await open()
  blockStorage()
  edit(hook, 'Mine')
  otherSave('Theirs')
  await call(hook.result.current.refresh)
  expect(hook.result.current).toMatchObject({ save: 'conflict', localOnly: true })
  await call(hook.result.current.openLatest)
  expect(nameOf(hook)).toBe('Theirs')
  expect(hook.result.current.localOnly).toBe(true)
  const id = hook.result.current.drafts[0]!.id
  expect(hook.result.current.reviewDraft(id)!.document.household.name).toBe('Mine')
})

it('keeps the draft after a definitive rejection and does not resend it until edited', async () => {
  const hook = await open()
  api.submitHouseholdBudget.mockResolvedValueOnce({ kind: 'invalid-data' })
  edit(hook, 'Rejected')
  await tick(500)
  await tick(2000)
  expect(hook.result.current.save).toBe('rejected')
  expect(storedNames()).toEqual(['Rejected'])
  expect(sent()).toHaveLength(1)
  edit(hook, 'Fixed')
  await tick(500)
  expect(hook.result.current.save).toBe('saved')
})

it('does not let a late refresh roll back a newer acknowledgement', async () => {
  const hook = await open()
  const stale = deferred<ReturnType<typeof snapshot>>()
  const old = snapshot()
  api.readHouseholdBudget.mockImplementationOnce(() => stale.promise)
  await call(() => { void hook.result.current.refresh() })
  edit(hook, 'Mine')
  await tick(500)
  await act(async () => stale.resolve(old))
  expect(nameOf(hook)).toBe('Mine')
  expect(hook.result.current.save).toBe('saved')
  expect(hook.result.current.captureEditBase()).toMatchObject({ revision: 2 })
})

it('adopts a refreshed budget only when there is nothing unsaved', async () => {
  const hook = await open()
  otherSave('Theirs')
  await call(hook.result.current.refresh)
  expect(nameOf(hook)).toBe('Theirs')
  otherSave('Theirs again')
  edit(hook, 'Mine')
  await call(hook.result.current.refresh)
  expect(nameOf(hook)).toBe('Mine')
  expect(hook.result.current.save).toBe('conflict')
  expect(api.submitHouseholdBudget).not.toHaveBeenCalled()
})

it('does not revive an unavailable budget with a late result', async () => {
  const hook = await open()
  const late = deferred<ReturnType<typeof snapshot>>()
  api.readHouseholdBudget.mockImplementationOnce(() => late.promise)
  await call(() => { void hook.result.current.refresh() })
  const saving = deferred<HouseholdBudgetSubmit>()
  api.submitHouseholdBudget.mockImplementationOnce(() => saving.promise)
  edit(hook, 'Mine')
  await tick(500)

  api.getHouseholdBudgetRoute.mockResolvedValue({ kind: 'unavailable' })
  await call(() => window.dispatchEvent(new Event('focus')))
  expect(hook.result.current).toMatchObject({ access: 'unavailable', document: null, drafts: [] })
  await act(async () => { late.resolve(snapshot()); saving.resolve({ kind: 'saved', revision: 2 }) })
  await tick(2000)
  expect(hook.result.current).toMatchObject({ access: 'unavailable', document: null, drafts: [] })
  expect(hook.result.current.reviewDraft(stored().drafts[0]!.id)).toBeNull()
  expect(storedNames()).toEqual(['Mine'])
})

it('treats a renewed membership as unavailable for the old editor', async () => {
  const hook = await open()
  api.getHouseholdBudgetRoute.mockResolvedValue({ kind: 'shared', scope: { ...scope, membershipId: 'membership-2' }, activeAdultIds: ['ada'], protectedAdultIds: ['ada'] })
  await call(hook.result.current.refresh)
  expect(hook.result.current).toMatchObject({ access: 'unavailable', document: null })
})

it('checks access on reconnect before retrying, without replacing the open budget', async () => {
  const hook = await open()
  api.submitHouseholdBudget.mockResolvedValueOnce(lost)
  edit(hook, 'Mine')
  await tick(500)
  api.readHouseholdBudget.mockClear()

  api.getHouseholdBudgetRoute.mockResolvedValueOnce(offline)
  await call(() => window.dispatchEvent(new Event('online')))
  expect(sent()).toHaveLength(1)
  expect(api.readHouseholdBudget).not.toHaveBeenCalled()

  await call(() => window.dispatchEvent(new Event('online')))
  expect(sent()[1]).toEqual(sent()[0])
  expect(hook.result.current.save).toBe('saved')
  expect(nameOf(hook)).toBe('Mine')
})

it('applies a captured form while its inputs still match, including after its own earlier save', async () => {
  const hook = await open()
  edit(hook, 'One')
  const base = hook.result.current.captureEditBase()!
  await tick(500)
  let outcome: unknown
  act(() => { outcome = hook.result.current.applyFromBase(base, rename('Form')) })
  expect(outcome).toEqual({ kind: 'applied' })
  await tick(500)
  expect(server.document.household.name).toBe('Form')
})

it('turns a stale captured form into a recoverable proposal without writing it', async () => {
  const hook = await open()
  const base = hook.result.current.captureEditBase()!
  otherSave('Theirs')
  await call(hook.result.current.refresh)
  let outcome: unknown
  act(() => { outcome = hook.result.current.applyFromBase(base, rename('Form')) })
  expect(outcome).toMatchObject({ kind: 'held' })
  await tick(2000)
  expect(api.submitHouseholdBudget).not.toHaveBeenCalled()
  expect(nameOf(hook)).toBe('Theirs')
  expect(hook.result.current.save).toBe('saved')
  expect(hook.result.current.drafts).toMatchObject([{ base: { revision: 1, document: { household: { name: 'Start' } } }, document: { household: { name: 'Form' } }, attempt: null }])

  edit(hook, 'After')
  await tick(500)
  expect(storedNames()).toEqual(['Form'])
})

it('holds a captured form when the draft moved on locally', async () => {
  const hook = await open()
  const base = hook.result.current.captureEditBase()!
  edit(hook, 'Newer local')
  act(() => { hook.result.current.applyFromBase(base, rename('Form')) })
  expect(nameOf(hook)).toBe('Newer local')
  expect(storedNames()).toEqual(['Form', 'Newer local'])
})

it('never removes or overwrites a draft that another editor owns', async () => {
  const theirs = {
    id: 'other-tab', versionId: 'other-version', scope, base: { revision: 1, document: named('Start') },
    document: named('Other tab'), attempt: null,
  }
  expect(storeHouseholdDraft(localStorage, theirs)).toEqual({ kind: 'ok' })
  const hook = await open()
  edit(hook, 'Mine')
  await tick(500)
  expect(hook.result.current.drafts).toEqual([theirs])
  expect(stored().drafts).toEqual([theirs])
})

it('leaves a second tab its own draft', async () => {
  const one = await open()
  const two = await open()
  edit(one, 'Tab one')
  edit(two, 'Tab two')
  await tick(500)
  expect(server.document.household.name).toBe('Tab one')
  expect(two.result.current.save).toBe('conflict')
  expect(storedNames()).toEqual(['Tab two'])
})

it('reviews the newest text of a held draft when storage fails after an earlier version was stored', async () => {
  const hook = await open()
  otherSave('Theirs')
  edit(hook, 'Stored')
  await tick(500)
  const blocked = blockStorage()
  edit(hook, 'Memory only')
  const names = () => hook.result.current.drafts.map(draft => draft.document.household.name)
  expect(names()).toEqual(['Memory only'])
  await call(hook.result.current.openLatest)
  expect(names()).toEqual(['Memory only'])
  blocked.mockRestore()
  await call(hook.result.current.retry)
  expect(storedNames()).toEqual(['Memory only'])
  expect(names()).toEqual(['Memory only'])
})

it('reports a form that was open when the conflict arrived as held in that draft', async () => {
  const hook = await open()
  otherSave('Theirs')
  edit(hook, 'Mine')
  const base = hook.result.current.captureEditBase()!
  await tick(500)
  let outcome: unknown
  act(() => { outcome = hook.result.current.applyFromBase(base, rename('Mine and form')) })
  expect(outcome).toEqual({ kind: 'held', draftId: hook.result.current.drafts[0]!.id, conflict: true })
  await tick(2000)
  expect(sent()).toHaveLength(1)
  expect(storedNames()).toEqual(['Mine and form'])
})

/** The three ways the editor can hold unsaved work on the revision the server still has. */
const unsavedOnLatest = {
  'a save that never landed': async (hook: Editor) => {
    api.submitHouseholdBudget.mockResolvedValueOnce(lost)
    edit(hook, 'Set aside')
    await tick(500)
  },
  'an edit inside the debounce': async (hook: Editor) => edit(hook, 'Set aside'),
  'a rejected save': async (hook: Editor) => {
    api.submitHouseholdBudget.mockResolvedValueOnce({ kind: 'invalid-data' })
    edit(hook, 'Set aside')
    await tick(500)
  },
}

it.each(Object.entries(unsavedOnLatest))('shows the saved budget when opening latest over %s', async (_, arrange) => {
  const hook = await open()
  await arrange(hook)
  const sends = sent().length
  await call(hook.result.current.openLatest)
  await tick(2000)
  expect(sent()).toHaveLength(sends)
  expect(hook.result.current.drafts.map(draft => draft.document.household.name)).toEqual(['Set aside'])
  expect(nameOf(hook)).toBe('Start')
  expect(hook.result.current.save).toBe('saved')
  expect(stored().drafts).toMatchObject([{ document: { household: { name: 'Set aside' } }, attempt: null }])

  api.submitHouseholdBudget.mockClear()
  act(() => hook.result.current.setDocument(current => ({ ...current, workflow: { setupComplete: true } })))
  await tick(500)
  expect(server.document).toMatchObject({ household: { name: 'Start' }, workflow: { setupComplete: true } })
  expect(storedNames()).toEqual(['Set aside'])
})

it('keeps a set-aside uncertain draft review-only after a reload', async () => {
  const first = await open()
  await unsavedOnLatest['a save that never landed'](first)
  await call(first.result.current.openLatest)
  first.unmount()
  const second = await open()
  expect(second.result.current.save).toBe('saved')
  expect(nameOf(second)).toBe('Start')
  expect(second.result.current.drafts.map(draft => draft.document.household.name)).toEqual(['Set aside'])
})

it('stays on an uncertain draft while it cannot be stored as review-only', async () => {
  const hook = await open()
  await unsavedOnLatest['a save that never landed'](hook)
  const blocked = blockStorage()
  await call(hook.result.current.openLatest)
  expect(hook.result.current).toMatchObject({ save: 'uncertain', localOnly: true })
  expect(nameOf(hook)).toBe('Set aside')
  expect(stored().drafts).toMatchObject([{ document: { household: { name: 'Set aside' } }, attempt: sent()[0] }])
  blocked.mockRestore()
  await call(hook.result.current.openLatest)
  expect(nameOf(hook)).toBe('Start')
  expect(stored().drafts).toMatchObject([{ attempt: null }])
})

it('leaves a live tab\'s unresolved save alone until that tab has gone', async () => {
  const one = await open()
  api.submitHouseholdBudget.mockImplementationOnce(() => deferred<HouseholdBudgetSubmit>().promise)
  edit(one, 'Tab one')
  await tick(500)

  const two = await open()
  expect(two.result.current.save).toBe('saved')
  expect(nameOf(two)).toBe('Start')
  expect(two.result.current.drafts.map(draft => draft.document.household.name)).toEqual(['Tab one'])
  one.unmount()
  two.unmount()
  await tick()
  expect([...locks.held]).toEqual([])

  const three = await open()
  expect(three.result.current.save).toBe('uncertain')
  expect(nameOf(three)).toBe('Tab one')
})

it('lets only one tab continue a recovered attempt', async () => {
  storeHouseholdDraft(localStorage, attemptDraft('lost', 1, 'Lost'))
  const one = await open()
  const two = await open()
  expect(one.result.current.save).toBe('uncertain')
  expect(two.result.current.save).toBe('saved')
  expect(two.result.current.drafts.map(draft => draft.id)).toEqual(['lost'])
})

it('keeps recovered attempts review-only without Web Locks', async () => {
  useLocks(undefined)
  storeHouseholdDraft(localStorage, attemptDraft('lost', 1, 'Lost'))
  const hook = await open()
  expect(hook.result.current.save).toBe('saved')
  expect(nameOf(hook)).toBe('Start')
  expect(hook.result.current.drafts.map(draft => draft.id)).toEqual(['lost'])
  await call(hook.result.current.retry)
  expect(api.submitHouseholdBudget).not.toHaveBeenCalled()
  edit(hook, 'Still saves')
  await tick(500)
  expect(server.document.household.name).toBe('Still saves')
})

it('continues the oldest of several attempts and keeps the others reviewable', async () => {
  Object.assign(server, { revision: 3 })
  for (const draft of [attemptDraft('a-newer', 3, 'Newer'), attemptDraft('z-oldest', 1, 'Oldest'), attemptDraft('middle', 2, 'Middle')]) {
    storeHouseholdDraft(localStorage, draft)
  }
  const hook = await open()
  expect(nameOf(hook)).toBe('Oldest')
  expect(hook.result.current.drafts.map(draft => draft.id).sort()).toEqual(['a-newer', 'middle'])
  await call(hook.result.current.retry)
  expect(hook.result.current.save).toBe('conflict')
  expect(storedNames()).toEqual(['Middle', 'Newer', 'Oldest'])
})

it('reclaims a recovered draft\'s storage once its own copy is stored', async () => {
  storeHouseholdDraft(localStorage, attemptDraft('lost', 1, 'Lost'))
  const hook = await open()
  edit(hook, 'Continued')
  expect(storageKeys()).toHaveLength(1)
  expect(storedNames()).toEqual(['Continued'])
  await call(hook.result.current.retry)
  await tick(500)
  expect(server.document.household.name).toBe('Continued')
  expect(localStorage.length).toBe(0)
})

it('reclaims a recovered draft\'s storage when its retry saves it', async () => {
  storeHouseholdDraft(localStorage, attemptDraft('lost', 1, 'Lost'))
  const hook = await open()
  await call(hook.result.current.retry)
  expect(hook.result.current.save).toBe('saved')
  expect(localStorage.length).toBe(0)
})

it('does not remove a newer version of the draft it recovered', async () => {
  storeHouseholdDraft(localStorage, attemptDraft('lost', 1, 'Lost'))
  const hook = await open()
  storeHouseholdDraft(localStorage, { ...attemptDraft('lost', 1, 'Written since'), versionId: 'later' })
  edit(hook, 'Continued')
  expect(storedNames()).toEqual(['Continued', 'Written since'])
})

it('deletes no draft when a save is refused as unavailable', async () => {
  storeHouseholdDraft(localStorage, { ...attemptDraft('other', 1, 'Other'), attempt: null })
  const hook = await open()
  api.submitHouseholdBudget.mockResolvedValueOnce({ kind: 'unavailable' })
  edit(hook, 'Mine')
  await tick(500)
  expect(hook.result.current).toMatchObject({ access: 'unavailable', document: null, drafts: [] })
  expect(storedNames()).toEqual(['Mine', 'Other'])
  await tick()
  expect([...locks.held]).toEqual([])
})

it.each(['retry', 'reconnect'])('does not resend on %s until the latest edit is stored', async way => {
  const hook = await open()
  api.submitHouseholdBudget.mockResolvedValueOnce(lost)
  edit(hook, 'Sent')
  await tick(500)
  const blocked = blockStorage()
  edit(hook, 'Later')
  const again = () => way === 'retry' ? call(hook.result.current.retry) : call(() => window.dispatchEvent(new Event('online')))
  await again()
  expect(sent()).toHaveLength(1)
  blocked.mockRestore()
  await again()
  expect(sent()[1]).toEqual(sent()[0])
})

it('keeps an open form current through updates that change nothing', async () => {
  const hook = await open()
  const base = hook.result.current.captureEditBase()!
  act(() => hook.result.current.setDocument(rename('Start')))
  let result: unknown
  act(() => { result = hook.result.current.applyFromBase(base, rename('Mine')) })
  expect(result).toEqual({ kind: 'applied' })
  expect(nameOf(hook)).toBe('Mine')
})

it('keeps one draft when the same stale form is submitted twice', async () => {
  const hook = await open()
  const base = hook.result.current.captureEditBase()!
  edit(hook, 'Other')
  act(() => { hook.result.current.applyFromBase(base, rename('Mine')) })
  act(() => { hook.result.current.applyFromBase(base, rename('Mine')) })
  expect(hook.result.current.drafts.map(draft => draft.document.household.name)).toEqual(['Mine'])
})

it('ignores work that finishes after the editor has gone', async () => {
  const hook = await open()
  const { setDocument, applyFromBase, captureEditBase } = hook.result.current
  const base = captureEditBase()!
  hook.unmount()
  setDocument(rename('Late'))
  expect(applyFromBase(base, rename('Late'))).toEqual({ kind: 'unavailable' })
  await tick(2000)
  expect(localStorage.length).toBe(0)
  expect(api.submitHouseholdBudget).not.toHaveBeenCalled()
})

const proposal = (id: string, name: string) => ({
  id, versionId: `${id}-version`, scope, base: { revision: 1, document: named('Start') }, document: named(name), attempt: null,
})
const draftNames = (hook: Editor) => hook.result.current.drafts.map(draft => draft.document.household.name).sort()
const discard = async (hook: Editor, id: string) => {
  const draft = hook.result.current.drafts.find(row => row.id === id)!
  let done: unknown
  await call(async () => { done = await hook.result.current.discardDraft(draft.id, draft.versionId) })
  return done
}

it('removes a discarded draft from storage and keeps the others', async () => {
  storeHouseholdDraft(localStorage, proposal('one', 'One'))
  storeHouseholdDraft(localStorage, proposal('two', 'Two'))
  const hook = await open()
  expect(await discard(hook, 'one')).toBe(true)
  expect(draftNames(hook)).toEqual(['Two'])
  expect(storageKeys()).toHaveLength(1)
  expect(sent()).toHaveLength(0)
})

it('removes a discarded draft that another tab owns once that tab has gone', async () => {
  api.submitHouseholdBudget.mockResolvedValue(lost)
  const one = await open()
  edit(one, 'Their tab')
  await tick(500)
  const two = await open()
  expect(await discard(two, two.result.current.drafts[0]!.id)).toBe(true)
  expect(two.result.current.drafts).toEqual([])
  // Still the owner's payload, only dismissed.
  expect(storageKeys().filter(key => key.includes('.draft.'))).toHaveLength(1)
  one.unmount()
  await tick()
  expect(storageKeys().filter(key => key.includes('.draft.'))).toEqual([])
})

it('discards the held draft, leaves the conflict and shows the latest budget', async () => {
  const hook = await open()
  otherSave('Theirs')
  edit(hook, 'Mine')
  await tick(500)
  expect(hook.result.current.heldDraftId).toBe(hook.result.current.drafts[0]!.id)
  expect(await discard(hook, hook.result.current.heldDraftId!)).toBe(true)
  expect(hook.result.current).toMatchObject({ save: 'saved', drafts: [], heldDraftId: null, localOnly: false })
  expect(nameOf(hook)).toBe('Theirs')
  expect(localStorage.length).toBe(0)
  await tick(2000)
  expect(sent()).toHaveLength(1)
})

it('keeps the held draft when the latest budget cannot be read while discarding it', async () => {
  const hook = await open()
  otherSave('Theirs')
  edit(hook, 'Mine')
  await tick(500)
  api.readHouseholdBudget.mockResolvedValue(offline)
  expect(await discard(hook, hook.result.current.heldDraftId!)).toBe(false)
  expect(hook.result.current).toMatchObject({ save: 'conflict', problem: 'transport-error' })
  expect(storedNames()).toEqual(['Mine'])
})

it('discards a held draft that only this tab has', async () => {
  const hook = await open()
  otherSave('Theirs')
  edit(hook, 'Stored')
  await tick(500)
  blockStorage()
  edit(hook, 'Memory only')
  expect(await discard(hook, hook.result.current.heldDraftId!)).toBe(true)
  expect(hook.result.current).toMatchObject({ save: 'saved', drafts: [], localOnly: false })
  expect(localStorage.length).toBe(0)
})

it('discards a stale-form proposal that storage refused', async () => {
  const hook = await open()
  const base = hook.result.current.captureEditBase()!
  otherSave('Theirs')
  await call(hook.result.current.refresh)
  blockStorage()
  act(() => { hook.result.current.applyFromBase(base, rename('Form')) })
  expect(draftNames(hook)).toEqual(['Form'])
  expect(await discard(hook, hook.result.current.drafts[0]!.id)).toBe(true)
  expect(hook.result.current).toMatchObject({ drafts: [], localOnly: false })
})

it('says why opening the latest budget did not happen', async () => {
  const hook = await open()
  api.submitHouseholdBudget.mockResolvedValueOnce(lost)
  edit(hook, 'Unsent')
  await tick(500)
  const blocked = blockStorage()
  let outcome: unknown
  await call(async () => { outcome = await hook.result.current.openLatest() })
  expect(outcome).toBe('not-stored')
  expect(nameOf(hook)).toBe('Unsent')
  blocked.mockRestore()
  api.readHouseholdBudget.mockResolvedValueOnce(offline)
  await call(async () => { outcome = await hook.result.current.openLatest() })
  expect(outcome).toBe('failed')
  await call(async () => { outcome = await hook.result.current.openLatest() })
  expect(outcome).toBe('opened')
})

type Return = 'focus' | 'visible' | 'online'
const fires = (...events: Return[]) => call(() => events.forEach(event =>
  event === 'visible' ? document.dispatchEvent(new Event('visibilitychange')) : window.dispatchEvent(new Event(event))))
/** One return, well after the last. Only the clock moves, so no save falls due. */
const returns = (...events: Return[]) => {
  vi.setSystemTime(Date.now() + 5000)
  return fires(...events)
}
const shared = { kind: 'shared', scope }
const reads = () => api.readHouseholdBudget.mock.calls.length

it.each(['focus', 'visible', 'online'] as const)('shows the latest budget on coming back (%s), without writing anything', async event => {
  const hook = await open()
  const writes = vi.spyOn(Storage.prototype, 'setItem')
  otherSave('Theirs')
  await returns(event)
  expect(nameOf(hook)).toBe('Theirs')
  expect(hook.result.current).toMatchObject({ save: 'saved', problem: null, drafts: [] })
  expect(hook.result.current.captureEditBase()).toMatchObject({ revision: 2 })
  await tick(2000)
  expect(writes).not.toHaveBeenCalled()
  expect(api.submitHouseholdBudget).not.toHaveBeenCalled()
})

it('reads nothing while the page is hidden', async () => {
  const hook = await open()
  api.readHouseholdBudget.mockClear()
  otherSave('Theirs')
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
  await returns('visible')
  expect(reads()).toBe(0)
  expect(nameOf(hook)).toBe('Start')
  visibility.mockRestore()
})

it('reads once for one return, however its access checks are timed, and again for the next', async () => {
  const hook = await open()
  api.readHouseholdBudget.mockClear()
  await returns('focus', 'visible')
  expect(reads()).toBe(1)

  // One check answers after the other's read has already finished.
  const slow = deferred<unknown>()
  api.getHouseholdBudgetRoute.mockImplementationOnce(() => slow.promise)
  otherSave('Theirs')
  await returns('focus', 'visible')
  await act(async () => slow.resolve({ kind: 'shared', scope }))
  expect(reads()).toBe(2)
  expect(nameOf(hook)).toBe('Theirs')
})

it('reads once for the events of one return, in whatever order their access checks answer', async () => {
  const hook = await open()
  api.readHouseholdBudget.mockClear()
  const checks = [deferred<unknown>(), deferred<unknown>(), deferred<unknown>()]
  for (const check of checks) api.getHouseholdBudgetRoute.mockImplementationOnce(() => check.promise)
  otherSave('Theirs')
  await returns('focus')
  vi.setSystemTime(Date.now() + 300)
  await fires('visible')
  vi.setSystemTime(Date.now() + 300)
  await fires('online')
  await act(async () => checks[2]!.resolve(shared))
  expect(nameOf(hook)).toBe('Theirs')
  await act(async () => checks[0]!.resolve(shared))
  await act(async () => checks[1]!.resolve(shared))
  expect(reads()).toBe(1)
})

it('does not read for an earlier return once a later one has', async () => {
  await open()
  api.readHouseholdBudget.mockClear()
  const slow = deferred<unknown>()
  api.getHouseholdBudgetRoute.mockImplementationOnce(() => slow.promise)
  await returns('focus')
  await returns('focus')
  await act(async () => slow.resolve(shared))
  expect(reads()).toBe(1)
})

it('reads again when the app is left and opened straight away', async () => {
  const hook = await open()
  await returns('focus', 'visible')
  otherSave('Theirs')
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
  await fires('visible')
  visibility.mockRestore()
  await fires('visible')
  expect(nameOf(hook)).toBe('Theirs')
})

it('reads on a later return though an earlier read never answered, and ignores that one when it does', async () => {
  const hook = await open()
  const hung = deferred<ReturnType<typeof snapshot>>()
  const old = snapshot()
  api.readHouseholdBudget.mockImplementationOnce(() => hung.promise)
  await returns('focus')
  otherSave('Theirs')
  await returns('focus', 'visible', 'online')
  expect(nameOf(hook)).toBe('Theirs')
  const before = hook.result.current
  const base = before.captureEditBase()
  await act(async () => hung.resolve(old))
  await tick(2000)
  expect(hook.result.current.document).toBe(before.document)
  expect(hook.result.current).toMatchObject({ save: 'saved', problem: null, drafts: [] })
  expect(hook.result.current.captureEditBase()).toEqual(base)
  expect(sent()).toHaveLength(0)
  let outcome: unknown
  act(() => { outcome = hook.result.current.applyFromBase(base!, rename('Form')) })
  expect(outcome).toEqual({ kind: 'applied' })
})

it.each(['read', 'access check'] as const)('puts up no problem when an old %s fails after a newer one worked', async kind => {
  const hook = await open()
  const hung = deferred<unknown>()
  const request = kind === 'read' ? api.readHouseholdBudget : api.getHouseholdBudgetRoute
  request.mockImplementationOnce(() => hung.promise)
  await returns('focus')
  otherSave('Theirs')
  await returns('focus')
  await act(async () => hung.resolve(offline))
  expect(hook.result.current).toMatchObject({ access: 'ready', problem: null })
  expect(nameOf(hook)).toBe('Theirs')
})

it('reads again for the same return once its read has failed', async () => {
  const hook = await open()
  otherSave('Theirs')
  api.readHouseholdBudget.mockClear()
  api.readHouseholdBudget.mockResolvedValueOnce(offline)
  await returns('focus')
  expect(hook.result.current.problem).toBe(offline.kind)
  vi.setSystemTime(Date.now() + 600)
  await fires('online')
  expect(nameOf(hook)).toBe('Theirs')
  expect(hook.result.current.problem).toBeNull()
  // That was this return's read, so the rest of its events need no other.
  await fires('visible')
  expect(reads()).toBe(2)
})

it.each([
  ['an earlier event’s check answers after the read has failed', false],
  ['a later event’s check answers before the read fails', true],
])('never says all is well over an old budget: %s', async (_, checkFirst) => {
  const hook = await open()
  otherSave('Theirs')
  const read = deferred<unknown>(), check = deferred<unknown>()
  api.readHouseholdBudget.mockClear()
  api.readHouseholdBudget.mockImplementationOnce(() => read.promise)
  if (!checkFirst) api.getHouseholdBudgetRoute.mockImplementationOnce(() => check.promise)
  await returns('focus', 'visible')
  if (checkFirst) await fires('online')
  await act(async () => read.resolve(offline))
  expect(nameOf(hook)).toBe('Start')
  expect(hook.result.current.problem).toBe(offline.kind)
  if (!checkFirst) await act(async () => check.resolve(shared))
  else await fires('focus')
  expect(nameOf(hook)).toBe('Theirs')
  expect(hook.result.current).toMatchObject({ save: 'saved', problem: null })
})

it('keeps a failed read’s problem when a read from before it answers, until one after it works', async () => {
  const hook = await open()
  const slow = deferred<ReturnType<typeof snapshot>>()
  otherSave('Older')
  const older = snapshot()
  api.readHouseholdBudget.mockImplementationOnce(() => slow.promise)
  await returns('focus')
  otherSave('Theirs')
  api.readHouseholdBudget.mockResolvedValueOnce(offline)
  await returns('focus')
  await act(async () => slow.resolve(older))
  expect(nameOf(hook)).toBe('Older')
  expect(hook.result.current.problem).toBe(offline.kind)
  await act(async () => { await hook.result.current.retry() })
  expect(nameOf(hook)).toBe('Theirs')
  expect(hook.result.current.problem).toBeNull()
})

it('keeps the newest failure’s problem, though an older request fails after it', async () => {
  const hook = await open()
  const first = deferred<unknown>(), second = deferred<unknown>(), older = snapshot()
  api.readHouseholdBudget.mockImplementationOnce(() => first.promise).mockImplementationOnce(() => second.promise).mockResolvedValueOnce(offline)
  await returns('focus')
  await returns('focus')
  otherSave('Theirs')
  await returns('focus')
  await act(async () => first.resolve(offline))
  await act(async () => second.resolve(older))
  expect(nameOf(hook)).toBe('Start')
  expect(hook.result.current.problem).toBe(offline.kind)
})

it('reads for any event while a read has failed, even one from an earlier return', async () => {
  const hook = await open()
  const slow = deferred<unknown>()
  api.getHouseholdBudgetRoute.mockImplementationOnce(() => slow.promise)
  await returns('focus')
  otherSave('Theirs')
  api.readHouseholdBudget.mockResolvedValueOnce(offline)
  await returns('focus')
  api.readHouseholdBudget.mockImplementationOnce(() => new Promise(() => {}))
  await returns('focus')
  // The first return's check, answered at last, while the third's read hangs.
  await act(async () => slow.resolve(shared))
  expect(nameOf(hook)).toBe('Theirs')
  expect(hook.result.current.problem).toBeNull()
})

it('puts away a failed access check’s problem in the same return, by reading again', async () => {
  const hook = await open()
  await returns('focus')
  api.getHouseholdBudgetRoute.mockResolvedValueOnce(offline)
  await fires('visible')
  expect(hook.result.current.problem).toBe(offline.kind)
  otherSave('Theirs')
  await fires('online')
  expect(hook.result.current.problem).toBeNull()
  expect(nameOf(hook)).toBe('Theirs')
})

it('puts away a failed access check’s problem over a held draft once a check works', async () => {
  const hook = await open()
  edit(hook, 'Mine')
  otherSave('Theirs')
  await tick(500)
  expect(hook.result.current.save).toBe('conflict')
  api.getHouseholdBudgetRoute.mockResolvedValueOnce(offline)
  await returns('focus')
  expect(hook.result.current.problem).toBe(offline.kind)
  await returns('focus')
  expect(hook.result.current).toMatchObject({ save: 'conflict', problem: null })
})

it('reads on a retry after a return’s access check failed, whatever an older check says meanwhile', async () => {
  const hook = await open()
  const slow = deferred<unknown>()
  api.getHouseholdBudgetRoute.mockImplementationOnce(() => slow.promise)
  await act(async () => { void hook.result.current.retry() })
  otherSave('Theirs')
  api.getHouseholdBudgetRoute.mockResolvedValueOnce(offline)
  await returns('focus')
  expect(hook.result.current.problem).toBe(offline.kind)
  await act(async () => slow.resolve(shared))
  expect(nameOf(hook)).toBe('Theirs')
  expect(hook.result.current.problem).toBeNull()
})

it('puts up no problem when an old read fails after a save worked', async () => {
  const hook = await open()
  const hung = deferred<unknown>()
  api.readHouseholdBudget.mockImplementationOnce(() => hung.promise)
  await returns('focus')
  edit(hook, 'Mine')
  await tick(500)
  await act(async () => hung.resolve(offline))
  expect(hook.result.current).toMatchObject({ save: 'saved', problem: null })
})

it('still saves an edit made while a return’s read never answers', async () => {
  const hook = await open()
  api.readHouseholdBudget.mockImplementationOnce(() => new Promise(() => {}))
  await returns('focus')
  loseResponse()
  edit(hook, 'Mine')
  await tick(500)
  expect(hook.result.current.save).toBe('uncertain')
  await returns('online')
  expect(sent()[1]).toEqual(sent()[0])
  expect(server.document.household.name).toBe('Mine')
})

it('keeps unsaved work on coming back, and saves it as before', async () => {
  const hook = await open()
  api.readHouseholdBudget.mockClear()
  edit(hook, 'Mine')
  await returns('focus', 'visible')
  expect(reads()).toBe(0)
  expect(sent()).toHaveLength(1)
  expect(server.document.household.name).toBe('Mine')
  expect(nameOf(hook)).toBe('Mine')
})

it('keeps an uncertain save on coming back, and replays it before reading', async () => {
  const hook = await open()
  api.submitHouseholdBudget.mockResolvedValue(lost)
  edit(hook, 'Mine')
  await tick(500)
  otherSave('Theirs')
  api.readHouseholdBudget.mockClear()
  await returns('focus', 'visible')
  expect(reads()).toBe(0)
  expect(sent()[1]).toEqual(sent()[0])
  expect(hook.result.current.save).toBe('uncertain')
  expect(nameOf(hook)).toBe('Mine')
  expect(storedNames()).toEqual(['Mine'])
})

it('keeps a held draft and a rejected one on coming back', async () => {
  const hook = await open()
  api.submitHouseholdBudget.mockResolvedValueOnce({ kind: 'invalid-data' })
  edit(hook, 'Refused')
  await tick(500)
  api.readHouseholdBudget.mockClear()
  await returns('focus', 'visible')
  expect(hook.result.current.save).toBe('rejected')
  expect(nameOf(hook)).toBe('Refused')
  expect(storedNames()).toEqual(['Refused'])
  expect(reads()).toBe(0)

  otherSave('Theirs')
  edit(hook, 'Mine')
  await tick(500)
  expect(hook.result.current.save).toBe('conflict')
  api.readHouseholdBudget.mockClear()
  await returns('focus', 'visible')
  expect(reads()).toBe(0)
  expect(hook.result.current.save).toBe('conflict')
  expect(nameOf(hook)).toBe('Mine')
  expect(storedNames()).toEqual(['Mine'])
})

it('does not read over an edit made while access was being checked', async () => {
  const hook = await open()
  api.readHouseholdBudget.mockClear()
  const checking = deferred<unknown>()
  api.getHouseholdBudgetRoute.mockImplementationOnce(() => checking.promise)
  await returns('focus')
  edit(hook, 'Mine')
  await act(async () => checking.resolve({ kind: 'shared', scope }))
  expect(reads()).toBe(0)
  expect(server.document.household.name).toBe('Mine')
  expect(nameOf(hook)).toBe('Mine')
})

it('holds an edit made during the read when a newer budget arrives, as its save would have', async () => {
  const hook = await open()
  otherSave('Theirs')
  const reading = deferred<ReturnType<typeof snapshot>>()
  api.readHouseholdBudget.mockImplementationOnce(() => reading.promise)
  await returns('focus')
  edit(hook, 'Mine')
  await act(async () => reading.resolve(snapshot()))
  await tick(2000)
  expect(hook.result.current).toMatchObject({ save: 'conflict' })
  expect(nameOf(hook)).toBe('Mine')
  expect(stored().drafts).toMatchObject([{ base: { revision: 1 }, document: { household: { name: 'Mine' } }, attempt: null }])
  expect(server.document.household.name).toBe('Theirs')
})

it('saves an edit made during the read when nothing newer arrives', async () => {
  const hook = await open()
  const reading = deferred<ReturnType<typeof snapshot>>()
  api.readHouseholdBudget.mockImplementationOnce(() => reading.promise)
  await returns('focus')
  edit(hook, 'Mine')
  await act(async () => reading.resolve(snapshot()))
  await tick(500)
  expect(server).toMatchObject({ revision: 2, document: { household: { name: 'Mine' } } })
  expect(hook.result.current).toMatchObject({ save: 'saved', drafts: [] })
})

it('keeps an open form current when the read sees our own save before its answer does', async () => {
  const hook = await open()
  const reading = deferred<ReturnType<typeof snapshot>>()
  const saving = deferred<HouseholdBudgetSubmit>()
  api.readHouseholdBudget.mockImplementationOnce(() => reading.promise)
  api.submitHouseholdBudget.mockImplementationOnce(() => saving.promise)
  await returns('focus')
  edit(hook, 'Mine')
  await tick(500)
  const base = hook.result.current.captureEditBase()!
  const answer = commit(sent()[0]!)
  await act(async () => reading.resolve(snapshot()))
  let outcome: unknown
  act(() => { outcome = hook.result.current.applyFromBase(base, rename('Form')) })
  expect(outcome).toEqual({ kind: 'applied' })
  await act(async () => saving.resolve(answer))
  await tick(500)
  expect(server).toMatchObject({ revision: 3, document: { household: { name: 'Form' } } })
  expect(hook.result.current).toMatchObject({ save: 'saved', drafts: [] })
})

it('leaves an open form alone when nothing has changed, and keeps it as a draft when something has', async () => {
  const hook = await open()
  const before = hook.result.current.document
  const base = hook.result.current.captureEditBase()!
  // The same revision, decoded afresh.
  server.document = named('Start')
  await returns('focus', 'visible')
  expect(hook.result.current.document).toBe(before)
  expect(hook.result.current.captureEditBase()).toEqual(base)

  otherSave('Theirs')
  await returns('focus')
  let outcome: unknown
  act(() => { outcome = hook.result.current.applyFromBase(base, rename('Form')) })
  expect(outcome).toMatchObject({ kind: 'held' })
  expect(nameOf(hook)).toBe('Theirs')
  expect(storedNames()).toEqual(['Form'])

  act(() => { outcome = hook.result.current.applyFromBase(hook.result.current.captureEditBase()!, rename('Reopened')) })
  expect(outcome).toEqual({ kind: 'applied' })
})

it('keeps the budget when the read on coming back fails, and catches up on the next return', async () => {
  const hook = await open()
  const before = hook.result.current.document
  otherSave('Theirs')
  api.readHouseholdBudget.mockResolvedValueOnce(offline)
  await returns('focus', 'visible')
  expect(hook.result.current).toMatchObject({ access: 'ready', save: 'saved', problem: 'transport-error' })
  expect(hook.result.current.document).toBe(before)
  await returns('focus')
  expect(hook.result.current.problem).toBeNull()
  expect(nameOf(hook)).toBe('Theirs')
})

it('closes the budget when access ends during the read, and a late read does not hold up a new one', async () => {
  const hook = await open()
  api.readHouseholdBudget.mockResolvedValueOnce({ kind: 'unavailable' })
  await returns('focus')
  expect(hook.result.current).toMatchObject({ access: 'unavailable', document: null })
  await call(hook.result.current.retry)

  api.readHouseholdBudget.mockImplementationOnce(() => new Promise(() => {}))
  await returns('focus')
  api.getHouseholdBudgetRoute.mockResolvedValueOnce({ kind: 'unavailable' })
  await returns('focus')
  expect(hook.result.current.access).toBe('unavailable')
  await call(hook.result.current.retry)
  otherSave('Theirs')
  await returns('focus')
  expect(nameOf(hook)).toBe('Theirs')
})

it('ignores a read that answers after the screen has gone', async () => {
  // The same editor comes back, so anything the late read had done would show.
  function Screen({ children }: { children: ReactNode }) {
    const [on, setOn] = useState(true)
    return <><button onClick={() => setOn(!on)}/><Activity mode={on ? 'visible' : 'hidden'}>{children}</Activity></>
  }
  const hook = renderHook(() => useSharedHouseholdBudget(scope), { wrapper: Screen })
  await tick()
  const reading = deferred<ReturnType<typeof snapshot>>()
  api.readHouseholdBudget.mockImplementationOnce(() => reading.promise)
  await returns('focus', 'visible')
  act(() => window.document.querySelector('button')!.click())
  otherSave('Theirs')
  await act(async () => reading.resolve(snapshot()))
  act(() => window.document.querySelector('button')!.click())
  await tick()
  expect(nameOf(hook)).toBe('Start')
  // It still reads for the next return.
  await returns('focus')
  expect(nameOf(hook)).toBe('Theirs')
})

it.each([0, 1, 2, 3, 4, 5, 6, 7, 8])('never forgets a save that starts just as the latest budget is opened (%i)', async gap => {
  const hook = await open()
  edit(hook, 'Mine')
  const reading = deferred<ReturnType<typeof snapshot>>()
  const checking = deferred<unknown>()
  api.readHouseholdBudget.mockImplementationOnce(() => reading.promise)
  const old = snapshot()
  await act(async () => { void hook.result.current.openLatest() })
  api.getHouseholdBudgetRoute.mockImplementationOnce(() => checking.promise)
  await returns('focus')
  await act(async () => {
    checking.resolve(shared)
    for (let turn = 0; turn < gap; turn++) await Promise.resolve()
    reading.resolve(old)
  })
  await tick(2000)
  // Whichever came first, the screen shows what was saved.
  expect(nameOf(hook)).toBe(server.document.household.name)
})

/** What an older North left in storage, exactly as it wrote it. */
function oldDraft(id: string, revision: number, base: BudgetDocument, document: BudgetDocument, unresolved: boolean) {
  const raw = {
    id, versionId: `${id}-version`, scope, base: { revision, document: exportV3Document(base) }, document: exportV3Document(document),
    attempt: unresolved ? { baseRevision: revision, requestId: `${id}-request`, document: exportV3Document(document) } : null,
  }
  localStorage.setItem(`north.household-budget-draft.v1.${JSON.stringify([scope.userId, scope.householdId, scope.membershipId, scope.adultId])}.draft.${JSON.stringify(id)}`, JSON.stringify(raw))
  return raw
}

it('finishes an older North’s unresolved save with its own text, and saves nothing more', async () => {
  const old = oldDraft('old-editor', 1, named('Start'), named('From the old app'), true)
  const hook = await open()
  expect(hook.result.current).toMatchObject({ save: 'uncertain' })
  expect(nameOf(hook)).toBe('From the old app')
  await tick(2000)
  expect(sent()).toHaveLength(0)
  await call(hook.result.current.retry)
  expect(sent()).toHaveLength(1)
  expect(sent()[0]).toEqual(old.attempt)
  await tick(2000)
  expect(sent()).toHaveLength(1)
  expect(hook.result.current).toMatchObject({ access: 'ready', save: 'saved' })
  expect(hook.result.current.document).toMatchObject({ version: 4, household: { name: 'From the old app' } })
  expect(stored().drafts).toHaveLength(0)
})

it('offers an older North’s draft for review, listing only its own edits', async () => {
  const rent: BudgetItem = { id: 'rent', name: 'Rent', categoryId: 'c', entryAmountPence: 10000, amountPence: 10000, frequency: 'monthly', destination: { kind: 'account', accountId: 'a' }, funding: 'equal' }
  const start = named('Start')
  start.budget.categories = [{ id: 'c', name: 'Bills' }]
  start.budget.accounts = [{ id: 'a', name: 'Bank', ownerPersonIds: ['ada'] }]
  start.budget = updateBudgetAtMonth(start.budget, '2026-11', () => [rent, { ...rent, id: 'gym', name: 'Gym' }])
  const edited = { ...start, budget: updateBudgetAtMonth(start.budget, '2027-01', items => items.map(item => item.id === 'rent' ? { ...item, entryAmountPence: 12000, amountPence: 12000 } : item)) }
  server.document = start
  oldDraft('old-editor', 1, start, edited, false)
  const hook = await open()
  expect(hook.result.current).toMatchObject({ save: 'saved' })
  const [draft] = hook.result.current.drafts
  expect(draft).toMatchObject({ document: { version: 4 }, base: { document: { version: 4 } } })
  const groups = draftChanges(draft!.base.document, draft!.document)
  expect(groups).toHaveLength(1)
  expect(JSON.stringify(groups)).toContain('Plan · January 2027')
  expect(sent()).toHaveLength(0)
})

it('keeps an older North’s draft when its save was overtaken by one in the new format', async () => {
  oldDraft('old-editor', 1, named('Start'), named('Old edit'), true)
  otherSave('New format')
  const hook = await open()
  await call(hook.result.current.retry)
  expect(hook.result.current).toMatchObject({ save: 'conflict' })
  expect(server.document.household.name).toBe('New format')
  cleanup()
  const again = await open()
  expect(nameOf(again)).toBe('New format')
  expect(again.result.current.drafts.map(draft => draft.document.household.name)).toEqual(['Old edit'])
})

it('says which saved budget is on screen, and that none is while a change isn’t saved', async () => {
  const hook = await open()
  expect(hook.result.current.revision).toBe(1)
  edit(hook, 'Mine')
  expect(hook.result.current.revision).toBeNull()
  await tick(500)
  expect(hook.result.current).toMatchObject({ save: 'saved', revision: 2 })
  otherSave('Theirs')
  await call(hook.result.current.refresh)
  expect(hook.result.current.revision).toBe(3)
  // Held over a newer budget, what's on screen isn't a saved one.
  otherSave('Theirs again')
  edit(hook, 'Mine again')
  await tick(500)
  expect(hook.result.current).toMatchObject({ save: 'conflict', revision: null })
})
