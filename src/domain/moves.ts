import type { BudgetDocument } from './budgetDocument'
import { loopMoveRows } from './cardLoop'
import { refreshSettled } from './cardStatements'
import { cardTracker, destinationKey, localDate, type CardAccount, type CardTransaction, type MovedLine, type SetAsideMove } from './cardTracker'
import type { BudgetDestination } from './monthlyBudget'
import { movesByPot, recordMove, undoMove } from './setAside'

/**
 * Moves: the money to move into the Amex pot, one row per pot or account it comes
 * from, grouped by account with the Amex pot's own account first, and any money going back out of the pot ("Back to").
 * Built on `toMove`, `movesByPot` and `recordMove`: a tick is a set-aside move of that row's pot, and Moved records the
 * rest in one move. Who ticked it and when ride on the move.
 */

export type MoveRow = {
  /** The destination key of the pot or account the money comes from (or goes back to). */
  key: string
  destination: BudgetDestination
  label: string
  /** Always positive: into the Amex pot for `accounts`' rows, back out of it for `backTo`'s. */
  pence: number
  /** The transactions it covers ("2 transactions ▸"). */
  items: Array<{ transaction: CardTransaction; pence: number }>
  /** From another account than the Amex pot's: a bank transfer. */
  transfer: boolean
  tickedBy?: string
  tickedAt?: string
  /** The move a tick recorded, for unticking it. */
  tickId?: string
}
export type MovesAccount = { accountId: string; name: string; rows: MoveRow[] }
/**
 * `totalPence`: this round's net into the Amex pot, ticked rows included: `intoPence` less `backPence`, what the Back to
 * rows take out. `homeAccountId` is the Amex pot's own account, which a transfer from another account goes to.
 */
export type MovesModel = { accounts: MovesAccount[]; totalPence: number; intoPence: number; backPence: number; backTo: MoveRow[]; homeAccountId?: string }

/** The card whose pot the moves go into: the one paid from a pot. */
const potCard = (document: Pick<BudgetDocument, 'card'>): CardAccount | undefined => cardTracker(document).cards.find(card => card.setAside)

/** This round's ticks: rows ticked today, since the last Moved. A later day, or Moved, starts a fresh round. */
function roundTicks(moves: readonly SetAsideMove[], cardId: string, today: string): SetAsideMove[] {
  const mine = moves.filter(move => move.cardId === cardId)
  const lastAll = mine.reduce((index, move, at) => move.ticked ? index : at, -1)
  return mine.slice(lastAll + 1).filter(move => move.ticked && localDate(new Date(move.at)) === today)
}

export function movesModel(document: BudgetDocument, today: string): MovesModel {
  const card = potCard(document)
  const potId = card?.setAside?.potId
  if (!card || !potId) return { accounts: [], totalPence: 0, intoPence: 0, backPence: 0, backTo: [] }
  const tracker = cardTracker(document)
  const pots = document.budget.pots
  const accountOf = (destination: BudgetDestination) => destination.kind === 'account' ? destination.accountId : pots.find(pot => pot.id === destination.potId)?.accountId
  const home = pots.find(pot => pot.id === potId)?.accountId
  const nameOf = (destination: BudgetDestination) => destination.kind === 'pot'
    ? pots.find(pot => pot.id === destination.potId)?.name ?? 'A pot'
    : document.budget.accounts.find(account => account.id === destination.accountId)?.name ?? 'An account'
  const pending = movesByPot(document, loopMoveRows(document, card.id, today), potId)
  const rows: MoveRow[] = pending.map(move => ({ key: move.key, destination: move.destination, label: nameOf(move.destination), pence: Math.abs(move.pence), items: move.items, transfer: move.transfer }))
  const backTo = rows.filter((_, index) => pending[index]!.pence < 0)
  const into = rows.filter((_, index) => pending[index]!.pence > 0)
  // Rows ticked this round stay in view, marked, unless more has been sorted to that pot since.
  const byId = new Map(tracker.transactions.map(row => [row.id, row]))
  const ticked = new Map<string, MoveRow>()
  for (const move of roundTicks(tracker.moves ?? [], card.id, today)) {
    if (rows.some(row => row.key === move.ticked)) continue
    const items = move.transactions.flatMap(row => {
      const pence = row.lines.filter(line => destinationKey(line.destination) === move.ticked).reduce((sum, line) => sum + line.amountPence, 0)
      const transaction = byId.get(row.transactionId)
      return transaction && pence ? [{ transaction, pence }] : []
    })
    const pence = items.reduce((sum, item) => sum + item.pence, 0)
    const destination = move.transactions.flatMap(row => row.lines).find(line => destinationKey(line.destination) === move.ticked)?.destination
    if (!destination || !pence) continue
    // A pot ticked twice in a round (more sorted to it in between) is one row: the sum, with the latest tick.
    const earlier = ticked.get(move.ticked!)
    const signed = pence + (earlier ? (earlier.pence * (backTo.includes(earlier) ? -1 : 1)) : 0)
    const row: MoveRow = { key: move.ticked!, destination, label: nameOf(destination), pence: Math.abs(signed), items: [...earlier?.items ?? [], ...items], transfer: accountOf(destination) !== home, tickedAt: move.at, tickId: move.id, ...move.by ? { tickedBy: move.by } : {} }
    for (const list of [into, backTo]) { const at = earlier ? list.indexOf(earlier) : -1; if (at >= 0) list.splice(at, 1) }
    ;(signed < 0 ? backTo : into).push(row)
    ticked.set(row.key, row)
  }
  const accountIds = [...new Set(into.map(row => accountOf(row.destination) ?? ''))]
  const people = document.household.adults.map(person => person.id)
  const rank = (accountId: string) => {
    if (accountId === home) return [0, 0]
    const owners = document.budget.accounts.find(account => account.id === accountId)?.ownerPersonIds ?? []
    return owners.length > 1 ? [1, 0] : owners.length === 1 ? [2, people.indexOf(owners[0]!)] : [3, 0]
  }
  accountIds.sort((a, b) => { const [ga, pa] = rank(a), [gb, pb] = rank(b); return ga! - gb! || pa! - pb! || a.localeCompare(b) })
  const accounts = accountIds.map(accountId => ({
    accountId,
    name: document.budget.accounts.find(account => account.id === accountId)?.name ?? '',
    rows: into.filter(row => (accountOf(row.destination) ?? '') === accountId).sort((a, b) => b.pence - a.pence),
  }))
  const intoPence = into.reduce((sum, row) => sum + row.pence, 0), backPence = backTo.reduce((sum, row) => sum + row.pence, 0)
  return { accounts, totalPence: intoPence - backPence, intoPence, backPence, backTo, ...home ? { homeAccountId: home } : {} }
}

