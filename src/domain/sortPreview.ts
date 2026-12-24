import { isFromBeforeLink } from './bankRecords'
import type { BudgetDocument } from './budgetDocument'
import { cardLoop, loopCard, loopMoveRows } from './cardLoop'
import { amexPotIds, transactionsToSort } from './cardSorting'
import { monthSpending, type DestinationSpending, type MonthSpending } from './cardSpending'
import { cardTracker, destinationKey, localDate, monthOf, withSort, type CardTransaction } from './cardTracker'
import { untickMove } from './moves'
import type { BudgetDestination } from './monthlyBudget'
import { potBalance } from './potBalances'
import { potGroup } from './potKinds'
import { limitLeft, lowPot } from './potLeft'

/**
 * What Sort's rows would do to the pots and to the move into the Amex pot, worked out on a copy of the budget with them
 * placed. Read-only: nothing here is recorded.
 */

/** A row and where it would go: its suggestion, or the pot chosen while the row is open. */
export type Placement = { id: string; destination: BudgetDestination }

export type SortPot = {
  /** The pot in a month: a late row counts in its own month. */
  key: string
  potId: string
  name: string
  month: string
  /** `joint`, a person's id, or `needs-owner` (`accountOwner`). */
  owner: string
  /** `plan`: spent against what's planned. `unplanned`: nothing planned this month. `held`: holds money for bills or saving. */
  kind: 'plan' | 'unplanned' | 'held'
  plannedPence: number
  /** Left before the placements, and with them, never more than the pot holds (`potLeft`). Negative is over. */
  beforePence: number
  leftPence: number
  /** How much more a linked pot owes the Amex pot than it holds, with the placements, as Home shows it. */
  shortPence?: number
  /** A held pot's spare with the placements, once its balance is checked. */
  sparePence?: number
  /** The current month only: how much of it has gone, and the days left with today. */
  gone?: number
  daysLeft?: number
  /** The placements into this pot. */
  takes: Array<{ id: string; description: string; pence: number }>
  /** The pot worth watching whatever is placed: the household's biggest tracked plan. */
  watched: boolean
}

type Money = Pick<BudgetDocument, 'budget' | 'card' | 'household' | 'ticks'>

/** The budget as it would be with these rows placed. */
export function withPlacements<T extends Pick<BudgetDocument, 'card'>>(document: T, placements: readonly Placement[]): T {
  if (!placements.length) return document
  const tracker = cardTracker(document)
  const to = new Map(placements.map(row => [row.id, row.destination]))
  return { ...document, card: { ...tracker, transactions: tracker.transactions.map(row => {
    const destination = to.get(row.id)
    return destination && row.kind !== 'payment' ? withSort(row, { lines: [{ amountPence: row.amountPence, destination }], by: 'person', at: '' }) : row
  }) } }
}

/** Whose an account is: `joint`, the one adult's id, or `needs-owner` when nobody in the household has it. */
export function accountOwner(document: Pick<BudgetDocument, 'budget' | 'household'>, accountId: string | undefined): string {
  const owners = document.budget.accounts.find(account => account.id === accountId)?.ownerPersonIds ?? []
  if (owners.length > 1) return 'joint'
  return document.household.adults.some(adult => adult.id === owners[0]) ? owners[0]! : 'needs-owner'
}

const tracked = (document: Money, row: DestinationSpending) => row.destination.kind === 'pot' && row.plannedPence > 0 && potGroup(document, row.destination.potId) === 'tracked'

/** The household's biggest tracked plan this month, or the biggest of anyone's when no joint pot is tracked. */
function watchedPot(document: Money, figures: MonthSpending): string | undefined {
  const rows = figures.rows.filter(row => tracked(document, row)).sort((a, b) => Number(b.group === 'joint') - Number(a.group === 'joint') || b.plannedPence - a.plannedPence)
  return rows[0]?.destination.kind === 'pot' ? rows[0].destination.potId : undefined
}

/**
 * The pots Sort shows: the watched pot, the pots the placements go into, and the pots `placed` rows went into. `moving`,
 * the rows the move into the Amex pot covers, adds the tracked pots it takes from this month. Joint first, then `person`'s, then anyone
 * else's; within an owner the watched pot leads, then by name.
 */
