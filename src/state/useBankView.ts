import { useCallback, useEffect, useMemo, useRef, useState, type SetStateAction } from 'react'
import { NO_ACCOUNT_DATA } from '../domain/accountData'
import { FRESH_MS, stalePots } from '../domain/bankMakes'
import { applyBank, keepBankRecords, withoutBank } from '../domain/bankRecords'
import type { BudgetDocument } from '../domain/budgetDocument'
import { localDate } from '../domain/cardTracker'
import { keepPayday } from '../domain/paydayMoves'
import { connectable } from '../domain/providers'
import { readAccountRows, refresh as askBank, type AccountRows, type RefreshOutcome, type SourceRef } from './accountsApi'
import type { Bank, BankUpdate } from './bank'
import { watchBank } from './bankSignal'
import { accountDataFor, feeding, lastGoodFor, refreshable, withoutLinks } from './bankRows'
import type { HouseholdBudgetScope } from './householdBudgetApi'
import type { HouseholdBudgetDraft } from './householdBudgetDraft'
import { forgetKeptRows, keepRows, readKeptRows } from './keptAccountRows'
import type { ApplyResult, EditBase, useSharedHouseholdBudget } from './useSharedHouseholdBudget'

type Update = SetStateAction<BudgetDocument>
type Outcomes = Record<string, RefreshOutcome>

const systemClock = () => new Date()
/** Coming back fires focus, visibilitychange and online, close together and in any order. */
const ONE_RETURN_MS = 1000
/** Someone else's refresh is under way: how long to leave it before looking, and how many times to look. */
const LOOK_AGAIN_MS = 4000
const MOST_LOOKS = 3
/** One move can bring several messages. After the first is read for, the rest are read for together. */
const BURST_MS = 1000
/** How long before what North has is too old to ask for money on (`FRESH_MS`) it's looked at again: time for a refresh to finish. */
const AHEAD_MS = 2 * 60_000

const NO_OUTCOMES: Outcomes = {}
type View = { key: string; rows: AccountRows | null; firstFailed: boolean; refresh: Bank['refresh']; outcomes: Outcomes; at: Date }
/** `readFor` is the revision last read for. `turn` moves on when what was read is dropped, so late answers are too. `renewedAt` is when the bank was last asked just before the hour. */
type Book = { key: string; rows: AccountRows | null; asked: number; applied: number; readFor: number | null; updating: Promise<BankUpdate> | null; turn: number; alive: boolean; returnedAt: number; renewing: boolean; renewedAt: number }
const unread = { rows: null, asked: 0, applied: 0, readFor: null, updating: null } satisfies Partial<Book>

const nextMidnight = (time: Date) => new Date(time.getFullYear(), time.getMonth(), time.getDate() + 1)
function withBank(document: BudgetDocument, rows: AccountRows | null, today: string, data = rows ? accountDataFor(rows, document) : NO_ACCOUNT_DATA): BudgetDocument {
  return rows ? keepPayday(applyBank(document, data, today), data, rows, today) : document
}

/** A draft and the budget it started from, with the bank applied. An unresolved save stays exactly as it was sent. */
const draftWithBank = (draft: HouseholdBudgetDraft, apply: (document: BudgetDocument) => BudgetDocument): HouseholdBudgetDraft =>
  ({ ...draft, document: apply(draft.document), base: { ...draft.base, document: apply(draft.base.document) } })

/**
 * The bank over the shared household editor, outside `useSurpriseView`, so it adds to what this adult may see. The editor
 * keeps the saved budget only. Everything handed on from here has the bank's balances and moves in it, and every edit is
 * saved without them. New rows change what is on screen and never the editor, so an open form can still save.
 *
 * Rows are read when the budget first arrives, when North comes back to the front and after each save, and the bank is
 * asked for a refresh on the first two. They are also read, and the bank not asked, when the server says a refresh has
 * changed them, and shortly before they're an hour old on a page someone can see: a refresh that found nothing new says
 * nothing, so they may only need reading, and the bank is asked if not. The last rows read are kept on the device. On one that has none, the budget is
 * held back until they have been read once, because until then North can't tell which pots follow the bank. Once they
 * have, even to say that nothing is linked, a read that fails holds nothing back.
 *
 * In a build that offers no bank it reads nothing and hands the editor straight on.
 */
