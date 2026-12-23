import type { BudgetDocument } from './budgetDocument'
import { cardTracker, isWaiting, localDate, parseStatementKey, type CardTracker, type WaitingOn } from './cardTracker'
import { SETTLE_PAY_KEY, statementTransactions } from './cardStatements'
import { frontOf } from './fronts'
import { heldPurchases } from './expectingBack'
import { dismissedByTransaction, movedByTransaction, usesSetAside } from './setAside'

/** A paid bill can draw on other bills' money in the Amex pot. Track its outstanding amount,
 * bill-specific top-ups from the chosen sources and repayments under saved Front records.
 * Current cover is calculated by payCover in sectionsModel.ts.
 */

const TOP_UP = 'float:'
export const floatTopUpId = (statementKey: string, id: string) => `${TOP_UP}${statementKey}:${id}`

const paidAt = (tracker: Pick<CardTracker, 'statements'>, key: string) => tracker.statements[key]?.ticks?.[SETTLE_PAY_KEY]

/**
 * What was topped up into the Amex pot for this bill (from the buffer, or for a short): at its own Pay, or at a later
 * bill's for what this one still owed. `until` a day leaves later ones out.
 */
export function floatTopUp(tracker: Pick<CardTracker, 'gapMoves'>, statementKey: string, until?: string): number {
  const prefix = `${TOP_UP}${statementKey}:`
  return (tracker.gapMoves ?? []).filter(row => row.id.startsWith(prefix) && (!until || localDate(new Date(row.at)) <= until)).reduce((sum, row) => sum - row.pence, 0)
}

/** Each of the bill's purchases and refunds with what it still owes the Amex pot: its amount less what has moved in. */
function owing(tracker: CardTracker, statementKey: string) {
  const moved = movedByTransaction(tracker)
  return statementTransactions(tracker, statementKey).filter(row => row.kind !== 'payment').map(transaction => ({
    transaction, pence: transaction.amountPence - [...moved.get(transaction.id)?.values() ?? []].reduce((sum, row) => sum + row.pence, 0),
  }))
}

/**
 * What one paid bill still owes the Amex pot (its float): what Pay took out of the pot, less what has moved in for the
 * bill's rows or was covered another way, less what was topped up for it. Rows a stored Front covered owe its source, not
 * the pot. Unpaid: 0.
 */
export function billOutstanding(document: Pick<BudgetDocument, 'budget' | 'card'>, statementKey: string): number {
  const tracker = cardTracker(document)
  const card = tracker.cards.find(row => row.id === parseStatementKey(statementKey)?.cardId)
  const tick = paidAt(tracker, statementKey)
  if (!card?.setAside || !usesSetAside(card, statementKey) || !tick) return 0
  const fronted = new Set(frontOf(tracker, statementKey)?.transactions.map(row => row.transactionId))
  const dismissed = dismissedByTransaction(document)
  // What Pay took, less each row's money: moved in, covered another way, or (a stored Front's rows) paid by its source.
  const settled = owing(tracker, statementKey).reduce((sum, { transaction, pence }) => sum + transaction.amountPence
    - (fronted.has(transaction.id) ? 0 : pence - [...dismissed.get(transaction.id)?.values() ?? []].reduce((total, row) => total + row.pence, 0)), 0)
  const out = tick.amountPence - settled
  const topUp = floatTopUp(tracker, statementKey)
  return topUp > 0 ? Math.max(0, out - topUp) : out
}

/** Σ every paid bill's outstanding float: what the Amex pot is under for the bills still in it. */
export function floatOutstanding(document: Pick<BudgetDocument, 'budget' | 'card'>, cardId: string): number {
  const tracker = cardTracker(document)
  return Object.entries(tracker.statements).filter(([, record]) => record.cardId === cardId).reduce((sum, [key]) => sum + billOutstanding(document, key), 0)
}

