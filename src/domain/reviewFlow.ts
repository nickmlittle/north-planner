import type { BudgetDocument } from './budgetDocument'
import { amexPotKnown } from './billSum'
import { cancelMatch } from './cardRefunds'
import { byNewest, lastImport, transactionsToSort, transactionsWaiting, uncheckedRuleSorts, waitingRows, type WaitingGroup } from './cardSorting'
import { cardTracker, daysBetween, localDate, type CardAccount, type CardTracker, type CardTransaction, type ImportRecord } from './cardTracker'
import { BRING_IN_AFTER_DAYS } from './monthStages'
import { toMove, type ToMoveRow } from './setAside'
import { setAsideCheck } from './setAsideCheck'

/**
 * The Amex review (audit 7, G1–G4, B2, B3): Spending's Review tab as on-page steps, Bring in → Refunds → Sort → Waiting →
 * Set aside → Check the pot. Nothing about progress is stored: every step's state comes from the document, so it reads
 * the same on every device. Rules: docs/card-tracker-rules.md, "Review flow".
 */

export type ReviewStepId = 'bring-in' | 'refunds' | 'sort' | 'waiting' | 'set-aside' | 'check-pot'

/** done ✓; todo, work to do; left, Waiting with rows still in it once the steps before it are done (amber). */
export type ReviewStepState = 'done' | 'todo' | 'left'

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
  /** Null when the card doesn't set money aside in a pot. Nothing locks it (C2): placements already count. */
  setAside: { rows: ToMoveRow[] } | null
  /** The Amex pot was checked after the last move, and it matched. Null without a set-aside pot. */
  checkPot: { done: boolean } | null
}

/** The card the review is for: the one paid from a pot (the Amex), else the first. */
export const reviewCard = (document: Pick<BudgetDocument, 'card'>): CardAccount | undefined => {
  const cards = cardTracker(document).cards
  return cards.find(card => card.setAside) ?? cards[0]
}

export const REVIEW_ORDER: readonly ReviewStepId[] = ['bring-in', 'refunds', 'sort', 'waiting', 'set-aside', 'check-pot']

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
  const setAside = card.setAside ? { rows: toMove(document, card.id, undefined, today) } : null
  const check = card.setAside ? setAsideCheck(document, card.id, today) : null
  const checkPot = check ? { done: amexPotKnown(document, card.id, today) === 'checked' } : null

  const done: Record<ReviewStepId, boolean> = {
    'bring-in': fresh,
    refunds: !refunds.toCheck.length && !refunds.toCancel.length && !refunds.toSort.length,
    sort: !sort.toCheck.length && !sort.toSort.length,
    waiting: !waiting.length,
    'set-aside': !!setAside && !setAside.rows.length,
    'check-pot': !!checkPot?.done,
  }
  const before = done['bring-in'] && done.refunds && done.sort
  const ids = REVIEW_ORDER.filter(id => id !== 'set-aside' && id !== 'check-pot' || !!checkPot)
  const steps = ids.map(id => ({ id, state: (done[id] ? 'done' : id === 'waiting' && before ? 'left' : 'todo') as ReviewStepState }))
  const landing = ids.find(id => id !== 'waiting' && !done[id]) ?? 'done'
  return { card, steps, landing, bringIn: { ...last ? { last } : {}, importedToday, upToDateToday, fresh, ...through ? { through } : {} }, refunds, sort, waiting, setAside, checkPot }
}

// ——— Sort (sections plan §1.3) ———

/** Why North placed a row: a rule, the merchant's last pot, an exact refund match, or a refund that cancels its purchase. */
export type PlacedWhy = { kind: 'rule'; contains: string } | { kind: 'last-time' } | { kind: 'exact' } | { kind: 'cancels' }
export type Placed = { transaction: CardTransaction; why: PlacedWhy; purchase?: CardTransaction }
export type SortSection = 'placed' | 'to-sort' | 'questions' | 'move'

export type SortFlow = {
  card: CardAccount
  /** Rows brought in today, when a file was. */
  added?: number
  /** Every automatic placement nobody has looked at (C6). They already count: Looks right is a review, not a lock. */
  placed: Placed[]
  /** The rows that need a person, newest first. Unmatched refunds sit here too. */
  toSort: CardTransaction[]
  /** One line per person, then To discuss. They never block. */
  questions: WaitingGroup[]
  /** Sorted and not in the Amex pot yet: a figure, not a step (C4). Null without an Amex pot. */
  toMovePence: number | null
  allSorted: boolean
  /** Where the flow opens: Placed for you while there's any, then To sort. */
  opens: 'placed' | 'to-sort'
}

export function placedWhy(tracker: Pick<CardTracker, 'rules'>, row: CardTransaction): PlacedWhy {
  const rule = row.sort?.ruleId ? tracker.rules.find(item => item.id === row.sort!.ruleId) : undefined
  if (rule) return { kind: 'rule', contains: rule.contains }
  return row.refundOf ? { kind: 'exact' } : { kind: 'last-time' }
}

export function sortFlow(document: Pick<BudgetDocument, 'budget' | 'card' | 'household' | 'ticks'>, today: string = localDate()): SortFlow | null {
  const flow = reviewFlow(document, today)
  if (!flow) return null
  const tracker = cardTracker(document)
  const order = new Map(tracker.transactions.map((row, index) => [row.id, index]))
  const checks = [...flow.refunds.toCheck, ...flow.sort.toCheck].sort((a, b) => byNewest(a, b, order))
  const placed: Placed[] = [
    ...checks.map(transaction => { const purchase = transaction.refundOf ? tracker.transactions.find(row => row.id === transaction.refundOf!.transactionId) : undefined; return { transaction, why: placedWhy(tracker, transaction), ...purchase ? { purchase } : {} } }),
    ...flow.refunds.toCancel.map(pair => ({ transaction: pair.refund, why: { kind: 'cancels' } as const, purchase: pair.purchase })),
  ]
  const toSort = [...flow.sort.toSort, ...flow.refunds.toSort].sort((a, b) => byNewest(a, b, order))
  const questions = transactionsWaiting(document).filter(group => group.rows.some(row => row.cardId === flow.card.id))
  const toMovePence = flow.setAside ? flow.setAside.rows.filter(row => !row.front).reduce((sum, row) => sum + row.pence, 0) : null
  return {
    card: flow.card, ...flow.bringIn.importedToday && flow.bringIn.last ? { added: flow.bringIn.last.added } : {},
    placed, toSort, questions, toMovePence, allSorted: !placed.length && !toSort.length, opens: placed.length ? 'placed' : 'to-sort',
  }
}
