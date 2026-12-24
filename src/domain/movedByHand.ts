import { isByNorth, type AccountData, type BankMove } from './accountData'
import { nameMoves, type NamedMove } from './bankMoveNames'
import { recordId, recordKey } from './bankRecords'
import type { BudgetDocument } from './budgetDocument'
import { isUnseen, type MoveProcess } from './byHandSeen'
import { cardTracker, localDate } from './cardTracker'
import { isMade, type MovesModel } from './moves'

/**
 * What someone moved by hand, as the bank shows it, for the page to list before North moves any money. It's only facts:
 * nothing here says what any of it was for, or takes it off a move.
 */

/** One of them, by the pots it left and reached, as far as the bank shows. `byNorth`: North's own, left part-way, or `whole` but for nothing that's still asked for. `at`: ISO. */
export type HandMove = { key: string; at: string; pence: number; from?: string; to?: string; byNorth?: true; whole?: true }
/** `since`: the day it starts on, or of an older one still listed, unless there's nothing to move. `isNew`: someone has yet to say whether these did any of the moves. */
export type MovedByHand = { since?: string; moves: HandMove[]; isNew: boolean }
/** What's read here of a move North was asked for. */
export type NorthsMove = { process: MoveProcess; state: string; startedAt: string; bankMoves: readonly Pick<BankMove, 'sourceAccountId' | 'providerId'>[] }

const handMove = ({ key, at, pence, potId, otherPotId }: NamedMove): HandMove => {
  const [from, to] = pence < 0 ? [potId, otherPotId] : [undefined, potId]
  return { key, at, pence: Math.abs(pence), ...from ? { from } : {}, ...to ? { to } : {} }
}

/** What the bank may call a move someone made. `other` is one it doesn't say enough of. */
const MAYBE_BY_HAND: ReadonlySet<string> = new Set(['person', 'other'])

/**
 * For the Amex pot, whose moves are in its own account: what went into it, or out of a pot with money to move, that North
 * hasn't counted, and anything out of it but the card's payment. A refund moved back early is counted against money already
 * moved, so its pot asks again, and only that line says why. It starts on the day of North's last Amex moves, or else of
 * the oldest purchase to move. North's own money left part-way is there whenever it left, or the whole move would be asked
 * for again with nothing said. What's newer than the last answer stays until someone answers, though the start day moves
 * on: before the first answer only North's own does, as nothing says how far back to look. `document` has the bank applied.
 */
export function cardByHand(document: BudgetDocument, data: AccountData, model: MovesModel, norths: readonly NorthsMove[]): MovedByHand {
  const tracker = cardTracker(document), hub = tracker.cards.find(card => card.setAside)?.setAside?.potId
  const rows = [...model.accounts.flatMap(account => account.rows), ...model.backTo].filter(row => (!isMade(row) || row.tickId) && !row.transfer)
  if (!hub || !rows.length) return { moves: [], isNew: false }
  const dates = new Map<string, string>()
  for (const row of rows) {
    const potId = model.backTo.includes(row) ? hub : row.destination.kind === 'pot' ? row.destination.potId : '', oldest = row.items.map(item => item.transaction.date).sort()[0]!
    if (!dates.has(potId) || oldest < dates.get(potId)!) dates.set(potId, oldest)
  }
  const last = norths.filter(move => move.process === 'amex' && move.bankMoves.length).map(move => move.startedAt).sort().at(-1)
  const since = last ? localDate(new Date(last)) : [...dates.values()].sort()[0]!
  const seen = document.byHandSeen?.amex
  const uncounted = new Set(tracker.movedAhead?.uncounted), settling = new Set(norths.filter(({ state }) => state !== 'left').flatMap(move => move.bankMoves.map(row => row.providerId)))
  const isHalf = ({ moves }: NamedMove) => moves.length === 1 && !!moves[0]!.northHalf
  // An answer given while its pot had nothing to tick doesn't settle North's own once it has.
  const keyOf = (move: NamedMove) => !isHalf(move) || dates.has(move.potId!) || !isUnseen(document, 'amex', { ...move, byNorth: true }) ? move.key : `${move.key}:nothing-to-tick`
  const isListed = (move: NamedMove): boolean => {
    const [first] = move.moves, { answer, name } = move, isOpen = !name || !!move.learned, day = localDate(new Date(move.at))
    if (isHalf(move)) return !settling.has(first!.providerId) && (dates.get(move.potId!)! <= day || isUnseen(document, 'amex', { ...move, key: keyOf(move), byNorth: true }))
    if (day < since && !(seen && move.at > seen) || move.moves.every(isByNorth) || move.moves.some(row => row.accepted || !MAYBE_BY_HAND.has(row.label))) return false
    if (move.potId === hub && move.pence < 0) return name !== 'pay-card' && !(answer?.kind === 'planned' && 'statementKey' in answer)
    if (answer && !move.learned && answer.kind !== 'ask') return false
    if (move.potId === hub || move.otherPotId === hub) return isOpen || uncounted.has(recordId(move.provider, recordKey(move, data, hub)))
    return move.pence < 0 && dates.has(move.potId!) && (isOpen || name === 'between-pots')
  }
  const moves = nameMoves(document, data).filter(isListed).map((move): HandMove => ({ ...handMove(move), key: keyOf(move), ...isHalf(move) ? { byNorth: true as const } : {} }))
  return { since: [since, ...moves.map(move => localDate(new Date(move.at)))].sort()[0]!, moves, isNew: moves.some(move => isUnseen(document, 'amex', move)) }
}

/** A name that says who moved it or where it went, and not that a payday step counts it. */
const UNCOUNTED: ReadonlySet<string | undefined> = new Set([undefined, 'between-pots', 'covered-by-tick'])

/**
 * For a payday's moves on one screen: what went into their pots by hand, or out of one that gives money back, since `since`,
 * the first day money counts towards this payday, and that no step counts. It's only shown. North's own move that no step
 * counts, whenever it was made, is asked about before North makes any more in that account, or it could make it twice.
 */
export function paydayByHand(document: BudgetDocument, data: AccountData, since: string, steps: readonly { potId: string; accountId: string; back?: boolean }[]): MovedByHand {
  const hub = cardTracker(document).cards.find(card => card.setAside)?.setAside?.potId, accounts = new Set(steps.map(step => step.accountId))
  const isIn = (potId: string | undefined) => accounts.has(document.budget.pots.find(pot => pot.id === potId)?.accountId ?? '')
  const moves = nameMoves(document, data).flatMap((move): HandMove[] => {
    const { name, answer, learned, potId, otherPotId } = move, day = localDate(new Date(move.at)), row = handMove(move), isSaid = !!answer && !learned && answer.kind !== 'ask'
    if (hub && [potId, otherPotId].includes(hub)) return []
    if (move.moves.every(each => each.byNorth)) {
      const isCounted = isSaid ? answer.kind === 'planned' && 'stepKey' in answer : name === 'payday'
      return isIn(potId) && !isCounted && (day >= since || isUnseen(document, 'payday', { ...row, byNorth: true })) ? [{ ...row, byNorth: true, whole: true }] : []
    }
    if (day < since || isSaid || !UNCOUNTED.has(name) && !learned || move.moves.some(each => each.accepted || isByNorth(each) || !MAYBE_BY_HAND.has(each.label))) return []
    return steps.some(step => step.potId === (step.back ? row.from : row.to)) ? [row] : []
  })
  return { since: [since, ...moves.map(move => localDate(new Date(move.at)))].sort()[0]!, moves, isNew: moves.some(move => move.byNorth && isUnseen(document, 'payday', move)) }
}
