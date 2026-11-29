import { addDays, bufferSource, cardTracker, merchantOf, monthOf, type CardTracker, type CardTransaction, type SplitLine, type TransactionSort, withSort } from './cardTracker'
import { byNewest, splitByPercent } from './cardSorting'
import type { BudgetDocument } from './budgetDocument'
import type { BudgetDestination } from './monthlyBudget'
import { isHeld, ordersWithReturns } from './expectingBack'

/**
 * Refunds (D5, §6.4): a refund goes back to the pot of the purchase it refunds, in the month it arrives,
 * and lowers that pot's share of the next statement.
 */
export const REFUND_LOOKBACK_DAYS = 180

/**
 * The purchase a refund most likely refunds: same card ending, same merchant, dated within 180 days before it,
 * for at least the refund's amount. An exact amount wins, then the most recent.
 */
export function findRefundMatch(tracker: Pick<CardTracker, 'transactions'>, refund: CardTransaction): CardTransaction | undefined {
  if (refund.kind !== 'refund') return undefined
  const amount = -refund.amountPence, from = addDays(refund.date, -REFUND_LOOKBACK_DAYS)
  const order = new Map(tracker.transactions.map((row, index) => [row.id, index]))
  const candidates = tracker.transactions.filter(row => row.kind === 'purchase' && row.id !== refund.id && row.cardSuffix === refund.cardSuffix && merchantOf(row) === merchantOf(refund) && row.date <= refund.date && row.date >= from && row.amountPence >= amount)
  return candidates.sort((a, b) => Number(b.amountPence === amount) - Number(a.amountPence === amount) || byNewest(a, b, order))[0]
}

/** The purchase a refund is linked to (its `refundOf`), or the best match. */
export function refundPurchase(tracker: Pick<CardTracker, 'transactions'>, refund: CardTransaction): CardTransaction | undefined {
  return refund.refundOf ? tracker.transactions.find(row => row.id === refund.refundOf!.transactionId) : findRefundMatch(tracker, refund)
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
    // Back to a line that's expected back: the refund cancels it (D11).
    lines = [{ amountPence: refund.amountPence, destination: line.destination, ...(line.item ? { item: line.item } : {}), ...isHeld(line) ? { expectingBack: true as const } : {} }]
    lineIndex = choice.lineIndex
  } else lines = [{ amountPence: refund.amountPence, destination: choice.destination }]
  const sort: TransactionSort = { lines, by, at: now.toISOString() }
  return { ...document, card: { ...tracker, transactions: tracker.transactions.map(row => row.id === refundId ? { ...withSort(row, sort), refundOf: { transactionId: purchaseId, ...(lineIndex !== undefined ? { lineIndex } : {}) } } : row) } }
}

/**
 * On import (§6.2 step 6): a new refund first tries a refund match. While the same shop has an order with returns still
 * out, it's left to sort, unlinked, for someone to link to its order (health 9b): North never guesses which. Otherwise a
 * plain or exactly matching purchase sorts it straight back (shown under Sorted by rules for checking), or it's linked
 * and left to sort.
 */
export function matchRefundOnImport(tracker: Pick<CardTracker, 'transactions'> & Partial<Pick<CardTracker, 'statements'>>, refund: CardTransaction, at: string): CardTransaction {
  if (refund.kind === 'refund' && ordersWithReturns(tracker, refund, '').some(row => merchantOf(row.purchase) === merchantOf(refund))) return refund
  const purchase = findRefundMatch(tracker, refund)
  if (!purchase) return refund
  // Returned in full (audit 7, R-a): linked but left to sort, so the Refunds step offers "cancels out", ticked, to check (G4).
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

// ——— Returned in full (audit 7, R-a) ———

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
