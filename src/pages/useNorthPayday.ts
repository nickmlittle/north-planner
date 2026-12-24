import { isStaleStep } from '../domain/bankMakes'
import { seeByHand } from '../domain/byHandSeen'
import type { BudgetDocument } from '../domain/budgetDocument'
import { paydayByHand, type MovedByHand } from '../domain/movedByHand'
import { isOut, movedByNorth, type AskedMove, type ListedMove } from '../domain/northMoves'
import { copyPenceOf, toMake } from '../domain/paydayFlow'
import { isPaydayOpen, isTicked, northsPayday, paydayFrom } from '../domain/paydayMoves'
import type { PaydayStepLine } from '../domain/sectionsModel'
import { useBank } from '../state/bank'
import { moveEnds } from '../state/bankRows'
import { useSharedEditing } from '../state/sharedEditing'
import type { BankCheck } from '../state/useBankCheck'
import { useMoveList, type MoveListControls } from '../state/useMoveList'
import { shortAccountLabels } from './budgetLabels'

/** Where a payday move goes: into a linked pot, from its account. */
export type PaydayPlace = { accountId: string; potId: string }
/** One North could make. `early`: its money hasn't arrived, or it can't be asked for now. `ticked`: by a person, so any more is theirs to make. */
export type PaydayMove = PaydayPlace & { key: string; /** What's left of it. */ pence: number; is: 'todo' | 'early' | 'ticked' | 'made' }

export type NorthPayday = {
  /** North has moves here, now or once their money is in. If not, the page is as it is without it. */
  active: boolean
  list: MoveListControls
  /** What has come of one, or what it can do. Nothing for one that can't be asked for now. */
  of: (key: string) => ListedMove | undefined
  /** It waits for its money, or for the bank to be read. */
  isEarly: (key: string) => boolean
  /** A person ticked it, and can untick it here. */
  hasTick: (key: string) => boolean
  /** On a list with North's, it stays with the person: over a limit, or the rest of one they ticked. */
  isTheirs: (key: string) => boolean
  /** How many North can move now, with nothing in the way of any. */
  canMove: number
  placeOf: (move: Pick<ListedMove, 'key' | 'transfer'>) => PaydayPlace | undefined
  /** What a pot or an account is called, by its ID here or, for one that isn't linked now, at the bank. */
  nameOf: (id: string) => string
  /** What was moved by hand, to show over the list. */
  byHand?: MovedByHand
  /** It's asking what's already done, for money of its own that this payday doesn't count. */
  isAsking: boolean
  /** Someone has said what's done. */
  answer: (current: BudgetDocument) => BudgetDocument
  /** With this one ticked there's nothing left to ask about. */
  isLastAsked: (key: string) => boolean
  /** The list has something of its own to press under it, so the page's way on isn't the main button. */
  hasPress: boolean
  /** Who else had North make a move the bank shows, made at `at`. */
  movedBy: (place: PaydayPlace, at: string) => string | undefined
}

/** Whether the viewer has moving money turned on, for amounts that then have to follow the plan. */
export function useMovesMoney(): boolean {
  const rows = useBank()?.rows, scope = useSharedEditing()?.scope
  return !!scope && !rows?.stopped && !!rows?.transfers?.onAdultIds.includes(scope.adultId)
}
/** Whether "Leave it at" is saved so that North doesn't offer the rest: once either adult has moving money turned on. */
export function useMarksTicks(): boolean {
  const rows = useBank()?.rows
  return !rows?.stopped && !!rows?.transfers?.onAdultIds.length
}
/** A step into a linked pot, as `useNorthPayday` takes it. `isWaiting`: for money that hasn't arrived. */
export const paydayMove = (document: BudgetDocument, step: PaydayStepLine, check: BankCheck, isWaiting: boolean): PaydayMove => ({
  key: step.id, pence: toMake(step) ? copyPenceOf(step) : 0, accountId: step.from, potId: step.to,
  is: isTicked(step.ticked) ? 'ticked' : !toMake(step) ? 'made' : isWaiting || isStaleStep(document, step, check.stale) ? 'early' : 'todo',
})

