import { addDays, bufferSource, cardTracker, merchantOf, monthOf, type CardTracker, type CardTransaction, type SplitLine, type TransactionSort, withSort } from './cardTracker'
import { byNewest, splitByPercent } from './cardSorting'
import type { BudgetDocument } from './budgetDocument'
import type { BudgetDestination } from './monthlyBudget'
import { isHeld, ordersWithReturns } from './expectingBack'

/**
 * Refunds: a refund goes back to the pot of the purchase it refunds, in the month it arrives,
 * and lowers that pot's share of the next statement.
 */
const REFUND_LOOKBACK_DAYS = 180

/** Pence already refunded against a purchase by other refunds. */
const refundedPence = (tracker: Pick<CardTracker, 'transactions'>, purchaseId: string, except: string) => tracker.transactions
  .filter(row => row.kind === 'refund' && row.id !== except && row.refundOf?.transactionId === purchaseId).reduce((sum, row) => sum - row.amountPence, 0)

/** Another refund still to sort is for exactly this purchase's amount, at the same shop: it's that refund's purchase. */
const answered = (tracker: Pick<CardTracker, 'transactions'>, purchase: CardTransaction, except: string) => tracker.transactions.some(row => row.kind === 'refund' && row.id !== except && !row.sort && !row.refundOf
  && row.amountPence === -purchase.amountPence && row.cardSuffix === purchase.cardSuffix && row.date >= purchase.date && merchantOf(row) === merchantOf(purchase))

/**
 * Purchases a refund could be a refund of, best first: on the same card ending, dated within 180 days before it, with
 * enough left unrefunded to cover it, and not the exact purchase of another refund still to sort. By default only the same merchant; `anyMerchant` lists every purchase on the card
 * (for "Show all purchases"). An exact amount comes first, then the most recent. `leftOut`: purchases never offered,
 * the ones kept from whoever is looking.
 */
export function refundCandidates(tracker: Pick<CardTracker, 'transactions'>, refund: CardTransaction, anyMerchant = false, leftOut?: ReadonlySet<string>): CardTransaction[] {
  if (refund.kind !== 'refund') return []
  const amount = -refund.amountPence, from = addDays(refund.date, -REFUND_LOOKBACK_DAYS), merchant = merchantOf(refund)
  const order = new Map(tracker.transactions.map((row, index) => [row.id, index]))
  return tracker.transactions.filter(row => row.kind === 'purchase' && row.id !== refund.id && !leftOut?.has(row.id) && row.cardSuffix === refund.cardSuffix && (anyMerchant || merchantOf(row) === merchant)
    && row.date <= refund.date && row.date >= from && row.amountPence - refundedPence(tracker, row.id, refund.id) >= amount
    && (row.amountPence === amount || !answered(tracker, row, refund.id)))
    .sort((a, b) => Number(b.amountPence === amount) - Number(a.amountPence === amount) || byNewest(a, b, order))
}

/**
 * What "Which purchase is it from?" offers: `closest`, up to three purchases from the refund's own shop, nearest amount
 * first; `rest`, every other purchase on the card it could be, behind "See everything".
 */
export function refundChoices(tracker: Pick<CardTracker, 'transactions'>, refund: CardTransaction, leftOut?: ReadonlySet<string>): { closest: CardTransaction[]; rest: CardTransaction[] } {
  const amount = -refund.amountPence
  const closest = refundCandidates(tracker, refund, false, leftOut).sort((a, b) => Math.abs(a.amountPence - amount) - Math.abs(b.amountPence - amount)).slice(0, 3)
  const shown = new Set(closest.map(row => row.id))
  return { closest, rest: refundCandidates(tracker, refund, true, leftOut).filter(row => !shown.has(row.id)) }
}

/**
 * The purchase a refund refunds, when North can tell: the same card ending and merchant, within 180 days, with enough
 * not refunded already. An exact amount wins (the most recent if there are several); otherwise only a single possible
 * purchase. When several could be it and none is exact, North doesn't guess: someone picks it in "Which
 * purchase is this a refund of?".
 */
