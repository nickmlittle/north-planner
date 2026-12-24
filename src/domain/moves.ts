import { bankMakesCardMove, bankPays, isStaleCardMove, NO_POTS } from './bankMakes'
import { isFromBank, isFromBeforeLink } from './bankRecords'
import type { BudgetDocument } from './budgetDocument'
import { loopMoveRows } from './cardLoop'
import { refreshSettled } from './cardStatements'
import { cardTracker, destinationKey, localDate, monthOf, parseStatementKey, type CardAccount, type CardTracker, type CardTransaction, type DismissedMove, type MovedLine, type SetAsideMove } from './cardTracker'
import { frontedRows } from './fronts'
import type { BudgetDestination } from './monthlyBudget'
import { accountOf as accountIn, billPaid, dismissedParts, movesByPot, undoMove, usesSetAside, type ToMoveRow } from './setAside'

/**
 * Moves: the money to move into the Amex pot, one row per pot or account it comes
 * from, grouped by account with the Amex pot's own account first, and any money going back out of the pot ("Back to").
 * Built on `toMove` and `movesByPot`: a tick is a set-aside move of that row's pot, and Moved records the rest in one
 * move. Who ticked it and when ride on the move.
 *
 * What an open row shows is what someone moves at the bank, so it's what a tick records. The page holds each open row
 * from when it's first shown (`holdRows`) until that pot is moved, here or by someone else; what's sorted there
 * meanwhile stays to move.
 *
 * A row between linked pots is the bank's to record: its moves show as done for the day they're made, or as part of an
 * open row. Moves offers a tick for one only while North can move money, for what the bank can't show was for it.
 *
 * A purchase stays here once its bill is paid, until it's moved or marked as covered another way (`dismissMove`).
 */

/** A transaction in a row. `paidBill`: the month (YYYY-MM) of its bill, once that's paid. */
export type MoveItem = { transaction: CardTransaction; pence: number; paidBill?: string }

export type MoveRow = {
  /** The destination key of the pot or account the money comes from (or goes back to). */
  key: string
  destination: BudgetDestination
  label: string
  /** Always positive: into the Amex pot for `accounts`' rows, back out of it for `backTo`'s. */
  pence: number
  /** The transactions it covers ("2 transactions ▸"). */
  items: MoveItem[]
  /** From another account than the Amex pot's: a bank transfer. */
  transfer: boolean
  tickedBy?: string
  tickedAt?: string
  onLinked?: true
  /** The move a tick recorded, for unticking it. */
  tickId?: string
  /** On an open row, the moves that pot or account has had so far, and what its account had covered another way: a change since means someone else has dealt with it. */
  movedBy?: string
  /** The bank shows it made, at `tickedAt`. */
  fromBank?: true
  /** On an open row, what the bank has shown moved today, and when. */
  moved?: { pence: number; at: string }
  /** Moved before its purchases were sorted, so it covers no transactions yet. */
  ahead?: true
}
/** Nothing is left to move for it. */
export const isMade = (row: MoveRow): boolean => !!row.tickId || !!row.fromBank
/** The open rows as the page first showed them, by key. */
export type HeldRows = ReadonlyMap<string, MoveRow>
export type MovesAccount = { accountId: string; name: string; rows: MoveRow[] }
/**
 * `totalPence`: this round's net into the Amex pot, ticked rows included: `intoPence` less `backPence`, what the Back to
 * rows take out. Money moved ahead of its purchases isn't in them. `homeAccountId` is the Amex pot's own account, which a transfer from another account goes to.
 */
export type MovesModel = { accounts: MovesAccount[]; totalPence: number; intoPence: number; backPence: number; backTo: MoveRow[]; homeAccountId?: string; /** Some rows are left out: they rest on a linked pot that can't be asked for money now. */ isStale?: true; /** The totals are only what's still to move: the Amex pot is linked, and some has been moved. */ leftOnly?: true }

/** The card whose pot the moves go into: the one paid from a pot. */
const potCard = (document: Pick<BudgetDocument, 'card'>): CardAccount | undefined => cardTracker(document).cards.find(card => card.setAside)