export function useBankView<S extends ReturnType<typeof useSharedHouseholdBudget>>(
  state: S, scope: HouseholdBudgetScope, now: () => Date = systemClock,
): { state: S; bank: Bank | null } {
  const on = connectable(import.meta.env.VITE_ACCOUNT_PROVIDERS as string | undefined).length > 0
  const { userId, householdId, membershipId, adultId } = scope
  const key = JSON.stringify([userId, householdId, membershipId, adultId])
  const own = useMemo<HouseholdBudgetScope>(() => ({ userId, householdId, membershipId, adultId }), [userId, householdId, membershipId, adultId])
  const { access, save, document: inner, drafts: innerDrafts, setDocument: innerSet, captureEditBase: innerCapture, applyFromBase: innerApply, reviewDraft: innerReview } = state

  /** What is drawn from. `at` is when the day was last looked at. */
  const opening = (): View => ({ key, rows: on ? readKeptRows(own) : null, firstFailed: false, refresh: 'idle', outcomes: {}, at: now() })
  const [view, setView] = useState(opening)
  const current = view.key === key ? view : null
  const rows = current?.rows ?? null
  const today = localDate(view.at)

  /** The same rows for edits, which happen between draws, and the bookkeeping of reads. Only touched outside rendering. */
  const book = useRef<Book>({ ...unread, key, rows: view.rows, turn: 0, alive: false, returnedAt: -Infinity, renewing: false, renewedAt: -Infinity })
  const [bases] = useState(() => new WeakMap<EditBase, { rows: AccountRows | null; today: string; document?: BudgetDocument }>())

  const load = useCallback(async (): Promise<boolean> => {
    const reads = book.current, { turn } = reads, asking = ++reads.asked
    const read = await readAccountRows(own)
    if (!reads.alive || reads.turn !== turn) return false
    // An answer overtaken by a newer one says nothing about how things are now.
    if (asking < reads.applied) return true
    if (read.kind === 'failed') {
      if (!reads.rows) setView(before => ({ ...before, firstFailed: true }))
      return false
    }
    const { connections, accounts, pots, readings, moves, stopped, transfers } = read
    reads.applied = asking
    reads.rows = { connections, accounts, pots, readings, moves, ...stopped ? { stopped } : {}, ...transfers ? { transfers } : {} }
    keepRows(own, reads.rows)
    const next = reads.rows, at = now()
    setView(before => ({ ...before, rows: next, firstFailed: false, at }))
    return true
  }, [own, now])

  const update = useCallback((): Promise<BankUpdate> => {
    const reads = book.current, { turn } = reads
    if (reads.updating) return reads.updating
    const gone = () => !reads.alive || reads.turn !== turn
    const run = async (): Promise<BankUpdate> => {
      let read = await load()
      if (gone()) return 'failed'
      const before = reads.rows
      const asked = before ? refreshable(before, own.membershipId) : []
      let outcomes: Outcomes = {}
      if (before && asked.length) {
        const answer = await askBank(own)
        if (gone()) return 'failed'
        if (answer.kind === 'done') outcomes = Object.fromEntries(answer.outcomes.map(row => [row.connectionId, row.outcome]))
        setView(shown => ({ ...shown, outcomes }))
        read = await load()
        const lastGood = (from: AccountRows | null, id: string) => from?.connections.find(row => row.id === id)?.lastGoodUpdateAt
        /** Refreshed since this was asked, by this request or by whichever was already running. */
        const isFresh = (id: string) => outcomes[id] === 'good' || outcomes[id] === 'busy' && lastGood(reads.rows, id) !== lastGood(before, id)
        for (let look = 0; look < MOST_LOOKS && !gone() && asked.some(({ id }) => outcomes[id] === 'busy' && !isFresh(id)); look += 1) {
          await new Promise(resolve => { setTimeout(resolve, LOOK_AGAIN_MS) })
          if (!gone()) read = await load()
        }
        if (gone()) return 'failed'
        // One that feeds nothing linked, such as a sign-in still waiting for approval, changes no figure.
        const budget = innerCapture()?.document, matters = budget && feeding(reads.rows!, budget)
        if (asked.some(({ id }) => (!matters || matters.has(id)) && !isFresh(id))) read = false
      } else if (before?.stopped) read = false
      return read ? 'good' : 'failed'
    }
    setView(before => ({ ...before, refresh: 'running', firstFailed: false }))
    const updating = run().then(result => {
      if (reads.updating === updating) reads.updating = null
      if (!gone()) setView(before => ({ ...before, refresh: result === 'good' ? 'idle' : 'failed' }))
      return result
    })
    reads.updating = updating
    return updating
  }, [own, load, innerCapture])

  // Another adult or household starts again, from its own copy.
  useEffect(() => {
    if (!on) return
    const reads = book.current
    if (reads.key !== key) {
      const kept = readKeptRows(own)
      Object.assign(reads, unread, { key, rows: kept, turn: reads.turn + 1 })
      setView({ key, rows: kept, firstFailed: false, refresh: 'idle', outcomes: {}, at: now() })
    }
    reads.alive = true
    const onReturn = () => {
      if (window.document.visibilityState === 'hidden') {
        reads.returnedAt = -Infinity // They have left, so whatever comes next is another return.
        return
      }
      if (Math.abs(Date.now() - reads.returnedAt) < ONE_RETURN_MS) return
      reads.returnedAt = Date.now()
      const at = now()
      setView(before => ({ ...before, at }))
      // Before the first budget there is nothing to read them for.
      if (reads.readFor !== null) void update()
    }
    window.addEventListener('online', onReturn)
    window.addEventListener('focus', onReturn)
    window.document.addEventListener('visibilitychange', onReturn)
    return () => {
      reads.alive = false
      window.removeEventListener('online', onReturn)
      window.removeEventListener('focus', onReturn)
      window.document.removeEventListener('visibilitychange', onReturn)
    }
  }, [on, key, own, now, update])

  // Access has ended: nothing of the household's stays here, and an answer on its way is dropped.
  useEffect(() => {
    if (!on || access !== 'unavailable') return
    const reads = book.current
    forgetKeptRows()
    Object.assign(reads, unread, { turn: reads.turn + 1 })
    // eslint-disable-next-line react-hooks/set-state-in-effect -- what was read is dropped with the access to it
    setView(before => ({ ...before, rows: null, firstFailed: false, refresh: 'idle', outcomes: {} }))
  }, [on, access])

  // A refresh has changed what the bank shows. Only read: asking the bank from here would bring another message.
  const isOpen = access !== 'unavailable'
  useEffect(() => {
    if (!on || !isOpen) return
    const reads = book.current
    let isReading = false, isWanted = false, isStopped = false, timer: number | undefined
    const onChange = () => {
      // The first budget reads them anyway.
      if (reads.readFor === null || isStopped) return
      isWanted = isReading
      if (isReading) return
      isReading = true
      void load().then(() => {
        if (!isStopped) timer = window.setTimeout(() => { isReading = false; if (isWanted) onChange() }, BURST_MS)
      })
    }
    const stop = watchBank(own, onChange)
    return () => {
      isStopped = true
      window.clearTimeout(timer)
      stop()
    }
  }, [on, isOpen, own, load])

  // The first budget, then each one saved since, by either adult: a tick or an upload can go with a move just made.
  useEffect(() => {
    const reads = book.current
    if (!on || !inner || reads.key !== key || reads.readFor !== null && save !== 'saved') return
    const revision = innerCapture()?.revision
    if (revision === undefined || reads.readFor === revision) return
    const isFirst = reads.readFor === null
    reads.readFor = revision
    void (isFirst ? update() : load())
  }, [on, key, inner, save, innerCapture, update, load])

  // A new day changes what the bank's moves count towards, with nothing read.
  useEffect(() => {
    if (!on) return
    const time = now()
    const timer = window.setTimeout(() => {
      const at = now()
      setView(before => ({ ...before, at }))
    }, nextMidnight(time).getTime() - time.getTime())
    return () => window.clearTimeout(timer)
  }, [on, view.at, now])

  const data = useMemo(() => rows && inner ? accountDataFor(rows, inner) : NO_ACCOUNT_DATA, [rows, inner])
  const document = useMemo(() => rows && inner ? withBank(inner, rows, today, data) : null, [rows, inner, data, today])
  const drafts = useMemo(() => innerDrafts.map(draft => draftWithBank(draft, budget => withBank(budget, rows, today))), [innerDrafts, rows, today])

  // An hour after the bank was read, North stops asking for money. Just before then it looks again, once.
  useEffect(() => {
    if (!on || !rows || !inner || !document) return
    const reads = book.current
    const endsOf = (from: AccountRows) => stalePots(document, data, potId => lastGoodFor(from, inner, potId), adultId, now().getTime()).until
    const until = endsOf(rows)
    if (until === undefined) return
    const renew = async () => {
      // Coming back to a hidden page asks by itself.
      if (window.document.visibilityState === 'hidden' || reads.renewing) return
      const { turn } = reads
      reads.renewing = true
      try {
        await load()
        const ends = reads.alive && reads.turn === turn && reads.rows ? endsOf(reads.rows) : undefined
        if (ends === undefined || ends - now().getTime() > AHEAD_MS) return
        reads.renewedAt = now().getTime()
        await update()
      } finally { reads.renewing = false }
    }
    // Never sooner than an hour's worth after the last time, so a bank that fails, or a clock that's wrong, can't start a loop.
    const timer = window.setTimeout(() => { void renew() }, Math.max(0, Math.max(until, reads.renewedAt + FRESH_MS) - AHEAD_MS - now().getTime()))
    return () => window.clearTimeout(timer)
  }, [on, rows, inner, document, data, adultId, now, load, update])

  const edits = useMemo(() => {
    /** The bank as it is at the moment of an edit. */
    const bankNow = () => ({ rows: book.current.key === key ? book.current.rows : null, today: localDate(now()) })
    const apply = (budget: BudgetDocument) => { const at = bankNow(); return withBank(budget, at.rows, at.today) }
    /** Runs on the budget as it's saved: the edit sees it with the bank applied, and the result has none of the bank's records. */
    const onSaved = (change: Update) => (saved: BudgetDocument): BudgetDocument => {
      const applied = apply(saved), edited = typeof change === 'function' ? change(applied) : change
      return edited === applied ? saved : withoutBank(saved, edited)
    }
    return {
      setDocument: (change: Update) => innerSet(onSaved(change)),
      /** Worked out from the saved budget, so nothing the bank adds is there twice. */
      keep: (by: string, links: readonly SourceRef[]): boolean => {
        const saved = innerCapture()?.document, at = bankNow()
        const kept = saved && (at.rows ? keepBankRecords(saved, accountDataFor(at.rows, saved), accountDataFor(withoutLinks(at.rows, links), saved), by, now()) : saved)
        if (!kept) return false
        innerSet(kept)
        return true
      },
      /** The editor's own base, never a copy: the views inside this one know it by identity. */
      captureEditBase: (): EditBase | null => {
        const base = innerCapture()
        if (base) bases.set(base, bankNow())
        return base
      },
      applyFromBase: (base: EditBase, change: Update): ApplyResult => innerApply(base, onSaved(change)),
      reviewDraft: (id: string): HouseholdBudgetDraft | null => {
        const draft = innerReview(id)
        return draft && draftWithBank(draft, apply)
      },
      appliedBase: (base: EditBase): BudgetDocument => {
        const opened = bases.get(base)
        return opened ? opened.document ??= withBank(base.document, opened.rows, opened.today) : apply(base.document)
      },
    }
  }, [key, now, bases, innerSet, innerCapture, innerApply, innerReview])

  const refresh = current?.refresh ?? 'idle', outcomes = current?.outcomes ?? NO_OUTCOMES, firstFailed = !!current?.firstFailed
  const { appliedBase, keep } = edits
  const bank = useMemo((): Bank | null => on ? {
    rows, data, ...rows ? {} : { first: firstFailed ? 'failed' : 'waiting' }, refresh, outcomes,
    lastGoodAt: potId => rows && inner ? lastGoodFor(rows, inner, potId) : undefined,
    update, reload: load, keep, appliedBase,
  } : null, [on, rows, data, firstFailed, refresh, outcomes, inner, update, load, keep, appliedBase])

  if (!on) return { state, bank: null }
  const { setDocument, captureEditBase, applyFromBase, reviewDraft } = edits
  return { state: { ...state, document, drafts, setDocument, captureEditBase, applyFromBase, reviewDraft }, bank }
}