export function sortPots(document: Money, { placements = [], placed = [], moving = [], person, today }: { placements?: readonly Placement[]; placed?: readonly string[]; moving?: readonly string[]; person: string; today: string }): SortPot[] {
  const tracker = cardTracker(document)
  const rows = new Map(tracker.transactions.map(row => [row.id, row]))
  const amex = amexPotIds(document)
  const after = withPlacements(document, placements)
  const thisMonth = monthOf(today)
  const months = new Map<string, { before: MonthSpending; after: MonthSpending }>()
  const figures = (month: string) => {
    let found = months.get(month)
    if (!found) { const before = monthSpending(document, month, today); found = { before, after: placements.length ? monthSpending(after, month, today) : before }; months.set(month, found) }
    return found
  }
  const watched = watchedPot(document, figures(thisMonth).before)
  const wanted = new Map<string, { month: string; potId: string; takes: SortPot['takes'] }>()
  const want = (month: string, destination: BudgetDestination, take?: SortPot['takes'][number]) => {
    if (destination.kind !== 'pot' || amex.has(destination.potId)) return
    const key = `${month}:${destination.potId}`
    const entry = wanted.get(key) ?? { month, potId: destination.potId, takes: [] }
    if (take) entry.takes.push(take)
    wanted.set(key, entry)
  }
  if (watched) want(thisMonth, { kind: 'pot', potId: watched })
  for (const { id, destination } of placements) { const row = rows.get(id); if (row) want(monthOf(row.date), destination, { id, description: row.description, pence: row.amountPence }) }
  for (const id of placed) { const row = rows.get(id); for (const line of row?.sort?.lines ?? []) want(monthOf(row!.date), line.destination) }
  for (const id of moving) {
    const row = rows.get(id)
    if (row && monthOf(row.date) === thisMonth) for (const { destination } of row.sort?.lines ?? []) if (destination.kind === 'pot' && potGroup(document, destination.potId) === 'tracked') want(thisMonth, destination)
  }
  const rank = (owner: string) => owner === 'joint' ? 0 : owner === person ? 1 : owner === 'needs-owner' ? Infinity : 2 + document.household.adults.findIndex(adult => adult.id === owner)
  return [...wanted].flatMap(([key, { month, potId, takes }]): SortPot[] => {
    const pot = document.budget.pots.find(row => row.id === potId)
    const shown = figures(month)
    const row = shown.after.rows.find(item => item.key === `pot:${potId}`)
    if (!pot || !row) return []
    const before = shown.before.rows.find(item => item.key === `pot:${potId}`)
    const kind = potGroup(document, potId) !== 'tracked' ? 'held' : row.plannedPence > 0 ? 'plan' : 'unplanned'
    const left = limitLeft(after, potId, row.leftPence, month, today)
    const spare = kind === 'held' ? potBalance(after, potId, today).freePence : undefined
    return [{
      key, potId, name: pot.name, month, owner: accountOwner(document, pot.accountId), kind, plannedPence: row.plannedPence,
      beforePence: limitLeft(document, potId, before?.leftPence ?? row.plannedPence, month, today).leftPence, leftPence: left.leftPence, ...kind === 'plan' && lowPot(left) === 'short' ? { shortPence: left.shortPence! } : {}, ...spare !== undefined ? { sparePence: spare } : {},
      ...month === thisMonth ? { gone: shown.after.day / shown.after.daysInMonth, daysLeft: shown.after.daysLeft + 1 } : {},
      takes, watched: potId === watched && month === thisMonth,
    }]
  }).sort((a, b) => (a.owner === b.owner ? 0 : rank(a.owner) - rank(b.owner)) || Number(b.watched) - Number(a.watched) || a.name.localeCompare(b.name, 'en-GB') || b.month.localeCompare(a.month))
}

export type SortMove = {
  /** Sorted and not in the Amex pot yet. Negative goes back out of it. */
  nowPence: number
  /** The same with every row left to sort placed. Waiting rows stay out. */
  allPence: number
  /** The rows `nowPence` covers. */
  ids: string[]
}

/** The move into the Amex pot as it is, and as it would be with the rows left to sort placed. Undefined without an Amex pot. */
export function sortMove(document: Money, today: string): SortMove | undefined {
  const tracker = cardTracker(document)
  const card = loopCard(tracker)
  if (!card?.setAside) return undefined
  // Whichever pot a row goes to, the move is the same: what it took has to reach the Amex pot.
  const rest = transactionsToSort(tracker).filter(row => row.cardId === card.id).map(row => ({ id: row.id, destination: { kind: 'account' as const, accountId: card.payFromAccountId } }))
  const pence = (from: Money) => cardLoop(from, today)?.toMovePence ?? 0
  const potKey = `pot:${card.setAside.potId}`
  const ids = loopMoveRows(document, card.id, today).filter(row => row.lines.some(line => destinationKey(line.destination) !== potKey)).map(row => row.transaction.id)
  const nowPence = pence(document)
  return { nowPence, allPence: rest.length ? pence(withPlacements(document, rest)) : nowPence, ids }
}

export type MoveRound = { pence: number; ids: string[]; undo: (current: BudgetDocument) => BudgetDocument }

/**
 * Today's latest round of moves: one Moved, with the pots ticked one at a time before it, or the pots ticked since the
 * last one. Undo takes all of it back, so it's to move again.
 */
export function lastMoveRound(document: BudgetDocument, today: string): MoveRound | undefined {
  const tracker = cardTracker(document)
  const card = loopCard(tracker)
  if (!card?.setAside) return undefined
  const made = (tracker.moves ?? []).filter(move => move.cardId === card.id && !isFromBeforeLink(move) && localDate(new Date(move.at)) === today)
  let start = made.length - 1
  while (start > 0 && made[start - 1]!.ticked) start -= 1
  const round = made.slice(Math.max(0, start))
  if (!round.length) return undefined
  const potKey = `pot:${card.setAside.potId}`
  const moved = round.flatMap(move => move.transactions).map(row => ({ id: row.transactionId, pence: row.lines.filter(line => destinationKey(line.destination) !== potKey).reduce((sum, line) => sum + line.amountPence, 0) })).filter(row => row.pence !== 0)
  const moves = round.map(move => move.id).reverse()
  return { pence: moved.reduce((sum, row) => sum + row.pence, 0), ids: [...new Set(moved.map(row => row.id))], undo: current => moves.reduce(untickMove, current) }
}

/** Whether a row can be placed in place, in one pot. A refund, a split or a pair that cancels out needs its own choices. */
export const placesInOne = (row: Pick<CardTransaction, 'kind' | 'sort'>) => row.kind === 'purchase' && (row.sort?.lines.length ?? 1) === 1 && !row.sort?.lines[0]?.expectingBack