/** This round's ticks: rows ticked today, since the last Moved. A later day, or Moved, starts a fresh round. */
function roundTicks(moves: readonly SetAsideMove[], cardId: string, today: string): SetAsideMove[] {
  const mine = moves.filter(move => move.cardId === cardId)
  const lastAll = mine.reduce((index, move, at) => move.ticked || isFromBank(move) ? index : at, -1)
  return mine.slice(lastAll + 1).filter(move => move.ticked && localDate(new Date(move.at)) === today)
}

const movesFor = (document: Pick<BudgetDocument, 'budget' | 'card'>, cardId: string, { key, destination }: Pick<MoveRow, 'key' | 'destination'>) => [
  ...(cardTracker(document).moves ?? []).filter(move => move.cardId === cardId && move.transactions.some(row => row.lines.some(line => destinationKey(line.destination) === key))),
  ...(cardTracker(document).dismissedMoves ?? []).filter(row => row.cardId === cardId && accountOf(document, row.destination) === accountOf(document, destination)),
].map(row => row.id).join(' ')
/** ISO: when money was last moved for purchases between this pot or account and the Amex pot, however it was. */
export const lastMovedAt = (document: Pick<BudgetDocument, 'card'>, key: string): string | undefined =>
  (cardTracker(document).moves ?? []).filter(move => move.transactions.some(row => row.lines.some(line => destinationKey(line.destination) === key))).map(move => move.at).sort((a, b) => Date.parse(a) - Date.parse(b)).at(-1)
/** The month of a transaction's bill, once it's paid. */
const paidBill = (tracker: CardTracker, transaction: CardTransaction) => {
  const closeDate = billPaid(tracker, transaction.statementKey) ? parseStatementKey(transaction.statementKey)?.closeDate : undefined
  return closeDate ? { paidBill: monthOf(closeDate) } : {}
}
const accountOf = (document: Pick<BudgetDocument, 'budget'>, destination: BudgetDestination) => accountIn(document.budget, destination)

/** Whether a row shown earlier can still be recorded: nobody has moved its pot since, and its transactions are all still on bills the Amex pot pays. */
function stillShown(document: BudgetDocument, cardId: string): (row: MoveRow) => boolean {
  const tracker = cardTracker(document)
  const card = tracker.cards.find(row => row.id === cardId), fronted = frontedRows(tracker)
  const on = new Set(tracker.transactions.filter(row => row.cardId === cardId && usesSetAside(card, row.statementKey) && !fronted.has(row.id)).map(row => row.id))
  return row => row.movedBy === movesFor(document, cardId, row) && !!accountOf(document, row.destination) && row.items.every(item => on.has(item.transaction.id))
}

/**
 * What's to move, less any transaction someone has sorted elsewhere since `held` showed it: it stays in the row that holds
 * it, and its new pot asks for it once that's sent. One still sorted as shown keeps all its parts.
 */
function toMoveBeside(document: BudgetDocument, cardId: string, today: string, held: readonly MoveRow[]): ToMoveRow[] {
  const shown = held.flatMap(row => row.items.map(item => ({ key: row.key, id: item.transaction.id, pence: item.pence })))
  return loopMoveRows(document, cardId, today).filter(({ transaction, lines }) => shown.every(part => part.id !== transaction.id
    || part.pence === lines.reduce((sum, line) => destinationKey(line.destination) === part.key ? sum + line.amountPence : sum, 0)))
}

const rowsOf = (model: MovesModel) => [...model.accounts.flatMap(account => account.rows), ...model.backTo]
/** Holds the open rows of what's on screen, for someone making them in their bank. `isHeld` leaves out the ones North makes, which must be for what's due now. The same map comes back when nothing changes. */
export function holdRows(held: HeldRows, model: MovesModel, isHeld: (row: MoveRow) => boolean = () => true): HeldRows {
  const open = rowsOf(model).filter(row => !isMade(row) && isHeld(row))
  return open.length === held.size && open.every(row => held.get(row.key) === row) ? held : new Map(open.map(row => [row.key, row]))
}

