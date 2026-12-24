import { useEffect, useState, useSyncExternalStore, type SetStateAction } from 'react'
import { decodeBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { foldMainBalance } from '../domain/mainBalance'
import {
  getHouseholdBudgetRoute, readHouseholdBudget, submitHouseholdBudget,
  type BudgetVersion, type HouseholdBudgetAttempt, type HouseholdBudgetScope,
} from './householdBudgetApi'
import {
  discardHouseholdDraft, listHouseholdDrafts, removeOwnHouseholdDraft, storeHouseholdDraft,
  type HouseholdBudgetDraft,
} from './householdBudgetDraft'

export type SharedBudgetAccess = 'loading' | 'ready' | 'unavailable' | 'error'
/** `uncertain` needs its original attempt resolved. `conflict` holds the draft until `openLatest()`. */
export type SharedBudgetSave = 'saved' | 'unsaved' | 'saving' | 'uncertain' | 'conflict' | 'rejected'
export type SharedBudgetProblem = 'transport-error' | 'invalid-data'
/** `not-stored`: the draft couldn't be set aside safely, so it stayed open. `failed`: the latest budget couldn't be read. */
export type OpenLatestResult = 'opened' | 'not-stored' | 'failed'

/** What a form or confirmation was opened against. */
export type EditBase = { document: BudgetDocument; revision: number; editVersion: number }
/** `held` kept the change as a draft to review; with `conflict` the editor takes nothing more until the latest budget is opened. `unavailable` did nothing, so the caller keeps its input. */
export type ApplyResult = { kind: 'applied' } | { kind: 'held'; draftId: string; conflict?: true } | { kind: 'unavailable' }

export type SharedBudgetState = {
  access: SharedBudgetAccess
  document: BudgetDocument | null
  save: SharedBudgetSave
  /** The saved budget `document` is, or null while it has changes that aren't saved. */
  revision: number | null
  /** Some unsaved work exists only in this tab's memory. */
  localOnly: boolean
  problem: SharedBudgetProblem | null
  /** Drafts available to review. */
  drafts: HouseholdBudgetDraft[]
  /** In conflict: which of `drafts` is the one still open on screen. */
  heldDraftId: string | null
  draftsUnreadable: boolean
}

const delay = 500
/** Coming back fires focus, visibilitychange and online, close together and in any order. */
const oneReturn = 1000
const opening: SharedBudgetState = { access: 'loading', document: null, revision: null, save: 'saved', localOnly: false, problem: null, drafts: [], heldDraftId: null, draftsUnreadable: false }
const same = (a: BudgetDocument, b: BudgetDocument) => JSON.stringify(a) === JSON.stringify(b)

function browserStorage(): Storage | null {
  try { return window.localStorage } catch { return null }
}

const lockPrefix = 'north.household-draft-editor.'
const lockManager = () => (navigator as { locks?: LockManager }).locks

/**
 * A Web Lock per draft ID this editor may still write or send, so other tabs leave that draft alone.
 * Browsers drop them when a tab closes. Without Web Locks nothing is claimed, so nothing is recovered.
 */
function createClaims() {
  const claims = new Map<string, { granted: Promise<boolean>; release: () => void; done: Promise<unknown> }>()
  const releasing = new Map<string, Promise<unknown>>()

  function claim(id: string): Promise<boolean> {
    const locks = lockManager()
    if (!locks) return Promise.resolve(false)
    const existing = claims.get(id)
    if (existing) return existing.granted
    let release!: () => void
    const until = new Promise<void>(resolve => { release = resolve })
    let grant!: (held: boolean) => void
    const granted = new Promise<boolean>(resolve => { grant = resolve })
    const request = () => locks.request(lockPrefix + id, { ifAvailable: true }, lock => {
      grant(!!lock)
      return lock ? until : undefined
    })
    // A release is asynchronous. Wait for our own before asking again, or we would find ourselves holding it.
    const previous = releasing.get(id)
    const done = (previous ? previous.then(request) : request()).catch(() => grant(false))
    claims.set(id, { granted, release, done })
    void granted.then(held => { if (!held && claims.get(id)?.granted === granted) claims.delete(id) })
    return granted
  }

  function unclaim(id: string) {
    const held = claims.get(id)
    if (!held) return
    claims.delete(id)
    releasing.set(id, held.done)
    held.release()
  }

  /** Runs once no editor holds the draft. */
  function whenFree(id: string, action: () => void) {
    void lockManager()?.request(lockPrefix + id, {}, action).catch(() => {})
  }

  return { claim, unclaim, whenFree, releaseAll: () => [...claims.keys()].forEach(unclaim) }
}

/**
 * One editor's save lifecycle. It lives outside React state so that storage writes and new IDs
 * happen only in event handlers, timers and request callbacks.
 */
function createEditor(scope: HouseholdBudgetScope) {
  let access: SharedBudgetAccess = 'loading'
  let problem: SharedBudgetProblem | null = null
  let saved: BudgetVersion | null = null // Newest server version seen.
  let base: BudgetVersion | null = null // What the unsaved changes started from.
  let document: BudgetDocument | null = null
  let editVersion = 0
  let dirty = false
  let attempt: HouseholdBudgetAttempt | null = null // Sent, or possibly sent, and unresolved.
  let inFlight = false
  let held = false
  let rejected = false
  let needsLatest = false
  let reloaded = false // The attempt came from storage, so only an explicit retry may send it.
  let draftId: string | null = null
  let storedVersion: string | null = null
  let storedAttempt = false // The stored envelope carries an attempt, so a reload would continue it.
  let durable = true
  let source: HouseholdBudgetDraft | null = null // Recovered draft this editor continues.
  let unstored: HouseholdBudgetDraft[] = [] // Drafts to review that storage refused.
  let generation = 0
  let stopped = false // The screen has gone. Late work from it is ignored.
  let asked = 0 // Requests made so far, and the newest of them to have worked.
  let worked = 0
  let latest = 0 // The newest read or save to have worked: an access check says nothing about how old the budget is.
  let unread: SharedBudgetProblem | null = null // Why the budget here may be old: a check or read failed, and nothing has settled it since.
  let unreadAt = 0 // The request that failed.
  let returns = 0 // Times the person has come back, and the last of them to have started a read.
  let returnRead = 0
  let returnedAt = -Infinity
  let timer: number | undefined
  let snapshot = opening
  const listeners = new Set<() => void>()
  const claims = createClaims()

  function emit() {
    if (access !== 'ready') {
      snapshot = { ...opening, access, problem }
    } else {
      const list = listHouseholdDrafts(browserStorage(), scope)
      // Where storage is behind, the copy in memory is the one to review.
      const memory = held && !durable
        ? [...unstored, { id: draftId!, versionId: storedVersion ?? draftId!, scope, base: base!, document: document!, attempt }]
        : unstored
      const stored = (list.kind === 'storage-error' ? [] : list.drafts)
        .filter(draft => !memory.some(newer => newer.id === draft.id))
      snapshot = {
        access, document, problem, revision: !dirty && base ? base.revision : null,
        save: held ? 'conflict' : inFlight ? 'saving' : attempt ? 'uncertain' : rejected ? 'rejected' : dirty ? 'unsaved' : 'saved',
        localOnly: (dirty && !durable) || unstored.length > 0,
        drafts: [...stored.filter(draft => held || (draft.id !== draftId && draft.id !== source?.id)), ...memory],
        heldDraftId: held ? draftId : null,
        draftsUnreadable: list.kind !== 'ok',
      }
    }
    listeners.forEach(listener => listener())
  }

  /** Frees the recovered draft's storage. Its lock is ours, and only the version we read is removed. */
  function releaseSource() {
    if (!source || removeOwnHouseholdDraft(browserStorage(), scope, source.id, source.versionId).kind !== 'ok') return
    claims.unclaim(source.id)
    source = null
  }

  function newDraftId() {
    const id = crypto.randomUUID()
    void claims.claim(id)
    return id
  }

  function currentDraft(): HouseholdBudgetDraft {
    draftId ??= newDraftId()
    return { id: draftId, versionId: crypto.randomUUID(), scope, base: base!, document: document!, attempt }
  }

  function persist(candidate = currentDraft()) {
    durable = storeHouseholdDraft(browserStorage(), candidate).kind === 'ok'
    if (durable) {
      storedVersion = candidate.versionId
      storedAttempt = candidate.attempt !== null
      releaseSource() // The new copy contains everything the recovered one had.
    }
    return durable
  }

  /** The unsaved work has reached the server. */
  function clearDraft() {
    dirty = false
    durable = true
    if (draftId && storedVersion) removeOwnHouseholdDraft(browserStorage(), scope, draftId, storedVersion)
    storedVersion = null
    storedAttempt = false
    releaseSource()
  }

  function adopt(version: BudgetVersion) {
    if (!base || version.revision !== base.revision || !document) {
      document = version.document
      editVersion++
    }
    base = version
  }

  function see(version: BudgetVersion) {
    if (!saved || version.revision > saved.revision) saved = version
  }

  function cancelTimer() {
    window.clearTimeout(timer)
    timer = undefined
  }

  function schedule() {
    cancelTimer()
    timer = window.setTimeout(() => void pump(), delay)
  }

  /** Stop saving this draft. It keeps its original base for review. */
  function hold() {
    held = true
    dirty = true
    attempt = null
    reloaded = false
    cancelTimer()
    persist()
  }

  /** Apply a newer saved version to a clean editor, or settle what it means for unsaved work. */
  function reconcile() {
    if (held || attempt || !saved || !base) return
    if (saved.revision > base.revision) {
      if (dirty) hold()
      else adopt(saved)
    } else if (dirty && !rejected) schedule()
  }

  function loseAccess() {
    // Keep memory-only work hidden in case the same membership is readable again.
    if (dirty && !durable && document) unstored = [...unstored, currentDraft()]
    generation++
    cancelTimer()
    access = 'unavailable'
    problem = unread = null
    saved = base = null
    document = null
    attempt = null
    source = null
    draftId = storedVersion = null
    dirty = inFlight = held = rejected = needsLatest = reloaded = storedAttempt = false
    durable = true
    claims.releaseAll()
    emit()
  }

  /** An answer that a newer request has overtaken says nothing about how things are now. */
  function failed(asking: number, kind: SharedBudgetProblem) {
    if (asking < worked) return
    mayBeOld(asking, kind)
  }

  function mayBeOld(asking: number, kind: SharedBudgetProblem) {
    problem = unread = kind
    unreadAt = Math.max(unreadAt, asking)
    emit()
  }

  /** The budget here was the server's latest when this was asked, which says nothing about a later request that failed. */
  function upToDate(asking: number) {
    worked = Math.max(worked, asking)
    latest = Math.max(latest, asking)
    if (asking > unreadAt) unread = null
    problem = unread
  }

  async function verify() {
    const started = generation
    const asking = ++asked
    const route = await getHouseholdBudgetRoute(scope.userId)
    if (started !== generation) return false
    if (route.kind === 'transport-error' || route.kind === 'invalid-data') {
      failed(asking, route.kind)
      return false
    }
    if (route.kind !== 'shared' || route.scope.householdId !== scope.householdId
      || route.scope.membershipId !== scope.membershipId || route.scope.adultId !== scope.adultId) {
      loseAccess()
      return false
    }
    worked = Math.max(worked, asking)
    // Unsaved work has its save to say how things are.
    problem = dirty ? null : unread
    return true
  }

  async function establishLatest(returning = false) {
    const started = generation
    const asking = ++asked
    const read = await readHouseholdBudget(scope)
    if (started !== generation) return false
    if (read.kind === 'unavailable') {
      loseAccess()
      return false
    }
    // A save sent since then gives its own answer. This may be that very save, which mustn't make an open form stale.
    if (returning && attempt) return false
    if (read.kind !== 'loaded') {
      if (asking > latest) mayBeOld(asking, read.kind)
      return false
    }
    upToDate(asking)
    needsLatest = false
    see(read.current)
    reconcile()
    emit()
    return true
  }

  /** The oldest unresolved attempt whose editor has gone, locked so that only this editor continues it. */
  async function claimUnresolved(started: number) {
    if (!lockManager()) return
    const attempts = () => {
      const list = listHouseholdDrafts(browserStorage(), scope)
      return list.kind === 'storage-error' ? [] : list.drafts.filter(draft => draft.attempt)
    }
    for (const candidate of attempts().sort((a, b) => a.base.revision - b.base.revision || a.id.localeCompare(b.id))) {
      const claimed = await claims.claim(candidate.id)
      if (started !== generation) return
      if (!claimed) continue
      // Another tab may have finished with it while we waited for the lock.
      const current = attempts().find(draft => draft.id === candidate.id && draft.versionId === candidate.versionId)
      if (current) return current
      claims.unclaim(candidate.id)
    }
  }

  async function load() {
    const started = ++generation
    access = 'loading'
    problem = unread = null
    emit()
    const read = await readHouseholdBudget(scope)
    if (started !== generation) return
    if (read.kind !== 'loaded') {
      access = read.kind === 'unavailable' ? 'unavailable' : 'error'
      problem = read.kind === 'unavailable' ? null : read.kind
      emit()
      return
    }
    // A lost response outlives its tab. Continue that draft, but send nothing until asked.
    const unresolved = await claimUnresolved(started)
    if (started !== generation) return

    access = 'ready'
    saved = read.current
    base = null
    adopt(read.current)
    if (unresolved) {
      source = unresolved
      base = unresolved.base
      document = unresolved.document
      attempt = unresolved.attempt
      draftId = newDraftId()
      dirty = reloaded = true
      editVersion++
    }
    emit()
  }

  async function send(sending: HouseholdBudgetAttempt, replay: boolean) {
    const started = generation
    const asking = ++asked
    // An older North's save is resent as it wrote it, and compared as it opens here. Storage and `pump` only hold ones that decode.
    const sent = decodeBudgetDocument(sending.document)!
    inFlight = true
    emit()
    const result = await submitHouseholdBudget(scope, sending)
    if (started !== generation) return
    inFlight = false

    if (result.kind === 'unavailable') return loseAccess()
    if (result.kind !== 'uncertain') worked = Math.max(worked, asking)
    if (result.kind === 'uncertain') {
      problem = result.reason
    } else if (result.kind === 'invalid-data') {
      attempt = null
      reloaded = false
      rejected = same(document!, sent)
      persist()
      if (!rejected) schedule()
    } else if (result.kind === 'conflict') {
      needsLatest = true
      hold()
    } else {
      upToDate(asking)
      attempt = null
      reloaded = false
      // A replayed receipt can be older than the budget now, so read before going further.
      needsLatest = replay
      const acknowledged = { revision: result.revision, document: sent }
      see(acknowledged)
      base = acknowledged
      if (same(document!, sent)) clearDraft()
      else persist()
      if (!replay) reconcile()
    }
    emit()
    if (needsLatest) await establishLatest()
  }

  async function pump() {
    cancelTimer()
    if (access !== 'ready' || inFlight || attempt) return
    if (needsLatest) {
      await establishLatest()
      return
    }
    if (held || rejected || !dirty) return
    // Other tabs must see this editor as live before they can see its attempt.
    if (draftId && lockManager()) {
      const started = generation
      await claims.claim(draftId)
      if (started !== generation || inFlight || attempt || needsLatest || held || rejected || !dirty) return
    }
    const next = { baseRevision: base!.revision, requestId: crypto.randomUUID(), document: document! }
    // Nothing is sent until the exact attempt is stored.
    if (!persist({ ...currentDraft(), attempt: next })) return emit()
    attempt = next
    await send(next, false)
  }

  /** Replays the unresolved attempt, once the latest edit is safely stored. */
  async function resend() {
    if (!durable && !persist()) return emit()
    await send(attempt!, true)
  }

  /**
   * One return reads once: its first check to answer reads for them all, unless something has failed since. No read waits for another,
   * as one may never answer, and a late one can't take the budget back because `see` keeps the newest.
   */
  async function resume(returned: number) {
    if (access !== 'ready' || !(await verify()) || inFlight) return
    // A hold, a rejection and an unresolved attempt are all dirty too.
    if (!dirty) {
      if (returned <= returnRead && !unread) return emit()
      returnRead = returned
      await establishLatest(true)
      return
    }
    if (!attempt) await pump()
    else if (!reloaded) await resend()
    emit()
  }

  async function retry() {
    if (access === 'error') return load()
    if (access === 'unavailable') {
      if (await verify()) await load()
      return
    }
    if (access !== 'ready') return
    unstored = unstored.filter(draft => storeHouseholdDraft(browserStorage(), draft).kind !== 'ok')
    if (dirty && !durable) persist()
    emit()
    if (inFlight || !(await verify()) || inFlight) return
    if (needsLatest || unread && !dirty) await establishLatest()
    else if (attempt) await resend()
    else await pump()
    emit()
  }

  async function refresh() {
    if (access !== 'ready') return retry()
    if (await verify()) await establishLatest()
  }

  /** The server's budget, read for leaving the current work behind. Null when it can't be had right now. */
  async function readToSwitch(): Promise<BudgetVersion | null> {
    if (access !== 'ready' || inFlight || !(await verify())) return null
    const started = generation
    const read = await readHouseholdBudget(scope)
    if (started !== generation || inFlight) return null
    if (read.kind === 'unavailable') {
      loseAccess()
      return null
    }
    if (read.kind !== 'loaded') {
      problem = read.kind
      emit()
      return null
    }
    return read.current
  }

  /** Drop what the editor holds and show the saved budget. The caller has dealt with the drafts. */
  function showLatest(version: BudgetVersion) {
    cancelTimer()
    // A held draft keeps its ID, so this editor needs a new one.
    claims.releaseAll()
    draftId = storedVersion = null
    source = null
    attempt = null
    dirty = held = rejected = needsLatest = reloaded = storedAttempt = false
    durable = true
    problem = unread = null
    if (!saved || version.revision >= saved.revision) saved = version
    // Always replace the document: an unsent draft can share the saved revision.
    base = saved
    document = saved.document
    editVersion++
    emit()
  }

  async function openLatest(): Promise<OpenLatestResult> {
    const current = await readToSwitch()
    // A save can start as the read answers. Dropping it here would show the budget from before it.
    if (!current || inFlight) return 'failed'
    // The set-aside draft is for review only, so it must be stored without its attempt.
    if (dirty && (attempt || storedAttempt || source || !durable)) {
      const kept = { ...currentDraft(), attempt: null }
      const stored = persist(kept)
      // An older copy with an attempt would be continued after a reload, over newer work. Stay on this draft.
      if (source?.attempt || (!stored && storedAttempt)) {
        emit()
        return 'not-stored'
      }
      if (!stored) unstored = [...unstored, kept]
    }
    showLatest(current)
    return 'opened'
  }

  /** Removes a draft this editor doesn't own: now if nothing holds it, otherwise once its owner has gone. */
  async function removeDraft(id: string, versionId: string) {
    const remove = () => removeOwnHouseholdDraft(browserStorage(), scope, id, versionId)
    if (await claims.claim(id)) {
      const removed = remove().kind === 'ok'
      claims.unclaim(id)
      return removed
    }
    // Hide it now. Its payload is still the owner's.
    if (discardHouseholdDraft(browserStorage(), scope, id, versionId).kind !== 'ok') return false
    claims.whenFree(id, remove)
    return true
  }

  /** The person's explicit choice. Discarding the draft on screen also opens the latest budget. */
  async function discardDraft(id: string, versionId: string): Promise<boolean> {
    if (access !== 'ready') return false
    if (held && id === draftId) {
      const current = await readToSwitch()
      if (!current || !held || draftId !== id) return false
      // Both stored copies of this work: under this editor's ID, and the one it was recovered from.
      for (const copy of [storedVersion && { id, versionId: storedVersion }, source]) {
        if (copy && removeOwnHouseholdDraft(browserStorage(), scope, copy.id, copy.versionId).kind !== 'ok') return false
      }
      showLatest(current)
      return true
    }
    if (id === draftId) return false
    const inMemory = unstored.some(draft => draft.id === id && draft.versionId === versionId)
    const list = listHouseholdDrafts(browserStorage(), scope)
    // A memory-only draft supersedes any older copy stored under its ID, which would otherwise reappear.
    const copies = list.kind === 'storage-error' ? [] : list.drafts.filter(draft => draft.id === id && (inMemory || draft.versionId === versionId))
    for (const copy of copies) if (!(await removeDraft(id, copy.versionId))) return false
    // The draft this one was recovered from can be discarded while the newer copy is held.
    if (source?.id === id) source = null
    unstored = unstored.filter(draft => draft.id !== id || draft.versionId !== versionId)
    emit()
    return true
  }

  function setDocument(update: SetStateAction<BudgetDocument>) {
    if (stopped || access !== 'ready' || !document) return
    const next = foldMainBalance(typeof update === 'function' ? update(document) : update)
    // A new but equal document is no edit: it must not make open forms stale.
    if (next === document || same(next, document)) return
    document = next
    editVersion++
    dirty = true
    rejected = false
    persist() // Straight away, so a reload inside the debounce keeps this edit.
    if (!held && !attempt) schedule()
    emit()
  }

  function captureEditBase(): EditBase | null {
    return access === 'ready' && document ? { document, revision: base!.revision, editVersion } : null
  }

  function applyFromBase(captured: EditBase, update: SetStateAction<BudgetDocument>): ApplyResult {
    if (stopped || access !== 'ready') return { kind: 'unavailable' }
    // An unchanged edit version means the same document, even if our own save has since advanced the revision.
    if (captured.editVersion === editVersion && (held || saved!.revision === base!.revision)) {
      setDocument(update)
      return held ? { kind: 'held', draftId: draftId!, conflict: true } : { kind: 'applied' }
    }
    const next = foldMainBalance(typeof update === 'function' ? update(captured.document) : update)
    if (next === captured.document || same(next, captured.document)) return { kind: 'applied' }
    const existing = snapshot.drafts.find(draft => !draft.attempt && draft.base.revision === captured.revision
      && same(draft.base.document, captured.document) && same(draft.document, next))
    const kept = (id: string): ApplyResult => ({ kind: 'held', draftId: id, ...held ? { conflict: true as const } : {} })
    if (existing) return kept(existing.id)
    const proposal: HouseholdBudgetDraft = {
      id: crypto.randomUUID(), versionId: crypto.randomUUID(), scope,
      base: { revision: captured.revision, document: captured.document }, document: next, attempt: null,
    }
    if (storeHouseholdDraft(browserStorage(), proposal).kind !== 'ok') unstored = [...unstored, proposal]
    emit()
    return kept(proposal.id)
  }

  /** Read-only: reviewing a draft never writes or sends it. */
  function reviewDraft(id: string): HouseholdBudgetDraft | null {
    return snapshot.drafts.find(draft => draft.id === id) ?? null
  }

  const onResume = () => {
    if (window.document.visibilityState === 'hidden') {
      returnedAt = -Infinity // They have left, so whatever comes next is another return.
      return
    }
    if (Math.abs(Date.now() - returnedAt) >= oneReturn) {
      returns++
      returnedAt = Date.now()
    }
    void resume(returns)
  }

  function start() {
    stopped = false
    window.addEventListener('online', onResume)
    window.addEventListener('focus', onResume)
    window.document.addEventListener('visibilitychange', onResume)
    // Restarting a live editor must not reload over its unsaved work.
    if (access !== 'ready') void load()
    else {
      if (source) {
        const recovered = source
        void claims.claim(recovered.id).then(held => { if (!held && source === recovered) source = null })
      }
      if (draftId) {
        const own = draftId
        // Another tab took our draft over while we were stopped. Leave it that one and use a new ID.
        void claims.claim(own).then(held => { if (!held && lockManager() && draftId === own) draftId = storedVersion = null })
      }
      if (dirty) schedule()
    }
    return () => {
      stopped = true
      generation++
      inFlight = false
      cancelTimer()
      claims.releaseAll()
      window.removeEventListener('online', onResume)
      window.removeEventListener('focus', onResume)
      window.document.removeEventListener('visibilitychange', onResume)
    }
  }

  return {
    start,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    getSnapshot: () => snapshot,
    actions: { setDocument, captureEditBase, applyFromBase, refresh, retry, reviewDraft, openLatest, discardDraft },
  }
}

/** The shared household editor for one membership. A different scope gets a new editor. */
export function useSharedHouseholdBudget(scope: HouseholdBudgetScope) {
  const key = JSON.stringify([scope.userId, scope.householdId, scope.membershipId, scope.adultId])
  const [current, setCurrent] = useState(() => ({ key, editor: createEditor(scope) }))
  if (current.key !== key) setCurrent({ key, editor: createEditor(scope) })
  const { editor } = current
  useEffect(() => editor.start(), [editor])
  const state = useSyncExternalStore(editor.subscribe, editor.getSnapshot)
  return { ...state, ...editor.actions }
}
