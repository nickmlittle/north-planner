import type { BudgetDocument } from './budgetDocument'

/** Whose list of moves it is. */
export type MoveProcess = 'amex' | 'payday'
/** By list: when the newest of what was moved by hand had moved, once someone has answered whether it did any of that list (`HandMove`). North's own, left part-way, is answered for by itself: it can be listed long after it moved. */
export type ByHandSeen = Record<string, string>
type Seen = { key: string; at: string; byNorth?: true }

/** Whether someone has yet to answer for this one. */
export const isUnseen = (document: Pick<BudgetDocument, 'byHandSeen'>, process: MoveProcess, { key, at, byNorth }: Seen): boolean => at > (document.byHandSeen?.[byNorth ? `${process}:${key}` : process] ?? '')

const isTime = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value) && !Number.isNaN(Date.parse(value))

/** What's saved, without anything malformed: like a bad pin, it must not lock a budget. */
export function readByHandSeen(value: unknown): ByHandSeen | undefined {
  const kept = value && typeof value === 'object' && !Array.isArray(value) ? Object.entries(value).filter((row): row is [string, string] => isTime(row[1])) : []
  return kept.length ? Object.fromEntries(kept) : undefined
}

/** Someone has said which of the list these had done. It holds for both adults, until something newer moves. */
export function seeByHand(document: BudgetDocument, process: MoveProcess, moves: readonly Seen[]): BudgetDocument {
  return moves.filter(move => isUnseen(document, process, move)).sort((a, b) => a.at < b.at ? -1 : 1).reduce((next, { key, at, byNorth }) => ({ ...next, byHandSeen: { ...next.byHandSeen, [byNorth ? `${process}:${key}` : process]: at } }), document)
}