export function findRefundMatch(tracker: Pick<CardTracker, 'transactions'>, refund: CardTransaction): CardTransaction | undefined {
  const candidates = refundCandidates(tracker, refund)
  return candidates[0]?.amountPence === -refund.amountPence || candidates.length === 1 ? candidates[0] : undefined
}

/** The purchase a refund is linked to (its `refundOf`), or, while it's still to sort, the exact match. */
export function refundPurchase(tracker: Pick<CardTracker, 'transactions'>, refund: CardTransaction): CardTransaction | undefined {
  return refund.refundOf ? tracker.transactions.find(row => row.id === refund.refundOf!.transactionId) : refund.sort ? undefined : findRefundMatch(tracker, refund)
}

export type RefundPlan =
  /** The purchase went to one place (or one line of its split matches exactly): put the refund there. */
  | { kind: 'single'; purchase: CardTransaction; destination: BudgetDestination; lineIndex?: number }
  /** A split purchase with no exact line: the user chooses a line, or spreads it. */
  | { kind: 'split'; purchase: CardTransaction }
  /** The purchase isn't sorted yet. */
  | { kind: 'unsorted'; purchase: CardTransaction }

export function refundPlan(purchase: CardTransaction, refund: Pick<CardTransaction, 'amountPence'>): RefundPlan {
  const lines = purchase.sort?.lines
  if (!lines?.length) return { kind: 'unsorted', purchase }
  if (lines.length === 1) return { kind: 'single', purchase, destination: lines[0]!.destination }
  const exact = lines.findIndex(line => line.amountPence === -refund.amountPence)
  return exact >= 0 ? { kind: 'single', purchase, destination: lines[exact]!.destination, lineIndex: exact } : { kind: 'split', purchase }
}

/** "Spread across the split": the refund in proportion to each line of the purchase, in pennies that add up. */
export function spreadLines(refundPence: number, purchaseLines: readonly SplitLine[]): SplitLine[] {
  const amounts = splitByPercent(refundPence, purchaseLines.map(line => Math.max(0, line.amountPence)))
  return purchaseLines.map((line, index) => ({ amountPence: amounts[index]!, destination: line.destination, ...(line.item ? { item: line.item } : {}) })).filter(line => line.amountPence !== 0)
}

export type RefundChoice = { lineIndex: number } | { spread: true } | { destination: BudgetDestination }

/** Sort a refund back against its purchase and link them. */
export function sortRefund<T extends Pick<BudgetDocument, 'card'>>(document: T, refundId: string, purchaseId: string, choice: RefundChoice, now: Date, by: TransactionSort['by'] = 'person'): T {
  const tracker = cardTracker(document)
  const refund = tracker.transactions.find(row => row.id === refundId), purchase = tracker.transactions.find(row => row.id === purchaseId)
  if (!refund || !purchase || refund.kind !== 'refund') return document
  const purchaseLines = purchase.sort?.lines ?? []
  let lines: SplitLine[], lineIndex: number | undefined
  if ('spread' in choice) {
    if (!purchaseLines.length) return document
    lines = spreadLines(refund.amountPence, purchaseLines)
  } else if ('lineIndex' in choice) {
    const line = purchaseLines[choice.lineIndex]
    if (!line) return document
    // Back to a line that's expected back: the refund cancels it.
    lines = [{ amountPence: refund.amountPence, destination: line.destination, ...(line.item ? { item: line.item } : {}), ...isHeld(line) ? { expectingBack: true as const } : {} }]
    lineIndex = choice.lineIndex
  } else lines = [{ amountPence: refund.amountPence, destination: choice.destination }]
  const sort: TransactionSort = { lines, by, at: now.toISOString() }
  return { ...document, card: { ...tracker, transactions: tracker.transactions.map(row => row.id === refundId ? { ...withSort(row, sort), refundOf: { transactionId: purchaseId, ...(lineIndex !== undefined ? { lineIndex } : {}) } } : row) } }
}

/**
 * On import: a new refund first tries a refund match. While the same shop has an order with returns still
 * out, it's left to sort, unlinked, for someone to link to its order (health 9b): North never guesses which. Otherwise a
 * plain or exactly matching purchase sorts it straight back (shown under Placed for you), or it's linked
 * and left to sort.
 */