/** Record `ids`' moves, stamped with who; then re-check the bills they settle. Undo takes the move back out. */
function record(document: BudgetDocument, cardId: string, ids: readonly string[], by: string, now: Date, skip: ReadonlySet<string>, ticked?: string) {
  const id = crypto.randomUUID()
  const recorded = recordMove(document, cardId, ids, now, id, skip)
  if (recorded === document) return { document, id: null }
  const tracker = cardTracker(recorded)
  const moves = tracker.moves!.map(move => move.id === id ? { ...move, ...by ? { by } : {}, ...ticked ? { ticked } : {} } : move)
  const keys = [...new Set(tracker.transactions.filter(row => ids.includes(row.id)).map(row => row.statementKey))]
  const next = keys.reduce((current, key) => refreshSettled(current, key, now), { ...recorded, card: { ...tracker, moves } })
  return { document: next, id }
}

/** Undo a recorded move, re-checking the bills it touched. */
function unrecord(document: BudgetDocument, moveId: string): BudgetDocument {
  const tracker = cardTracker(document)
  const move = tracker.moves?.find(row => row.id === moveId)
  if (!move) return document
  const ids = new Set(move.transactions.map(row => row.transactionId))
  const keys = [...new Set(tracker.transactions.filter(row => ids.has(row.id)).map(row => row.statementKey))]
  return keys.reduce((current, key) => refreshSettled(current, key, new Date(move.at)), undoMove(document, moveId))
}

/** Moved: everything still to move on `today` (the page's day) goes in one move, recorded as `by` at `now`. Undo restores the document. */
export function tickAllMoves(document: BudgetDocument, by: string, now: Date, today = localDate(now)): { document: BudgetDocument; undo: (current: BudgetDocument) => BudgetDocument } {
  const card = potCard(document)
  if (!card) return { document, undo: current => current }
  const ids = loopMoveRows(document, card.id, today).map(row => row.transaction.id)
  const result = record(document, card.id, ids, by, now, new Set())
  return { document: result.document, undo: current => result.id ? unrecord(current, result.id) : current }
}

/**
 * One row ticked as you go: that pot's or account's share moves now; the other rows stay to move. Rows sorted only to the
 * Amex pot itself need no step, so they're recorded with it: once every row is ticked, nothing is left to move.
 */
export function tickMove(document: BudgetDocument, key: string, by: string, now: Date, today = localDate(now)): BudgetDocument {
  const card = potCard(document)
  const potId = card?.setAside?.potId
  if (!card || !potId) return document
  const rows = loopMoveRows(document, card.id, today)
  const intoPot = (line: MovedLine) => line.destination.kind === 'pot' && line.destination.potId === potId
  const others = new Set(rows.flatMap(row => row.lines.map(line => destinationKey(line.destination))).filter(other => other !== key))
  const ids = rows.filter(row => row.lines.some(line => destinationKey(line.destination) === key)).map(row => row.transaction.id)
  const potOnly = rows.filter(row => row.lines.every(intoPot) && !ids.includes(row.transaction.id))
  const result = record(document, card.id, ids, by, now, others, key)
  if (!result.id || !potOnly.length) return result.document
  const tracker = cardTracker(result.document)
  const moves = tracker.moves!.map(move => move.id === result.id ? { ...move, transactions: [...move.transactions, ...potOnly.map(row => ({ transactionId: row.transaction.id, lines: row.lines }))] } : move)
  return { ...result.document, card: { ...tracker, moves } }
}

/** Untick a row ticked as you go: its move is taken back, so it's to move again. */
export const untickMove = (document: BudgetDocument, tickId: string): BudgetDocument => unrecord(document, tickId)