/** With `held`, its open rows are as they were first shown. Open rows that rest on `stale` pots are left out. */
export function movesModel(document: BudgetDocument, today: string, held: HeldRows = new Map(), stale: ReadonlySet<string> = NO_POTS): MovesModel {
  const card = potCard(document)
  const potId = card?.setAside?.potId
  if (!card || !potId) return { accounts: [], totalPence: 0, intoPence: 0, backPence: 0, backTo: [] }
  const tracker = cardTracker(document)
  const pots = document.budget.pots
  const home = pots.find(pot => pot.id === potId)?.accountId
  const nameOf = (destination: BudgetDestination) => destination.kind === 'pot'
    ? pots.find(pot => pot.id === destination.potId)?.name ?? 'A pot'
    : document.budget.accounts.find(account => account.id === destination.accountId)?.name ?? 'An account'
  const kept = held.size ? [...held.values()].filter(stillShown(document, card.id)) : []
  const pending = movesByPot(document, toMoveBeside(document, card.id, today, kept), potId)
  const open: MoveRow[] = [...kept, ...pending.filter(move => !kept.some(row => row.key === move.key))
    .map(move => ({ key: move.key, destination: move.destination, label: nameOf(move.destination), pence: Math.abs(move.pence), items: move.items.map(item => ({ ...item, ...paidBill(tracker, item.transaction) })), transfer: move.transfer, movedBy: movesFor(document, card.id, move) }))]
  const rows = open.filter(row => !isStaleCardMove(document, row.destination, stale))
  const comesBack = (row: MoveRow) => row.items.reduce((sum, item) => sum + item.pence, 0) < 0
  const backTo = rows.filter(comesBack)
  const into = rows.filter(row => !comesBack(row))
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
    const row: MoveRow = { key: move.ticked!, destination, label: nameOf(destination), pence: Math.abs(signed), items: [...earlier?.items ?? [], ...items], transfer: accountOf(document, destination) !== home, tickedAt: move.at, tickId: move.id, ...move.by ? { tickedBy: move.by } : {}, ...move.onLinked ? { onLinked: true } : {} }
    for (const list of [into, backTo]) { const at = earlier ? list.indexOf(earlier) : -1; if (at >= 0) list.splice(at, 1) }
    ;(signed < 0 ? backTo : into).push(row)
    ticked.set(row.key, row)
  }
  // What the bank shows moved today: part of a row still open, or a row that's done.
  const shown = new Map<string, { destination: BudgetDestination; items: MoveItem[]; at: string }>()
  for (const move of tracker.moves ?? []) if (move.cardId === card.id && isFromBank(move) && !isFromBeforeLink(move) && localDate(new Date(move.at)) === today) for (const { transactionId, lines } of move.transactions) for (const line of lines) {
    const key = destinationKey(line.destination), transaction = byId.get(transactionId), row = shown.get(key)
    if (!transaction || key === `pot:${potId}`) continue
    shown.set(key, { destination: line.destination, items: [...row?.items ?? [], { transaction, pence: line.amountPence }], at: row && row.at > move.at ? row.at : move.at })
  }
  for (const [key, { destination, items, at }] of shown) {
    const pence = items.reduce((sum, item) => sum + item.pence, 0), list = pence < 0 ? backTo : into
    if (!pence || ticked.has(key)) continue
    const index = list.findIndex(row => row.key === key), part = list[index]
    // The same row while nothing changes, for `holdRows`.
    if (part) list[index] = part.moved?.at === at && part.moved.pence === Math.abs(pence) ? part : { ...part, moved: { pence: Math.abs(pence), at } }
    else list.push({ key, destination, label: nameOf(destination), pence: Math.abs(pence), items, transfer: accountOf(document, destination) !== home, fromBank: true, tickedAt: at })
  }
  const early = tracker.movedAhead?.cardId === card.id ? tracker.movedAhead.from.map((row): MoveRow => ({ key: `ahead:${destinationKey(row.source)}`, destination: row.source, label: nameOf(row.source), pence: row.pence, items: [], transfer: accountOf(document, row.source) !== home, fromBank: true, tickedAt: row.at, ahead: true })) : []
  const both = [...into, ...backTo], leftOnly = bankPays(document) && both.some(row => isMade(row) && !row.onLinked) && !both.every(isMade)
  const sumOf = (list: readonly MoveRow[]) => list.reduce((sum, row) => leftOnly && isMade(row) ? sum : sum + row.pence, 0)
  const intoPence = sumOf(into), backPence = sumOf(backTo)
  // Only beside something else: by itself it leaves nothing to move.
  if (into.length || backTo.length) into.push(...early)
  const accountIds = [...new Set(into.map(row => accountOf(document, row.destination) ?? ''))]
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
    rows: into.filter(row => (accountOf(document, row.destination) ?? '') === accountId).sort((a, b) => Number(!!a.ahead) - Number(!!b.ahead) || b.pence - a.pence),
  }))
  return { accounts, totalPence: intoPence - backPence, intoPence, backPence, backTo, ...home ? { homeAccountId: home } : {}, ...rows.length < open.length ? { isStale: true as const } : {}, ...leftOnly ? { leftOnly } : {} }
}

