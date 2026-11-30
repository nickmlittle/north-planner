import type { BudgetDocument } from './budgetDocument'
import { amexPotKnown } from './billSum'
import { cancelMatch } from './cardRefunds'
import { lastImport, transactionsToSort, uncheckedRuleSorts, waitingRows } from './cardSorting'
import { cardTracker, daysBetween, localDate, type CardAccount, type CardTransaction, type ImportRecord } from './cardTracker'
import { BRING_IN_AFTER_DAYS } from './monthStages'
import { toMove, type ToMoveRow } from './setAside'
import { setAsideCheck } from './setAsideCheck'

/**
 * The Amex review (audit 7, G1–G4, B2, B3): Spending's Review tab as on-page steps, Bring in → Refunds → Sort → Waiting →
 * Set aside → Check the pot. Nothing about progress is stored: every step's state comes from the document, so it reads
 * the same on every device. Rules: docs/card-tracker-rules.md, "Review flow".
 */

export type ReviewStepId = 'bring-in' | 'refunds' | 'sort' | 'waiting' | 'set-aside' | 'check-pot'

/**
 * done ✓; todo, work to do; left, Waiting with rows still in it once the steps before it are done (amber); locked, Set
 * aside while North's rule sorts are unchecked (G4).
 */
export type ReviewStepState = 'done' | 'todo' | 'left' | 'locked'

export type ReviewFlow = {
  card: CardAccount
  steps: Array<{ id: ReviewStepId; state: ReviewStepState }>
  /** The step the page opens on: the first with work, never Waiting (it can be left); `done` when nothing is left. */
  landing: ReviewStepId | 'done'
  bringIn: {
    last?: ImportRecord
    /** A file was brought in today. */
    importedToday: boolean
    /** "Nothing new: Amex is up to date" was ticked today. */
    upToDateToday: boolean
    /**
     * Brought in, or ticked up to date, within the last 3 days (audit 8, D8): the step is done. The same rule as Home's
     * Bring in row (`BRING_IN_AFTER_DAYS`), so a review finished yesterday stays done this morning.
     */
    fresh: boolean
    /** The newest transaction's date: "Up to date to Sat 28 Nov". */
    through?: string
  }
  /**
   * Refunds North sorted back to their purchase, still to check; refunds that cancel their purchase out (R-a), to confirm;
   * and refunds still to sort.
   */
  refunds: { toCheck: CardTransaction[]; toCancel: Array<{ refund: CardTransaction; purchase: CardTransaction }>; toSort: CardTransaction[] }
  /** Rule sorts still to check (refunds aside); and purchases still to sort. */
  sort: { toCheck: CardTransaction[]; toSort: CardTransaction[] }
  waiting: CardTransaction[]
  /** Null when the card doesn't set money aside in a pot. */
  setAside: { locked: boolean; rows: ToMoveRow[] } | null
  /** The Amex pot was checked after the last move, and it matched. Null without a set-aside pot. */
  checkPot: { done: boolean } | null
}

/** The card the review is for: the one paid from a pot (the Amex), else the first. */
export const reviewCard = (document: Pick<BudgetDocument, 'card'>): CardAccount | undefined => {
  const cards = cardTracker(document).cards
  return cards.find(card => card.setAside) ?? cards[0]
}

export const REVIEW_ORDER: readonly ReviewStepId[] = ['bring-in', 'refunds', 'sort', 'waiting', 'set-aside', 'check-pot']
export const REVIEW_STEP_NAMES: Record<ReviewStepId, string> = { 'bring-in': 'Bring in', refunds: 'Refunds', sort: 'Sort', waiting: 'Waiting', 'set-aside': 'Set aside', 'check-pot': 'Check the pot' }

export function reviewFlow(document: Pick<BudgetDocument, 'budget' | 'card' | 'household' | 'ticks'>, today: string = localDate()): ReviewFlow | null {
  const tracker = cardTracker(document)
  const card = reviewCard(document)
  if (!card) return null
  const onCard = (row: CardTransaction) => row.cardId === card.id
  const last = lastImport(tracker, card.id)
  const importedToday = !!last && localDate(new Date(last.at)) === today
  const tick = tracker.upToDate?.[card.id]
  const upToDateToday = !!tick && localDate(new Date(tick)) === today
  const within = (at: string | undefined) => !!at && daysBetween(localDate(new Date(at)), today) < BRING_IN_AFTER_DAYS
  const fresh = within(last?.at) || within(tick)
  const through = tracker.transactions.filter(onCard).reduce<string | undefined>((max, row) => !max || row.date > max ? row.date : max, undefined)
  const unchecked = uncheckedRuleSorts(tracker).filter(onCard)
  const unsorted = transactionsToSort(tracker).filter(onCard)
  const refundsToSort = unsorted.filter(row => row.kind === 'refund')
  const toCancel = refundsToSort.flatMap(refund => { const purchase = cancelMatch(tracker, refund); return purchase ? [{ refund, purchase }] : [] })
  const refunds = { toCheck: unchecked.filter(row => row.kind === 'refund'), toCancel, toSort: refundsToSort.filter(row => !toCancel.some(pair => pair.refund.id === row.id)) }
  const sort = { toCheck: unchecked.filter(row => row.kind !== 'refund'), toSort: unsorted.filter(row => row.kind !== 'refund') }
  const waiting = waitingRows(document).filter(onCard)
  const setAside = card.setAside ? { locked: unchecked.length > 0, rows: toMove(document, card.id, undefined, today) } : null
  const check = card.setAside ? setAsideCheck(document, card.id, today) : null
  const checkPot = check ? { done: amexPotKnown(document, card.id, today) === 'checked' } : null

  const done: Record<ReviewStepId, boolean> = {
    'bring-in': fresh,
    refunds: !refunds.toCheck.length && !refunds.toCancel.length && !refunds.toSort.length,
    sort: !sort.toCheck.length && !sort.toSort.length,
    waiting: !waiting.length,
    'set-aside': !!setAside && !setAside.locked && !setAside.rows.length,
    'check-pot': !!checkPot?.done,
  }
  const before = done['bring-in'] && done.refunds && done.sort
  const ids = REVIEW_ORDER.filter(id => id !== 'set-aside' && id !== 'check-pot' || !!checkPot)
  const steps = ids.map(id => ({ id, state: (done[id] ? 'done' : id === 'waiting' && before ? 'left' : id === 'set-aside' && setAside?.locked ? 'locked' : 'todo') as ReviewStepState }))
  const landing = ids.find(id => id !== 'waiting' && !done[id]) ?? 'done'
  return { card, steps, landing, bringIn: { ...last ? { last } : {}, importedToday, upToDateToday, fresh, ...through ? { through } : {} }, refunds, sort, waiting, setAside, checkPot }
}

/** The next step after this one that isn't done (steps with nothing to do are skipped, G1); `done` after the last. */
export function nextStep(flow: Pick<ReviewFlow, 'steps'>, id: ReviewStepId): ReviewStepId | 'done' {
  const at = flow.steps.findIndex(step => step.id === id)
  return flow.steps.slice(at + 1).find(step => step.state !== 'done')?.id ?? 'done'
}
