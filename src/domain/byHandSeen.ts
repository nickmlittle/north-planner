import type { BudgetDocument } from './budgetDocument'

/** Whose list of moves it is. */
export type MoveProcess = 'amex' | 'payday'
/** By list: when the newest of what was moved by hand had moved, once someone has answered whether it did any of that list (`HandMove`). */
export type ByHandSeen = Record<string, string>

const isTime = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value) && !Number.isNaN(Date.parse(value))

/** What's saved, without anything malformed: like a bad pin, it must not lock a budget. */
export function readByHandSeen(value: unknown): ByHandSeen | undefined {
  const kept = value && typeof value === 'object' && !Array.isArray(value) ? Object.entries(value).filter((row): row is [string, string] => isTime(row[1])) : []
  return kept.length ? Object.fromEntries(kept) : undefined
}

/** Someone has said which of the list these had done. It holds for both adults, until something newer moves. */
export function seeByHand(document: BudgetDocument, process: MoveProcess, moves: readonly { at: string }[]): BudgetDocument {
  const seen = document.byHandSeen?.[process] ?? '', newest = moves.reduce((latest, { at }) => at > latest ? at : latest, seen)
  return newest === seen ? document : { ...document, byHandSeen: { ...document.byHandSeen, [process]: newest } }
}