/**
 * The payday moves North can make on one screen (`useMoveList`). `person` is whose they are, or the household. One is asked
 * for only once its money is in, while the bank can be read, and on the days the bank's record counts towards this payday.
 * The household's payday moves are one list to the server, so a screen follows only those in the accounts it shows.
 */
export function useNorthPayday(document: BudgetDocument, month: string, today: string, check: BankCheck, person: string, moves: readonly PaydayMove[]): NorthPayday {
  const bank = useBank(), scope = useSharedEditing()?.scope, rows = bank?.rows, transfers = scope && rows?.transfers, on = useMovesMoney() && !transfers?.kept
  const from = paydayFrom(document, month, person), isOpen = isPaydayOpen(document, month, person, today), moved = check.moved(month)
  const endsOf = ({ accountId, potId }: PaydayPlace) => rows && scope ? moveEnds(rows, document, scope, { kind: 'account', accountId }, { kind: 'pot', potId }) : { way: 'theirs' as const }
  const norths = rows ? northsPayday(rows, moves) : []
  /** Shown whatever has changed since, because it may have gone. */
  const hasOut = (ends: Pick<AskedMove, 'from' | 'to'>) => norths.some(({ transfer: row }) => isOut(row) && row.from.sourceId === ends.from?.sourceId && row.to.sourceId === ends.to?.sourceId)
  const asked = moves.flatMap((move): AskedMove[] => {
    const ends = endsOf(move), at = moved.get(move.key)?.at
    // One left to the person on an earlier payday is asked for again on this one.
    const movedAt = [...at ? [at] : [], ...from ? [new Date(`${from}T00:00`).toISOString()] : []].sort().at(-1)
    return move.is === 'todo' && isOpen || (move.is === 'todo' || move.is === 'early') && hasOut(ends) ? [{ key: move.key, pence: move.pence, ...ends, ...movedAt ? { movedAt } : {} }] : []
  })
  const byHand = on && isOpen && from && bank && moves.length ? paydayByHand(document, bank.data, month, from, moves, norths) : undefined
  const list = useMoveList('payday', asked, today, { made: isOpen && moves.some(move => move.is === 'made' || move.is === 'ticked'), asks: !!byHand?.isNew, listed: byHand?.moves.map(move => move.key).join(' ') ?? '', ticked: moves.filter(move => move.is === 'ticked').length, ours: transfer => norths.some(move => move.transfer === transfer) })
  const canReach = on && isOpen && moves.some(move => { const { way } = endsOf(move); return way === 'open' || way === 'approve-again' }), active = canReach || list.shown || !!list.unread && moves.length > 0
  const of = (key: string) => active ? list.moves.find(move => move.key === key) : undefined, has = (is: PaydayMove['is'], least = 0) => (key: string) => active && moves.some(move => move.key === key && move.is === is && move.pence >= least)
  const all = [...list.moves, ...list.extra], inTheWay = !!list.notice || all.some(move => !['todo', 'plain', 'yours'].includes(move.is)), ticked = (least?: number) => (key: string) => on && has('ticked', least)(key)
  return {
    active, list, of, hasTick: ticked(), isEarly: key => has('early')(key) && !of(key), isTheirs: key => of(key)?.is === 'yours' || ticked(1)(key), canMove: inTheWay ? 0 : all.filter(move => move.is === 'todo').length,
    placeOf: move => moves.find(row => row.key === move.key) ?? norths.find(({ transfer }) => transfer === move.transfer),
    nameOf: id => (document.budget.pots.find(row => row.id === id) ?? rows?.pots.find(row => row.id === id))?.name ?? shortAccountLabels(document.budget.accounts, document.household.adults).get(id) ?? 'a pot',
    ...active && byHand?.moves.length ? { byHand } : {}, isAsking: list.button?.kind === 'answer',
    answer: current => byHand ? seeByHand(current, 'payday', byHand.moves) : current,
    isLastAsked: key => list.button?.kind === 'answer' && list.moves.every(move => move.key === key || move.is === 'yours' || move.is === 'plain'),
    hasPress: active && list.shown && (!!list.button || list.notice?.kind === 'approve-again' && !list.notice.by && !!list.connection),
    movedBy: (place, at) => { const who = movedByNorth(transfers, endsOf(place), at); return who === scope?.adultId ? undefined : who },
  }
}
