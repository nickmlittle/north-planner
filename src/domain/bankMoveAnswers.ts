import type { BudgetDocument } from './budgetDocument'
import { parseStatementKey } from './cardTracker'

/** What someone said a bank move was. `planned` names the payday step, card statement or bill it paid. `ask` undoes a name: ask after all. */
export type MoveAnswer =
  | { kind: 'outside' } | { kind: 'ask' } | { kind: 'refund-back' } | { kind: 'extra-out' } | { kind: 'untracked-pot' } | { kind: 'spent' }
  | { kind: 'between-pots'; otherPotId: string } | { kind: 'from-carry-over' } | { kind: 'other' }
  | { kind: 'planned'; month: string; stepKey: string } | { kind: 'planned'; statementKey: string }
  | { kind: 'planned'; month: string; itemId: string }

/** By `answerKey`. */
export type BankMoveAnswers = Record<string, MoveAnswer>

const PLAIN = ['outside', 'ask', 'refund-back', 'extra-out', 'untracked-pot', 'spent', 'from-carry-over', 'other'] as const
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)

/** One answer, or nothing when it can't be read. */
export function readMoveAnswer(value: unknown): MoveAnswer | undefined {
  if (!record(value)) return undefined
  const { kind, otherPotId, month, stepKey, statementKey, itemId } = value
  const plain = PLAIN.find(name => name === kind)
  if (plain) return { kind: plain }
  if (kind === 'between-pots') return typeof otherPotId === 'string' && otherPotId ? { kind, otherPotId } : undefined
  if (kind !== 'planned') return undefined
  if (typeof month === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    if (typeof stepKey === 'string' && /^[^:]+:move:.+$/.test(stepKey)) return { kind, month, stepKey }
    if (typeof itemId === 'string' && itemId) return { kind, month, itemId }
  }
  return typeof statementKey === 'string' && parseStatementKey(statementKey) ? { kind, statementKey } : undefined
}

/** What's saved, without anything malformed: like a bad pin, it must not lock a budget. */
export function readBankMoveAnswers(value: unknown): BankMoveAnswers | undefined {
  if (!record(value)) return undefined
  const kept = Object.entries(value).flatMap(([key, row]): [string, MoveAnswer][] => {
    const answer = /^[^:]+:./.test(key) ? readMoveAnswer(row) : undefined
    return answer ? [[key, answer]] : []
  })
  return kept.length ? Object.fromEntries(kept) : undefined
}

/** Where a move's answer is saved. Both halves of a transfer share one. */
export const answerKey = (move: { provider: string; key: string }) => `${move.provider}:${move.key}`

/** Saves what a move was, in place of any answer before. */
export const answerMove = (document: BudgetDocument, move: { provider: string; key: string }, answer: MoveAnswer): BudgetDocument =>
  ({ ...document, bankMoveAnswers: { ...document.bankMoveAnswers, [answerKey(move)]: answer } })

/** Puts back the answer a move had before, or none. */
export function restoreAnswer(document: BudgetDocument, move: { provider: string; key: string }, before: MoveAnswer | undefined): BudgetDocument {
  if (before) return answerMove(document, move, before)
  const { bankMoveAnswers, ...rest } = document, { [answerKey(move)]: _, ...answers } = bankMoveAnswers ?? {}
  void _
  return Object.keys(answers).length ? { ...rest, bankMoveAnswers: answers } : rest
}

/** What a planned move was for, as one key: the step in its month, the statement, or the bill in its month. */
export const plannedKey = (planned: Extract<MoveAnswer, { kind: 'planned' }>): string =>
  'stepKey' in planned ? `${planned.month} ${planned.stepKey}` : 'itemId' in planned ? `${planned.month} bill ${planned.itemId}` : planned.statementKey

export const sameAnswer = (a: MoveAnswer, b: MoveAnswer): boolean => a.kind === b.kind
  && (a.kind !== 'between-pots' || b.kind !== 'between-pots' || a.otherPotId === b.otherPotId)
  && (a.kind !== 'planned' || b.kind !== 'planned' || plannedKey(a) === plannedKey(b))
