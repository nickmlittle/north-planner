import type { BudgetDocument } from './budgetDocument'
import type { CardTransaction, SplitLine, WaitingMark } from './cardTracker'

/**
 * Surprises: a purchase its purchaser has marked as a gift, hidden from the other adult until it is revealed.
 * The marks are kept beside the budget, never in it. Hiding changes what a row says, never what it costs:
 * amounts, dates, people, statements and each line's pot stay as they are, so every total is the same for both adults.
 */
export type SurpriseMark = {
  transactionId: string
  /** The adult who marked it. A mark only counts on that adult's own purchase. */
  purchaserId: string
  /** YYYY-MM-DD: the day chosen for the reveal, if any. */
  revealOn?: string
  /** ISO: the instant that day starts for the household. */
  revealAt?: string
  /** ISO: revealed by hand. */
  revealedAt?: string
}

/** `seenIds`: every transaction ID in the budget when these marks were fetched. `null`: marks couldn't be loaded. */
export type SurpriseMarks = { marks: readonly SurpriseMark[]; seenIds: ReadonlySet<string> } | null

/** What a hidden row's description and merchant read. */
export const SURPRISE_LABEL = 'Surprise purchase'

/** Revealed by hand, or its reveal time has come. A reveal time that can't be read never reveals. */
export function isRevealed(mark: SurpriseMark, now: Date): boolean {
  if (mark.revealedAt) return true
  return !!mark.revealAt && Date.parse(mark.revealAt) <= now.getTime()
}

/**
 * The transactions hidden from `me`. Payments are never hidden. A purchase or refund is hidden when:
 * - its own person marked it, that isn't me, and the mark isn't revealed;
 * - the marks couldn't be loaded and it isn't mine;
 * - it arrived after the marks were fetched (it isn't in `seenIds`) and it isn't mine, so a new purchase never shows
 *   ahead of its mark;
 * - it is a refund linked to a hidden purchase.
 */
export function hiddenIds(document: BudgetDocument, marks: SurpriseMarks, me: string, now: Date): ReadonlySet<string> {
  const hidden = new Set<string>()
  const rows = (document.card?.transactions ?? []).filter(row => row.kind !== 'payment')
  const marked = new Set((marks?.marks ?? []).filter(mark => mark.purchaserId !== me && !isRevealed(mark, now)).map(mark => markKey(mark.transactionId, mark.purchaserId)))
  for (const row of rows) {
    if (row.personId === me) continue
    if (!marks || !marks.seenIds.has(row.id) || (row.personId !== undefined && marked.has(markKey(row.id, row.personId)))) hidden.add(row.id)
  }
  for (const row of rows) if (row.kind === 'refund' && row.refundOf && hidden.has(row.refundOf.transactionId)) hidden.add(row.id)
  return hidden
}

const markKey = (transactionId: string, purchaserId: string) => JSON.stringify([transactionId, purchaserId])

/**
 * The budget as the other adult sees it: each hidden row reads "Surprise purchase", and loses its Amex category, the
 * rule that placed it, each line's item and note, and any waiting note. A hidden row nobody has sorted or parked, or
 * one that asks someone, is shown waiting on its purchaser, so it is in nobody else's To sort or questions. Returns the same object when nothing is hidden.
 */
export function maskDocument(document: BudgetDocument, hidden: ReadonlySet<string>): BudgetDocument {
  if (!hidden.size || !document.card) return document
  return { ...document, card: { ...document.card, transactions: document.card.transactions.map(row => hidden.has(row.id) ? maskRow(row) : row) } }
}

function maskRow(row: CardTransaction): CardTransaction {
  const next: CardTransaction = { ...row, description: SURPRISE_LABEL, merchant: SURPRISE_LABEL }
  delete next.amexCategory
  delete next.waiting
  if (row.sort) {
    const sort = { ...row.sort, lines: row.sort.lines.map(maskLine) }
    delete sort.ruleId
    next.sort = sort
  } else if (row.kind !== 'payment') {
    const held = waitingOnPurchaser(row)
    // Asking someone else would put it among the questions of an adult who can't see it.
    next.waiting = row.waiting ? { on: row.waiting.on.kind === 'person' ? held.on : row.waiting.on, at: row.waiting.at } : held
  }
  return next
}

function maskLine(line: SplitLine): SplitLine {
  const next = { ...line }
  delete next.item
  delete next.note
  return next
}

/** Waiting on the row's own person since it came in; a row with no person waits to be talked through. */
const waitingOnPurchaser = (row: CardTransaction): WaitingMark => ({ on: row.personId ? { kind: 'person', personId: row.personId } : { kind: 'discuss' }, at: row.importedAt })

/**
 * An edit made on a masked budget, ready to save. Every hidden transaction comes whole from `real`, beside the row it
 * followed in `real`, whether the edit changed it, removed it or left it; everything else is the edit's. So a hidden row is
 * read-only to the adult it is hidden from, and a masked value is never saved. `hidden` must be the set the edit's
 * budget was masked with. Returns `edited` itself when nothing is hidden.
 */
export function restoreDocument(real: BudgetDocument, edited: BudgetDocument, hidden: ReadonlySet<string>): BudgetDocument {
  if (!hidden.size) return edited
  const realRows = real.card?.transactions ?? []
  if (!realRows.some(row => hidden.has(row.id)) && !edited.card) return edited
  // An edit can't take the card away while it holds hidden rows.
  if (!edited.card) return { ...edited, card: real.card }
  // Nothing under a hidden ID is ever taken from the edit, even an ID the real budget doesn't hold.
  const kept = edited.card.transactions.filter(row => !hidden.has(row.id))
  const keptIds = new Set(kept.map(row => row.id))
  // Each hidden row follows the row it followed in the real budget: the nearest one before it the edit still has.
  const first: CardTransaction[] = []
  const after = new Map<string, CardTransaction[]>()
  let followers = first
  for (const row of realRows) {
    if (hidden.has(row.id)) followers.push(row)
    else if (keptIds.has(row.id)) { followers = []; after.set(row.id, followers) }
  }
  const transactions = [...first]
  for (const row of kept) {
    transactions.push(row, ...after.get(row.id) ?? [])
    after.delete(row.id)
  }
  return { ...edited, card: { ...edited.card, transactions } }
}

/** When the next hidden purchase shows itself: the earliest reveal time after `now` among marks not yet revealed. */
export function nextReveal(marks: SurpriseMarks, now: Date): Date | undefined {
  const times = (marks?.marks ?? []).filter(mark => !mark.revealedAt && mark.revealAt).map(mark => Date.parse(mark.revealAt!)).filter(time => time > now.getTime())
  return times.length ? new Date(Math.min(...times)) : undefined
}

/** My own mark on a transaction, revealed or not. */
export function myMark(marks: SurpriseMarks, transactionId: string, me: string): SurpriseMark | undefined {
  return marks?.marks.find(mark => mark.transactionId === transactionId && mark.purchaserId === me)
}
