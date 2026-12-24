import { isByNorth, type AccountData, type BankMove } from './accountData'
import { nameMoves, type NamedMove } from './bankMoveNames'
import { recordId, recordKey } from './bankRecords'
import type { BudgetDocument } from './budgetDocument'
import type { MoveProcess } from './byHandSeen'
import { cardTracker, localDate } from './cardTracker'
import { isMade, type MovesModel } from './moves'

/**
 * What someone moved by hand, as the bank shows it, for the page to list before North moves any money. It's only facts:
 * nothing here says what any of it was for, or takes it off a move.
 */

/** One of them, by the pots it left and reached, as far as the bank shows. `byNorth`: North's own, left part-way. `at`: ISO. */
export type HandMove = { key: string; at: string; pence: number; from?: string; to?: string; byNorth?: true }
/** `since`: the day it starts on, unless there's nothing to move. `isNew`: someone has yet to say whether these did any of the moves. */
export type MovedByHand = { since?: string; moves: HandMove[]; isNew: boolean }
/** What's read here of a move North was asked for. */
export type NorthsMove = { process: MoveProcess; state: string; startedAt: string; bankMoves: readonly Pick<BankMove, 'sourceAccountId' | 'providerId'>[] }

/** What the bank may call a move someone made. `other` is one it doesn't say enough of. */
const MAYBE_BY_HAND: ReadonlySet<string> = new Set(['person', 'other'])

/** Whether something here moved after what was last answered for. */
export const isNewByHand = (document: Pick<BudgetDocument, 'byHandSeen'>, process: MoveProcess, moves: readonly HandMove[]): boolean => moves.some(({ at }) => at > (document.byHandSeen?.[process] ?? ''))

/**
 * For the Amex pot, whose moves are in its own account: what went into it, or out of a pot with money to move, that North
 * hasn't counted, and anything out of it but the card's payment. A refund moved back early is counted against money already
 * moved, so its pot asks again, and only that line says why. It starts on the day of North's last Amex moves, or else of
 * the oldest purchase to move. North's own money left part-way is there whenever it left, or the whole move would be asked
 * for again with nothing said. `document` has the bank applied.
 */
export function cardByHand(document: BudgetDocument, data: AccountData, model: MovesModel, norths: readonly NorthsMove[]): MovedByHand {
  const tracker = cardTracker(document), hub = tracker.cards.find(card => card.setAside)?.setAside?.potId
  const rows = [...model.accounts.flatMap(account => account.rows), ...model.backTo].filter(row => !isMade(row) && !row.transfer)
  if (!hub || !rows.length) return { moves: [], isNew: false }
  const dates = new Map<string, string>()
  for (const row of rows) {
    const potId = model.backTo.includes(row) ? hub : row.destination.kind === 'pot' ? row.destination.potId : '', oldest = row.items.map(item => item.transaction.date).sort()[0]!
    if (!dates.has(potId) || oldest < dates.get(potId)!) dates.set(potId, oldest)
  }
  const last = norths.filter(move => move.process === 'amex' && move.bankMoves.length).map(move => move.startedAt).sort().at(-1)
  const since = last ? localDate(new Date(last)) : [...dates.values()].sort()[0]!
  const uncounted = new Set(tracker.movedAhead?.uncounted), settling = new Set(norths.filter(({ state }) => state !== 'left').flatMap(move => move.bankMoves.map(row => row.providerId)))
  const isListed = (move: NamedMove): boolean => {
    const [first] = move.moves, { answer, name } = move, isOpen = !name || !!move.learned, day = localDate(new Date(move.at))
    if (first!.northHalf && move.moves.length === 1) return !settling.has(first!.providerId) && dates.has(move.potId!) && dates.get(move.potId!)! <= day
    if (day < since || move.moves.every(isByNorth) || move.moves.some(row => row.accepted || !MAYBE_BY_HAND.has(row.label))) return false
    if (move.potId === hub && move.pence < 0) return name !== 'pay-card' && !(answer?.kind === 'planned' && 'statementKey' in answer)
    if (answer && !move.learned && answer.kind !== 'ask') return false
    if (move.potId === hub || move.otherPotId === hub) return isOpen || uncounted.has(recordId(move.provider, recordKey(move, data, hub)))
    return move.pence < 0 && dates.has(move.potId!) && (isOpen || name === 'between-pots')
  }
  const moves = nameMoves(document, data).filter(isListed).map((move): HandMove => {
    const [from, to] = move.pence < 0 ? [move.potId, move.otherPotId] : [undefined, move.potId]
    return { key: move.key, at: move.at, pence: Math.abs(move.pence), ...from ? { from } : {}, ...to ? { to } : {}, ...move.moves.length === 1 && move.moves[0]!.northHalf ? { byNorth: true as const } : {} }
  })
  return { since, moves, isNew: isNewByHand(document, 'amex', moves) }
}
