import { useCallback, useEffect, useMemo, useRef, useState, type SetStateAction } from 'react'
import { decodeBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import type { CardTransaction } from '../domain/cardTracker'
import { hiddenIds, maskDocument, myMark, nextReveal, restoreDocument, SURPRISE_LABEL, type SurpriseMarks } from '../domain/surprises'
import type { HouseholdBudgetScope } from './householdBudgetApi'
import type { HouseholdBudgetDraft } from './householdBudgetDraft'
import type { Surprises } from './surprises'
import { markSurprise, readSurprises, revealSurprise, setSurpriseDay, type SurpriseChange } from './surprisesApi'
import type { ApplyResult, EditBase, useSharedHouseholdBudget } from './useSharedHouseholdBudget'

type Update = SetStateAction<BudgetDocument>
type Hide = (document: BudgetDocument) => BudgetDocument

const systemClock = () => new Date()
/** Coming back fires focus, visibilitychange and online, close together and in any order. */
const oneReturn = 1000
/** A browser timer can't run longer than this, about 24.8 days. A reveal further off is waited for in stretches. */
const longestTimer = 2 ** 31 - 1

const transactionIds = (document: BudgetDocument | undefined) => new Set((document?.card?.transactions ?? []).map(row => row.id))
const readsAsHidden = (row: CardTransaction) => row.description === SURPRISE_LABEL && row.merchant === SURPRISE_LABEL

/**
 * The last check before a save. An edit can carry rows from a budget shown earlier, when more was hidden than now.
 * Any row still reading as a hidden one is saved as the real budget has it, or not at all if the real budget has no such row.
 */
function withoutHiddenWording(real: BudgetDocument, edited: BudgetDocument): BudgetDocument {
  if (!edited.card?.transactions.some(readsAsHidden)) return edited
  const realRows = new Map((real.card?.transactions ?? []).map(row => [row.id, row]))
  const transactions = edited.card.transactions.flatMap(row => {
    if (!readsAsHidden(row)) return [row]
    const realRow = realRows.get(row.id)
    return !realRow ? [] : readsAsHidden(realRow) ? [row] : [realRow]
  })
  return { ...edited, card: { ...edited.card, transactions } }
}

function decodeSent(value: unknown): BudgetDocument | null {
  try { return decodeBudgetDocument(value) } catch { return null }
}

/** A draft for review: its budget, the budget it started from and any save still unresolved, each with surprises hidden. */
function hideDraft(draft: HouseholdBudgetDraft, hide: Hide): HouseholdBudgetDraft {
  const document = hide(draft.document)
  const base = hide(draft.base.document)
  const sent = draft.attempt && decodeSent(draft.attempt.document)
  // A save that can't be read here is shown as the draft's own budget.
  const sentHidden = sent ? hide(sent) : document
  const attempt = !draft.attempt || sentHidden === sent ? draft.attempt : { ...draft.attempt, document: sentHidden }
  if (document === draft.document && base === draft.base.document && attempt === draft.attempt) return draft
  return { ...draft, document, base: { ...draft.base, document: base }, attempt }
}

/**
 * Surprises over the shared household editor. The editor keeps real budgets only. Everything handed on from here has
 * the purchases hidden from the signed-in adult relabelled: the budget, each draft and the base a form captures. Every
 * edit runs on that hidden budget, and what is saved has each hidden purchase as the real budget holds it.
 *
 * Marks are read when the budget first arrives, when North comes back to the front, after each change to a mark, and
 * whenever the budget holds someone else's purchase the last read hadn't seen. Until that read answers, such a
 * purchase is hidden, and so is every purchase that isn't the signed-in adult's while marks can't be read. The budget
 * itself is held back until the marks have answered once.
 */
export function useSurpriseView<S extends ReturnType<typeof useSharedHouseholdBudget>>(
  state: S, scope: HouseholdBudgetScope, now: () => Date = systemClock,
): { state: S; surprises: Surprises } {
  const { userId, householdId, membershipId, adultId: me } = scope
  const key = JSON.stringify([userId, householdId, membershipId, me])
  const own = useMemo<HouseholdBudgetScope>(() => ({ userId, householdId, membershipId, adultId: me }), [userId, householdId, membershipId, me])
  const { document: real, setDocument: innerSet, captureEditBase: innerCapture, applyFromBase: innerApply, reviewDraft: innerReview } = state

  /** What is drawn from: the marks, and the time they were last compared with. */
  const [view, setView] = useState(() => ({ key, marks: null as SurpriseMarks, at: now(), settled: false }))
  const marks = view.key === key ? view.marks : null
  const settled = view.key === key && view.settled
  const at = view.at

  /** The same marks for edits, which happen between draws, and the bookkeeping of reads. Only touched outside rendering. */
  const book = useRef({ key, marks: null as SurpriseMarks, asked: 0, applied: 0, readFor: null as BudgetDocument | null, returnedAt: -Infinity, alive: false })
  const [bases] = useState(() => new WeakMap<EditBase, EditBase>())

  const readMarks = useCallback(async () => {
    const reads = book.current
    if (reads.key !== key) return
    const document = innerCapture()?.document
    if (!document) return
    const asking = ++reads.asked
    reads.readFor = document
    // Taken before asking: a purchase that arrives while the answer is on its way stays hidden until the next one.
    const seenIds = transactionIds(document)
    const read = await readSurprises(own)
    // An answer overtaken by a newer one says nothing about how things are now.
    if (book.current !== reads || !reads.alive || asking < reads.applied) return
    reads.applied = asking
    reads.marks = read.kind === 'loaded' ? { marks: read.marks, seenIds } : null
    setView({ key, marks: reads.marks, at: now(), settled: true })
  }, [key, own, innerCapture, now])

  useEffect(() => {
    if (book.current.key !== key) book.current = { key, marks: null, asked: 0, applied: 0, readFor: null, returnedAt: -Infinity, alive: false }
    const reads = book.current
    reads.alive = true
    const onReturn = () => {
      if (window.document.visibilityState === 'hidden') {
        reads.returnedAt = -Infinity // They have left, so whatever comes next is another return.
        return
      }
      if (Math.abs(Date.now() - reads.returnedAt) < oneReturn) return
      reads.returnedAt = Date.now()
      void readMarks()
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
  }, [key, readMarks])

  // The first budget, and any budget holding someone else's purchase the marks haven't been read for. One read per budget, so a failed read isn't repeated in a loop.
  useEffect(() => {
    if (!real || book.current.key !== key || book.current.readFor === real) return
    const unseen = !marks || (real.card?.transactions ?? []).some(row => row.kind !== 'payment' && row.personId !== me && !marks.seenIds.has(row.id))
    if (unseen) void readMarks()
  }, [real, marks, me, key, readMarks])

  // A reveal time shows its purchase when it comes, with nothing read.
  useEffect(() => {
    const next = nextReveal(marks, now())
    if (!next) return
    const timer = window.setTimeout(() => {
      const time = now()
      setView(current => ({ ...current, at: time }))
    }, Math.min(next.getTime() - now().getTime(), longestTimer))
    return () => window.clearTimeout(timer)
  }, [marks, at, now])

  const hidden = useMemo(() => real ? hiddenIds(real, marks, me, at) : new Set<string>(), [real, marks, me, at])
  const document = useMemo(() => real && settled ? maskDocument(real, hidden) : null, [real, settled, hidden])
  const drafts = useMemo(() => {
    const hide: Hide = budget => maskDocument(budget, hiddenIds(budget, marks, me, at))
    return state.drafts.map(draft => hideDraft(draft, hide))
  }, [state.drafts, marks, me, at])

  const edits = useMemo(() => {
    /** The marks as they are at the moment of an edit. */
    const marksNow = () => book.current.key === key ? book.current.marks : null
    const hide: Hide = budget => maskDocument(budget, hiddenIds(budget, marksNow(), me, now()))
    /** Runs on the editor's real budget: the edit sees it hidden, and the result has every hidden purchase back as it was. One hidden set serves both. */
    const onReal = (update: Update) => (budget: BudgetDocument): BudgetDocument => {
      const hiddenNow = hiddenIds(budget, marksNow(), me, now())
      const edited = typeof update === 'function' ? update(maskDocument(budget, hiddenNow)) : update
      return withoutHiddenWording(budget, restoreDocument(budget, edited, hiddenNow))
    }
    return {
      setDocument: (update: Update) => innerSet(onReal(update)),
      captureEditBase: (): EditBase | null => {
        const realBase = innerCapture()
        if (!realBase) return null
        const handed = { ...realBase, document: hide(realBase.document) }
        bases.set(handed, realBase)
        return handed
      },
      applyFromBase: (base: EditBase, update: Update): ApplyResult => {
        const realBase = bases.get(base)
        return realBase ? innerApply(realBase, onReal(update)) : { kind: 'unavailable' }
      },
      reviewDraft: (id: string): HouseholdBudgetDraft | null => {
        const draft = innerReview(id)
        return draft && hideDraft(draft, hide)
      },
    }
  }, [key, me, now, bases, innerSet, innerCapture, innerApply, innerReview])

  const surprises = useMemo<Surprises>(() => {
    /** The marks are read again whatever the answer, so the screen shows what the household now holds. */
    const then = async (change: Promise<SurpriseChange>) => {
      const result = await change
      await readMarks()
      return result
    }
    return {
      hidden,
      markOf: transactionId => myMark(marks, transactionId, me),
      canMark: transaction => transaction.kind !== 'payment' && transaction.personId === me,
      mark: (transactionId, revealOn) => then(markSurprise(own, transactionId, revealOn)),
      setDay: (transactionId, revealOn) => then(setSurpriseDay(own, transactionId, revealOn)),
      reveal: transactionId => then(revealSurprise(own, transactionId)),
    }
  }, [hidden, marks, me, own, readMarks])

  return { state: { ...state, document, drafts, ...edits } as S, surprises }
}
