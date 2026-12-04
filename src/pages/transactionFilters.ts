import type { BudgetDocument } from '../domain/budgetDocument'
import { destinationsOf } from '../domain/cardSorting'
import { cardTracker, destinationKey, monthOf, type CardTransaction } from '../domain/cardTracker'
import { movedByTransaction, moveState, usesSetAside, type MoveState } from '../domain/setAside'
import { heldOut } from '../domain/expectingBack'
import { monthBills, type MonthBill } from '../domain/recurringBills'

/** Spending › Transactions: what the filters can pick, and the search. Pure, so it's tested on its own. */
export type TransactionStatus = 'to-sort' | 'rule' | 'moved' | 'split' | 'refund'
export type TransactionFilters = { destinations: string[]; people: string[]; statements: string[]; statuses: TransactionStatus[] }
export const NO_FILTERS: TransactionFilters = { destinations: [], people: [], statements: [], statuses: [] }
export const STATUS_LABELS: Record<TransactionStatus, string> = { 'to-sort': 'To sort', rule: 'Sorted by rule', moved: 'Moved to the set-aside pot', split: 'Split', refund: 'Refund' }

export const activeCount = (filters: TransactionFilters) => filters.destinations.length + filters.people.length + filters.statements.length + filters.statuses.length

/** Which statuses a transaction has. */
export function statusesOf(transaction: CardTransaction, moved?: MoveState): TransactionStatus[] {
  return [
    ...!transaction.sort ? ['to-sort' as const] : [],
    ...transaction.sort?.by === 'rule' ? ['rule' as const] : [],
    ...moved === 'moved' || moved === 'changed' || moved === 'part-moved' ? ['moved' as const] : [],
    ...(transaction.sort?.lines.length ?? 0) > 1 ? ['split' as const] : [],
    ...transaction.kind === 'refund' ? ['refund' as const] : [],
  ]
}

/**
 * The transactions that pass every active filter group (any value within a group) and the search. Search matches
 * the description, where it went, the card ending, the person's name and the amount ("62.40").
 */
export function filterTransactions(document: Pick<BudgetDocument, 'household'>, rows: readonly CardTransaction[], filters: TransactionFilters, query: string, nameOf: (transaction: CardTransaction) => string, movedOf: (transaction: CardTransaction) => MoveState | undefined = () => undefined): CardTransaction[] {
  const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean)
  const person = (transaction: CardTransaction) => document.household.adults.find(adult => adult.id === transaction.personId)?.name ?? ''
  return rows.filter(transaction => {
    if (filters.destinations.length && !destinationsOf(transaction.sort).some(destination => filters.destinations.includes(destinationKey(destination)))) return false
    if (filters.people.length && !filters.people.includes(transaction.personId ?? '')) return false
    if (filters.statements.length && !filters.statements.includes(transaction.statementKey)) return false
    if (filters.statuses.length && !statusesOf(transaction, movedOf(transaction)).some(status => filters.statuses.includes(status))) return false
    if (!words.length) return true
    const pounds = (Math.abs(transaction.amountPence) / 100).toFixed(2)
    const haystack = [transaction.description, nameOf(transaction), transaction.cardSuffix, person(transaction), pounds, pounds.replace(/\.00$/, '')].join(' ').toLocaleLowerCase()
    return words.every(word => haystack.includes(word.replace(/^£/, '')))
  })
}

/** Newest month first, keeping each month's rows in the order given. */
export function groupByMonth(rows: readonly CardTransaction[]): Array<{ month: string; rows: CardTransaction[]; totalPence: number }> {
  const groups = new Map<string, CardTransaction[]>()
  for (const row of rows) groups.set(monthOf(row.date), [...groups.get(monthOf(row.date)) ?? [], row])
  return [...groups.entries()].sort(([a], [b]) => b.localeCompare(a)).map(([month, list]) => ({ month, rows: list, totalPence: list.reduce((sum, row) => sum + row.amountPence, 0) }))
}

/** The ledger's scope (sections plan §1.3): every account's spending, or the card's rows only. */
export type LedgerScope = 'all' | 'amex'

/** A ledger line: a card row, or a bill on its day (All accounts only). */
export type LedgerEntry = { kind: 'card'; date: string; row: CardTransaction } | { kind: 'bill'; date: string; bill: MonthBill }

/**
 * The bills that went out of an account on their day in these months: not on a tracked card (those come in as card
 * rows), and only once their day has come. They sit beside the card's rows under All accounts.
 */
export function ledgerBills(document: Pick<BudgetDocument, 'budget' | 'card'>, months: readonly string[], today: string): LedgerEntry[] {
  return months.flatMap(month => monthBills(document, month, today).filter(bill => !bill.tracked && bill.state === 'paid').map(bill => ({ kind: 'bill' as const, date: bill.date, bill })))
}

/** A month's entries by day, newest day first, each day keeping its entries' order (card rows, then bills). */
export function groupByDay(entries: readonly LedgerEntry[]): Array<{ date: string; entries: LedgerEntry[] }> {
  const days = new Map<string, LedgerEntry[]>()
  for (const entry of entries) days.set(entry.date, [...days.get(entry.date) ?? [], entry])
  return [...days.entries()].sort(([a], [b]) => b.localeCompare(a)).map(([date, list]) => ({ date, entries: [...list.filter(entry => entry.kind === 'card'), ...list.filter(entry => entry.kind === 'bill')] }))
}

/** Each card row's move state into the Amex pot (moved, part moved, to move…), for the ledger's *moved* / *to move*. */
export function ledgerMovedOf(document: BudgetDocument, today: string): (transaction: CardTransaction) => MoveState | undefined {
  const tracker = cardTracker(document)
  const moves = movedByTransaction(tracker)
  const held = heldOut(tracker, today)
  return transaction => {
    const card = tracker.cards.find(row => row.id === transaction.cardId)
    return transaction.kind !== 'payment' && usesSetAside(card, transaction.statementKey) ? moveState(transaction, moves.get(transaction.id), held.get(transaction.id)) : undefined
  }
}