export function matchRefundOnImport(tracker: Pick<CardTracker, 'transactions'> & Partial<Pick<CardTracker, 'statements'>>, refund: CardTransaction, at: string): CardTransaction {
  if (refund.kind === 'refund' && ordersWithReturns(tracker, refund, '').some(row => merchantOf(row.purchase) === merchantOf(refund))) return refund
  const purchase = findRefundMatch(tracker, refund)
  if (!purchase) return refund
  // Returned in full: linked but left to sort, so the Refunds step offers "cancels out", ticked, to check.
  if (cancelsOut(tracker, purchase, refund)) return { ...refund, refundOf: { transactionId: purchase.id } }
  const plan = refundPlan(purchase, refund)
  const refundOf = { transactionId: purchase.id, ...(plan.kind === 'single' && plan.lineIndex !== undefined ? { lineIndex: plan.lineIndex } : {}) }
  if (plan.kind !== 'single') return { ...refund, refundOf }
  return { ...refund, refundOf, sort: { lines: [{ amountPence: refund.amountPence, destination: plan.destination }], by: 'rule', at } }
}

/** Refunds linked to a purchase, for "Refunded −£14.99 on 6 Nov" on its row. */
export const refundsOf = (tracker: Pick<CardTracker, 'transactions'>, purchaseId: string) => tracker.transactions.filter(row => row.refundOf?.transactionId === purchaseId)

/** Payments to Amex, newest first. Never sorted or counted as spending. */
export function payments(tracker: Pick<CardTracker, 'transactions'>): CardTransaction[] {
  const order = new Map(tracker.transactions.map((row, index) => [row.id, index]))
  return tracker.transactions.filter(row => row.kind === 'payment').sort((a, b) => byNewest(a, b, order))
}

// ——— Returned in full ———

/**
 * An exact refund cancels its purchase out (R-a): no pot, nothing moves, and neither counts as spending. It must be the
 * same card ending and shop, the whole amount, after the purchase, on the same bill and in the same month (a refund in a
 * later month is R-b, not yet built), with the bill not paid, and the purchase with no returns or refunds of its own yet.
 * A Waiting purchase can cancel out too.
 */
export function cancelsOut(tracker: Pick<CardTracker, 'transactions'> & Partial<Pick<CardTracker, 'statements'>>, purchase: CardTransaction, refund: CardTransaction): boolean {
  return purchase.kind === 'purchase' && refund.kind === 'refund' && purchase.id !== refund.id && purchase.amountPence === -refund.amountPence
    && purchase.cardSuffix === refund.cardSuffix && merchantOf(purchase) === merchantOf(refund) && purchase.date <= refund.date
    && purchase.statementKey === refund.statementKey && monthOf(purchase.date) === monthOf(refund.date)
    && !tracker.statements?.[purchase.statementKey]?.ticks?.['settle:pay']
    && !(purchase.sort?.lines ?? []).some(line => line.expectingBack)
    && !tracker.transactions.some(row => row.id !== refund.id && row.kind === 'refund' && row.refundOf?.transactionId === purchase.id)
}

/** The purchase a refund to sort cancels out, if any: its link, or the best match. */
export function cancelMatch(tracker: Pick<CardTracker, 'transactions'> & Partial<Pick<CardTracker, 'statements'>>, refund: CardTransaction): CardTransaction | undefined {
  if (refund.kind !== 'refund' || refund.sort) return undefined
  const purchase = refundPurchase(tracker, refund)
  return purchase && cancelsOut(tracker, purchase, refund) ? purchase : undefined
}

/**
 * "Returned in full · cancels out": the purchase's lines are all marked expecting back, and the refund is linked against
 * every one, so the expecting-back rules cancel both on the same bill: neither is spent nor moved, ever. A purchase not
 * sorted yet (a Waiting one) gets one line to the card's buffer, which is never counted; sorting it drops its Waiting mark.
 * Money already moved for the purchase moves back out of the Amex pot to its pots, through Set aside.
 */