/** The tracker with these left covered another way; none leaves no list. */
function withDismissed(tracker: CardTracker, dismissedMoves: DismissedMove[]): CardTracker {
  const next: CardTracker = { ...tracker, dismissedMoves }
  if (!dismissedMoves.length) delete next.dismissedMoves
  return next
}

/** Record `transactions` as one move, stamped with who; then re-check the bills they settle. Undo takes the move back out. */
function record(document: BudgetDocument, move: Omit<SetAsideMove, 'by' | 'ticked'>, by: string, ticked?: string): BudgetDocument {
  if (!move.transactions.length) return document
  const tracker = cardTracker(document), ids = new Set(move.transactions.map(row => row.transactionId))
  const moves = [...tracker.moves ?? [], { ...move, ...by ? { by } : {}, ...ticked ? { ticked } : {} }]
  const keys = [...new Set(tracker.transactions.filter(row => ids.has(row.id)).map(row => row.statementKey))]
  // Moved after all, with its bill unticked: it's no longer covered another way, even if this move is undone.
  const from = new Set(move.transactions.flatMap(row => row.lines.map(line => `${row.transactionId}|${accountOf(document, line.destination)}`)))
  const unpaid = new Set(tracker.transactions.filter(row => !billPaid(tracker, row.statementKey)).map(row => row.id))
  const next = withDismissed({ ...tracker, moves }, (tracker.dismissedMoves ?? []).filter(row => !(unpaid.has(row.transactionId) && from.has(`${row.transactionId}|${accountOf(document, row.destination)}`))))
  return keys.reduce((current, key) => refreshSettled(current, key, new Date(move.at)), { ...document, card: next })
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

/** What these rows moved, by transaction, as they were shown. */
function movedLines(rows: readonly MoveRow[]): Map<string, MovedLine[]> {
  const moved = new Map<string, MovedLine[]>()
  for (const { destination, items } of rows) for (const { transaction, pence } of items) moved.set(transaction.id, [...moved.get(transaction.id) ?? [], { destination, amountPence: pence }])
  return moved
}
/** Adds the lines that need no step of their own: what `also` picks, and what's sorted to the Amex pot itself. */
function withUnmoved(rows: readonly ToMoveRow[], card: CardAccount, moved: Map<string, MovedLine[]>, also: (line: MovedLine) => boolean = () => false): SetAsideMove['transactions'] {
  const intoPot = (line: MovedLine) => line.destination.kind === 'pot' && line.destination.potId === card.setAside?.potId
  for (const { transaction: { id }, lines } of rows) {
    const extra = lines.filter(line => also(line) || intoPot(line) && (moved.has(id) || lines.every(intoPot)))
    if (extra.length) moved.set(id, [...moved.get(id) ?? [], ...extra])
  }
  return [...moved].map(([transactionId, lines]) => ({ transactionId, lines }))
}

/**
 * Moved: the rows `shown` that the bank won't record itself, everything still to move on `today` (the page's day) unless the page holds them, go in one
 * move, recorded as `by` at `now`. One someone else has moved since is left alone. Undo restores the document.
 */
export function tickAllMoves(document: BudgetDocument, by: string, now: Date, today = localDate(now), shown: readonly MoveRow[] = rowsOf(movesModel(document, today)), id: string = crypto.randomUUID()): { document: BudgetDocument; undo: (current: BudgetDocument) => BudgetDocument } {
  const card = potCard(document)
  if (!card) return { document, undo: current => current }
  const open = shown.filter(row => !isMade(row) && !bankMakesCardMove(document, row.destination)).filter(stillShown(document, card.id)), beside = toMoveBeside(document, card.id, today, open)
  // A pot whose lines cancel out has no row, and no money to move.
  const nets = new Map<string, number>()
  for (const line of beside.flatMap(row => row.lines)) nets.set(destinationKey(line.destination), (nets.get(destinationKey(line.destination)) ?? 0) + line.amountPence)
  const cancels = (line: MovedLine) => nets.get(destinationKey(line.destination)) === 0 && !shown.some(row => row.key === destinationKey(line.destination))
  const transactions = withUnmoved(beside, card, movedLines(open), cancels)
  return { document: record(document, { id, cardId: card.id, at: now.toISOString(), transactions }, by), undo: current => unrecord(current, id) }
}

/**
 * One row ticked as you go, as `shown`: that pot's or account's share moves now; the other rows stay to move. Nothing is
 * recorded for one someone else has moved since. Rows sorted only to the Amex pot itself need no step, so they're
 * recorded with it: once every row is ticked, nothing is left to move.
 */
export function tickMove(document: BudgetDocument, key: string, by: string, now: Date, today = localDate(now), shown: MoveRow | undefined = rowsOf(movesModel(document, today)).find(row => row.key === key && !isMade(row))): BudgetDocument {
  const card = potCard(document)
  if (!card || !shown || !stillShown(document, card.id)(shown)) return document
  return record(document, { id: crypto.randomUUID(), cardId: card.id, at: now.toISOString(), transactions: withUnmoved(toMoveBeside(document, card.id, today, [shown]), card, movedLines([shown])), ...bankMakesCardMove(document, shown.destination) ? { onLinked: true } : {} }, by, key)
}

/** Before a bill, instead of an amount, while what's still to move for it rests on a pot that can't be checked. */
export const MAY_NEED_MOVING = 'Money may still need moving first'
/** Whether some of the open rows rest on a linked pot that can't be asked for money now. */
export const movesAreStale = (document: BudgetDocument, today: string, stale: ReadonlySet<string> = NO_POTS): boolean =>
  stale.size > 0 && !!movesModel(document, today, undefined, stale).isStale

/** Untick a row ticked as you go: its move is taken back, so it's to move again. */
export const untickMove = (document: BudgetDocument, tickId: string): BudgetDocument => unrecord(document, tickId)

/**
 * Covered another way: what this transaction still had to move out of `key`'s pot or account, on a bill since paid, won't
 * move. No money is recorded as moved, and the rest of its row stays to move. Nothing changes if it isn't to move.
 */
export function dismissMove(document: BudgetDocument, transactionId: string, key: string, by: string, now: Date, today = localDate(now), id: string = crypto.randomUUID()): BudgetDocument {
  const card = potCard(document), tracker = cardTracker(document)
  if (!card) return document
  const row = loopMoveRows(document, card.id, today).find(each => each.transaction.id === transactionId && billPaid(tracker, each.transaction.statementKey))
  const line = row?.lines.find(each => destinationKey(each.destination) === key)
  if (!line) return document
  const dismissed: DismissedMove = { id, cardId: card.id, transactionId, destination: line.destination, amountPence: line.amountPence, at: now.toISOString(), ...by ? { by } : {} }
  return { ...document, card: { ...tracker, dismissedMoves: [...tracker.dismissedMoves ?? [], dismissed] } }
}

/** It's to move again. */
export function undoDismissal(document: BudgetDocument, id: string): BudgetDocument {
  const tracker = cardTracker(document)
  return { ...document, card: withDismissed(tracker, (tracker.dismissedMoves ?? []).filter(row => row.id !== id)) }
}

export type Dismissed = MoveItem & { id: string; destination: BudgetDestination; by?: string }
/** What was covered another way and still counts as that, latest first. */
export function dismissedMoves(document: BudgetDocument, today: string): Dismissed[] {
  const card = potCard(document), tracker = cardTracker(document), rows = new Map<string, Dismissed>()
  for (const { dismissed, transaction, destination, pence } of dismissedParts(document, today, row => row.cardId === card?.id)) {
    const row = rows.get(dismissed.id)
    if (row) row.pence += pence
    else rows.set(dismissed.id, { id: dismissed.id, transaction, destination, pence, ...paidBill(tracker, transaction), ...dismissed.by ? { by: dismissed.by } : {} })
  }
  return [...rows.values()].reverse()
}