/** Top-ups recorded for bills not paid yet: they're in the pot for those bills. */
export function unpaidTopUps(document: Pick<BudgetDocument, 'card'>, cardId: string): number {
  const tracker = cardTracker(document)
  const keys = new Set((tracker.gapMoves ?? []).filter(row => row.cardId === cardId && row.id.startsWith(TOP_UP)).map(row => row.id.slice(TOP_UP.length).replace(/:[^:]*$/, '')))
  return [...keys].filter(key => !paidAt(tracker, key)).reduce((sum, key) => sum + floatTopUp(tracker, key), 0)
}

export type FloatPartKind = 'waiting' | 'return' | 'to-sort'
/** A named part of what the pot floats: "Ada's question £36.00", "a return £54.00", "2 to sort £12.00". */
export type FloatPart = { kind: FloatPartKind; key: string; count: number; pence: number; on?: WaitingOn }

/**
 * What the Amex pot floats for a bill, by part: waiting rows by who or what they wait on, returns on their way back, and
 * rows still to sort. Each is what it still owes the pot. Sorted rows still to move aren't floated: they move first.
 */
export function floatParts(document: Pick<BudgetDocument, 'card'>, statementKey: string): FloatPart[] {
  const tracker = cardTracker(document)
  const held = new Map(heldPurchases(tracker).filter(row => row.purchase.statementKey === statementKey && row.open && row.outPence > 0).map(row => [row.purchase.id, row.outPence]))
  const parts = new Map<string, FloatPart>()
  const add = (kind: FloatPartKind, key: string, pence: number, on?: WaitingOn) => {
    if (!pence) return
    const part = parts.get(key) ?? { kind, key, count: 0, pence: 0, ...on ? { on } : {} }
    part.count += 1
    part.pence += pence
    parts.set(key, part)
  }
  for (const { transaction, pence } of owing(tracker, statementKey)) {
    if (held.has(transaction.id)) add('return', 'return', held.get(transaction.id)!)
    else if (!transaction.sort && isWaiting(transaction)) add('waiting', `waiting:${transaction.waiting!.on.kind === 'person' ? transaction.waiting!.on.personId : 'discuss'}`, pence, transaction.waiting!.on)
    else if (!transaction.sort) add('to-sort', 'to-sort', pence)
  }
  const order: FloatPartKind[] = ['waiting', 'return', 'to-sort']
  return [...parts.values()].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || b.pence - a.pence)
}

/** The record of a paid bill: when, how much from the Amex pot, and how much it floated (or a legacy Front covered). */
export type PaidRecord = { at: string; pence: number; floatedPence: number; topUpPence: number; front?: { pence: number } }

export function paidRecord(document: Pick<BudgetDocument, 'card'>, statementKey: string): PaidRecord | null {
  const tracker = cardTracker(document)
  const tick = paidAt(tracker, statementKey)
  if (!tick) return null
  const front = frontOf(tracker, statementKey)
  const frontPence = front?.transactions.reduce((sum, row) => sum + row.pence, 0) ?? 0
  if (front) return { at: tick.at, pence: tick.amountPence - frontPence, floatedPence: 0, topUpPence: 0, front: { pence: frontPence } }
  // What had moved in by the Pay tick: the rest of the bill was floated (or topped up for it).
  const movedBy = new Map<string, number>()
  for (const move of tracker.moves ?? []) if (move.at <= tick.at) for (const row of move.transactions) movedBy.set(row.transactionId, (movedBy.get(row.transactionId) ?? 0) + row.lines.reduce((sum, line) => sum + line.amountPence, 0))
  const inPot = statementTransactions(tracker, statementKey).filter(row => row.kind !== 'payment').reduce((sum, row) => sum + (movedBy.get(row.id) ?? 0), 0)
  const topUpPence = floatTopUp(tracker, statementKey, localDate(new Date(tick.at)))
  return { at: tick.at, pence: tick.amountPence, floatedPence: Math.max(0, tick.amountPence - inPot - topUpPence), topUpPence }
}