export function cancelOut<T extends Pick<BudgetDocument, 'card'>>(document: T, refundId: string, purchaseId: string, now: Date): T {
  const tracker = cardTracker(document)
  const refund = tracker.transactions.find(row => row.id === refundId), purchase = tracker.transactions.find(row => row.id === purchaseId)
  const card = tracker.cards.find(row => row.id === purchase?.cardId)
  if (!refund || !purchase || !card || !cancelsOut(tracker, purchase, refund)) return document
  const at = now.toISOString()
  const lines: SplitLine[] = (purchase.sort?.lines ?? [{ amountPence: purchase.amountPence, destination: bufferSource(card) }]).map(line => ({ ...line, expectingBack: true as const }))
  const back: SplitLine[] = lines.map(line => ({ amountPence: -line.amountPence, destination: line.destination, expectingBack: true as const, ...line.item ? { item: line.item } : {} })).filter(line => line.amountPence !== 0)
  return { ...document, card: { ...tracker, transactions: tracker.transactions.map(row => {
    if (row.id === purchaseId) return withSort(row, { ...purchase.sort, lines, by: purchase.sort?.by ?? 'person', at: purchase.sort?.at ?? at })
    if (row.id === refundId) return { ...withSort(row, { lines: back, by: 'person', at }), refundOf: { transactionId: purchaseId, lineIndex: 0 } }
    return row
  }) } }
}

/** A purchase or refund in a pair that cancelled out: shown as "Returned", never as a pot. */
export function returnedInFull(tracker: Pick<CardTracker, 'transactions'>, row: CardTransaction): boolean {
  const purchase = row.kind === 'refund' ? tracker.transactions.find(item => item.id === row.refundOf?.transactionId) : row
  if (!purchase || purchase.kind !== 'purchase' || !purchase.sort?.lines.every(line => line.expectingBack && !line.notComingBackAt)) return false
  if (row.kind === 'refund' && !row.sort?.lines.every(line => line.expectingBack)) return false
  const back = tracker.transactions.filter(item => item.kind === 'refund' && item.refundOf?.transactionId === purchase.id && item.statementKey === purchase.statementKey)
    .flatMap(item => item.sort?.lines ?? []).filter(line => line.expectingBack).reduce((sum, line) => sum - line.amountPence, 0)
  return back === purchase.amountPence
}

// ——— Which purchase is this a refund of? ———

export type PickResult = 'cancelled' | 'sorted' | 'linked'

/**
 * Someone picks the purchase a refund is of. An exact, same-bill match cancels out (choosing it is the check); one that
 * went to one place sorts the refund back there; a split or unsorted purchase is linked, for the sheet to finish. A refund
 * that already cancelled out is left as it is.
 */
export function pickRefundPurchase<T extends Pick<BudgetDocument, 'card'>>(document: T, refundId: string, purchaseId: string, now: Date): { document: T; result: PickResult } | undefined {
  const tracker = cardTracker(document)
  const refund = tracker.transactions.find(row => row.id === refundId), purchase = tracker.transactions.find(row => row.id === purchaseId)
  if (!refund || refund.kind !== 'refund' || !purchase || purchase.kind !== 'purchase' || returnedInFull(tracker, refund)) return undefined
  const linkedRefund: CardTransaction = { ...refund, refundOf: { transactionId: purchaseId } }
  delete linkedRefund.sort
  const linked = { ...document, card: { ...tracker, transactions: tracker.transactions.map(row => row.id === refundId ? linkedRefund : row) } }
  if (cancelsOut(cardTracker(linked), purchase, linkedRefund)) return { document: cancelOut(linked, refundId, purchaseId, now), result: 'cancelled' }
  const plan = refundPlan(purchase, refund)
  if (plan.kind === 'single') return { document: sortRefund(linked, refundId, purchaseId, plan.lineIndex !== undefined ? { lineIndex: plan.lineIndex } : { destination: plan.destination }, now), result: 'sorted' }
  return { document: linked, result: 'linked' }
}

/** "None of these · put it in a pot": the refund loses its link, and is sorted by hand like any other transaction. */
export function unlinkRefund<T extends Pick<BudgetDocument, 'card'>>(document: T, refundId: string): T {
  const tracker = cardTracker(document)
  return { ...document, card: { ...tracker, transactions: tracker.transactions.map(row => {
    if (row.id !== refundId || !row.refundOf) return row
    const next = { ...row }
    delete next.refundOf
    return next
  }) } }
}
