import { bankIdOf, isFromBank } from './bankRecords'
import type { BudgetDocument } from './budgetDocument'
import { cardTracker, destinationKey, localDate, parseStatementKey, type CardAccount, type CardTracker, type CardTransaction, type DismissedMove, type Front, type MovedLine, type SetAsideMove } from './cardTracker'
import { SETTLE_PAY_KEY, shareSteps, type SettleAccount, type SettleStep } from './cardStatements'
import { frontedRows, paidBackBy, paysBack } from './fronts'
import type { BudgetDestination } from './monthlyBudget'
import { heldOut, type DestinationTotals, type Held } from './expectingBack'

/**
 * Setting money aside in the card's pot (the Amex pot in Monzo) as you review, rather than once per statement.
 * Each "Move to the Amex pot" records, per transaction, what moved out of each pot or account. A transaction
 * re-sorted after it was moved shows the difference as its next move.
 */

/** Does this statement get paid from the card's set-aside pot? Statements before `fromCloseDate` settle once. */
export function usesSetAside(card: Pick<CardAccount, 'setAside'> | undefined, statementKey: string): boolean {
  const closeDate = parseStatementKey(statementKey)?.closeDate
  return !!card?.setAside && !!closeDate && closeDate >= card.setAside.fromCloseDate
}

type Totals = Map<string, { destination: BudgetDestination; pence: number }>
const add = (totals: Totals, destination: BudgetDestination, pence: number) => {
  const key = destinationKey(destination)
  const row = totals.get(key) ?? { destination, pence: 0 }
  row.pence += pence
  totals.set(key, row)
}

/** What has moved for each transaction so far, by destination. */
export function movedByTransaction(tracker: Pick<CardTracker, 'moves'>): Map<string, Totals> {
  const moved = new Map<string, Totals>()
  for (const move of tracker.moves ?? []) for (const row of move.transactions) {
    const totals = moved.get(row.transactionId) ?? new Map()
    for (const line of row.lines) add(totals, line.destination, line.amountPence)
    moved.set(row.transactionId, totals)
  }
  return moved
}

/**
 * What still has to move for a transaction: its lines now, less what's held as expecting back (`heldOut`), less
 * what has moved, by destination. An unsorted transaction waits until it's sorted (nothing to move yet), and payments
 * never move.
 */
function pendingLines(transaction: CardTransaction, moved: Totals | undefined, held?: DestinationTotals): MovedLine[] {
  if (transaction.kind === 'payment' || !transaction.sort) return []
  const totals: Totals = new Map()
  for (const line of transaction.sort.lines) add(totals, line.destination, line.amountPence)
  for (const row of held?.values() ?? []) add(totals, row.destination, -row.pence)
  for (const row of moved?.values() ?? []) add(totals, row.destination, -row.pence)
  return [...totals.values()].filter(row => row.pence !== 0).map(row => ({ destination: row.destination, amountPence: row.pence }))
}

/** Has the bill's payment been recorded (its Pay tick)? */
export const billPaid = (tracker: Pick<CardTracker, 'statements'>, statementKey: string) => !!tracker.statements[statementKey]?.ticks?.[SETTLE_PAY_KEY]

/** The account a destination is in. */
export const accountOf = (budget: BudgetDocument['budget'], destination: BudgetDestination) => destination.kind === 'account' ? destination.accountId : budget.pots.find(pot => pot.id === destination.potId)?.accountId

/** What a dismissal covers now: `destination` is where the purchase is sorted today, in the account it was dismissed for. */
export type DismissedPart = { dismissed: DismissedMove; transaction: CardTransaction; destination: BudgetDestination; pence: number }

/**
 * What was covered another way (`dismissedMoves`) and still counts. It counts only while the bill is paid, for its
 * account, and never for more than that account still has to move: re-sorting the purchase within the account changes
 * nothing, and re-sorting it to someone else asks them for it and sends nothing back to whoever it was.
 */
export function dismissedParts(document: Pick<BudgetDocument, 'budget' | 'card'>, today: string = localDate(), counts: (row: DismissedMove) => boolean = () => true): DismissedPart[] {
  const tracker = cardTracker(document)
  const rows = (tracker.dismissedMoves ?? []).filter(counts)
  if (!rows.length) return []
  const moved = movedByTransaction(tracker), held = heldOut(tracker, today)
  const byId = new Map(tracker.transactions.map(row => [row.id, row]))
  const pending = new Map<string, MovedLine[]>()
  return rows.flatMap((dismissed): DismissedPart[] => {
    const transaction = byId.get(dismissed.transactionId)
    if (!transaction || !billPaid(tracker, transaction.statementKey)) return []
    const lines = pending.get(transaction.id) ?? pendingLines(transaction, moved.get(transaction.id), held.get(transaction.id))
    pending.set(transaction.id, lines)
    const accountId = accountOf(document.budget, dismissed.destination), sign = Math.sign(dismissed.amountPence), key = destinationKey(dismissed.destination)
    const here = lines.filter(line => accountOf(document.budget, line.destination) === accountId)
    let left = Math.min(Math.abs(dismissed.amountPence), Math.max(0, sign * here.reduce((sum, line) => sum + line.amountPence, 0)))
    // Where it was dismissed first, then the account's other pots.
    return here.sort((a, b) => Number(destinationKey(b.destination) === key) - Number(destinationKey(a.destination) === key)).flatMap((line): DismissedPart[] => {
      const pence = Math.min(left, Math.max(0, sign * line.amountPence))
      if (!pence) return []
      left -= pence
      line.amountPence -= sign * pence
      return [{ dismissed, transaction, destination: line.destination, pence: sign * pence }]
    })
  })
}

/** What was covered another way, per transaction and where it's sorted now. */
export function dismissedByTransaction(document: Pick<BudgetDocument, 'budget' | 'card'>, today: string = localDate()): Map<string, Totals> {
  const totals = new Map<string, Totals>()
  for (const { transaction, destination, pence } of dismissedParts(document, today)) {
    const row = totals.get(transaction.id) ?? new Map()
    add(row, destination, pence)
    totals.set(transaction.id, row)
  }
  return totals
}

export type MoveState = 'not-moved' | 'moved' | 'changed' | 'part-moved'
/**
 * "Moved to the Amex pot"; "Part moved" when some of its pots have moved and the rest haven't yet (a split row whose other
 * person's share is still to move); or "Changed since moved" when it was re-sorted or split after moving.
 */
export function moveState(transaction: CardTransaction, moved: Totals | undefined, held?: DestinationTotals): MoveState {
  if (!moved?.size) return 'not-moved'
  if (!transaction.sort) return [...moved.values()].some(row => row.pence !== 0) ? 'changed' : 'not-moved'
  const pending = pendingLines(transaction, moved, held)
  if (!pending.length) return 'moved'
  return pending.every(line => !moved.get(destinationKey(line.destination))?.pence) ? 'part-moved' : 'changed'
}

/**
 * Every transaction's `moveState`. The bank's own moves can cover part of a line: that's part moved, and only a person's move
 * can have been changed since. One kept from the bank can be either: it's changed once some of it has to go back.
 */
export function moveStates(tracker: Pick<CardTracker, 'moves'>, held: Held): (transaction: CardTransaction) => MoveState {
  const moved = movedByTransaction(tracker)
  const isBanks = (row: SetAsideMove) => isFromBank(row) || !!bankIdOf(row)
  const byHand = tracker.moves?.some(isBanks) ? movedByTransaction({ moves: tracker.moves.filter(row => !isBanks(row)) }) : undefined
  return transaction => {
    const { id } = transaction, state = moveState(transaction, moved.get(id), held.get(id))
    if (state !== 'changed' || !byHand || !transaction.sort || moveState(transaction, byHand.get(id), held.get(id)) === 'changed') return state
    return pendingLines(transaction, moved.get(id), held.get(id)).some(line => Math.sign(line.amountPence) !== Math.sign(transaction.amountPence)) ? state : 'part-moved'
  }
}

export type ToMoveRow = {
  transaction: CardTransaction
  /** What moves now: all its lines, or the change since it was last moved. */
  lines: MovedLine[]
  pence: number
  /** Re-sorted or split after it moved: only the difference moves. */
  changed: boolean
  /** Some of its pots have moved, the rest are still to move. */
  partMoved?: boolean
  /** Covered by the buffer when its bill was paid: its money pays the Front's source back, not the Amex pot. */
  front?: Front
}

/**
 * Transactions with money still to move to the card's set-aside pot, newest first: sorted purchases and refunds
 * on statements paid from the pot, optionally on one statement. Held money waits for its bill to close, and what was
 * covered another way doesn't move.
 */
export function toMove(document: Pick<BudgetDocument, 'budget' | 'card'>, cardId: string, statementKey?: string, today: string = localDate()): ToMoveRow[] {
  const tracker = cardTracker(document)
  const card = tracker.cards.find(row => row.id === cardId)
  if (!card?.setAside) return []
  const moved = movedByTransaction(tracker)
  const held = heldOut(tracker, today)
  const stateOf = moveStates(tracker, held)
  const dismissed = dismissedByTransaction(document, today)
  const fronted = frontedRows(tracker)
  const order = new Map(tracker.transactions.map((row, index) => [row.id, index]))
  return tracker.transactions
    .filter(row => row.cardId === cardId && (!statementKey || row.statementKey === statementKey) && usesSetAside(card, row.statementKey))
    .map(transaction => {
      const covered = dismissed.get(transaction.id)
      const lines = pendingLines(transaction, moved.get(transaction.id), held.get(transaction.id))
        .map(line => ({ ...line, amountPence: line.amountPence - (covered?.get(destinationKey(line.destination))?.pence ?? 0) })).filter(line => line.amountPence !== 0)
      const front = fronted.get(transaction.id)
      const state = stateOf(transaction)
      return { transaction, lines, pence: lines.reduce((sum, line) => sum + line.amountPence, 0), changed: state === 'changed', ...state === 'part-moved' ? { partMoved: true } : {}, ...front ? { front } : {} }
    })
    .filter(row => row.lines.length > 0)
    .sort((a, b) => b.transaction.date.localeCompare(a.transaction.date) || order.get(a.transaction.id)! - order.get(b.transaction.id)!)
}

/** Paying a Front's source back: what moves to it, for which bills, and the steps after the money is gathered. */
export type PayBack = {
  source: BudgetDestination
  pence: number
  /** The bills it pays back for, oldest first. */
  statementKeys: string[]
  /**
   * From the set-aside pot's account: nothing when the source is that account's main balance (the money stays there),
   * Into a source pot there, or Send to another account (then Into its pot).
   */
  steps: SettleStep[]
}

export type MovePlan = {
  /** Out of each pot, then Send to the pot's account, as settle-up does (`shareSteps`). */
  accounts: SettleAccount[]
  potId: string
  /** The set-aside pot's account. */
  accountId: string
  /** Into the set-aside pot; negative when refunds outweigh spend and money comes out of it. Pay-backs are left out. */
  totalPence: number
  /** Rows the buffer covered at Pay, now sorted: their money goes back to the Front's source, one entry per source. */
  payBack: PayBack[]
  /** Σ pay-backs. */
  payBackPence: number
}

/** The steps that take a pay-back from the set-aside pot's account to its source. */
function payBackSteps(document: Pick<BudgetDocument, 'budget'>, source: BudgetDestination, pence: number, hubAccountId: string): SettleStep[] {
  const accountId = source.kind === 'account' ? source.accountId : document.budget.pots.find(pot => pot.id === source.potId)?.accountId
  if (!accountId || pence === 0) return []
  const steps: SettleStep[] = []
  if (accountId !== hubAccountId) steps.push(pence > 0 ? { key: `pay-back:send:${accountId}`, kind: 'send', accountId, amountPence: pence } : { key: `pay-back:return:${accountId}`, kind: 'return', accountId, amountPence: -pence })
  if (source.kind === 'pot' && !document.budget.pots.find(pot => pot.id === source.potId)?.main) steps.push(pence > 0 ? { key: `pay-back:into:${source.potId}`, kind: 'into', accountId, potId: source.potId, amountPence: pence } : { key: `pay-back:out:${source.potId}`, kind: 'out', accountId, potId: source.potId, amountPence: -pence })
  return pence < 0 ? steps.reverse() : steps
}

/**
 * The steps for moving these rows' money to the card's set-aside pot. Lines sorted to that pot itself need no step.
 * Rows the buffer covered at Pay are gathered the same way, then go to the Front's source instead of the pot; their
 * lines already at the source need no step.
 */
export function moveSteps(document: Pick<BudgetDocument, 'budget' | 'card' | 'household'>, cardId: string, rows: readonly ToMoveRow[]): MovePlan | null {
  const card = cardTracker(document).cards.find(row => row.id === cardId)
  const pot = card?.setAside && document.budget.pots.find(row => row.id === card.setAside!.potId)
  if (!pot) return null
  const shares: Totals = new Map()
  const intoPot: Totals = new Map()
  const payBacks = new Map<string, { source: BudgetDestination; pence: number; statementKeys: Set<string> }>()
  for (const row of rows) for (const line of row.lines) {
    if (row.front ? !paysBack(row.front, line.destination, pot.id) : line.destination.kind === 'pot' && line.destination.potId === pot.id) continue
    add(shares, line.destination, line.amountPence)
    if (!row.front) { add(intoPot, line.destination, line.amountPence); continue }
    const key = destinationKey(row.front.source)
    const payBack = payBacks.get(key) ?? { source: row.front.source, pence: 0, statementKeys: new Set() }
    payBack.pence += line.amountPence
    payBack.statementKeys.add(row.front.statementKey)
    payBacks.set(key, payBack)
  }
  const accounts = shareSteps(document, shares.values(), pot.accountId)
  const payBack = [...payBacks.values()].filter(row => row.pence !== 0).map(row => ({ source: row.source, pence: row.pence, statementKeys: [...row.statementKeys].sort(), steps: payBackSteps(document, row.source, row.pence, pot.accountId) }))
  return { accounts, potId: pot.id, accountId: pot.accountId, totalPence: [...intoPot.values()].reduce((sum, row) => sum + row.pence, 0), payBack, payBackPence: payBack.reduce((sum, row) => sum + row.pence, 0) }
}

/** One part of a split row: its lines into one pot or account. A key in `fromTicked`'s `skip` that leaves just this part. */
export const partKey = (transactionId: string, destination: BudgetDestination) => `${transactionId}|${destinationKey(destination)}`

/** A row's parts that need a move of their own: its lines from pots or accounts other than the set-aside pot. */
const movingLines = (row: Pick<ToMoveRow, 'lines'>, setAsidePotId: string | undefined) => row.lines.filter(line => !(line.destination.kind === 'pot' && line.destination.potId === setAsidePotId))

/** One source pot's move into the Amex pot: its total, the rows it covers, and whether it's a bank transfer. */
export type PotMove = { key: string; destination: BudgetDestination; pence: number; items: Array<{ transaction: CardTransaction; pence: number }>; transfer: boolean }

/**
 * The move sheet's lines: one per pot or account the money comes from (refunds go back to theirs). Pots in the Amex
 * pot's own account come first (a move between pots); others are a bank transfer. Biggest first, money back last.
 * Rows paying the buffer back aren't pots' moves: they're left out.
 */
export function movesByPot(document: Pick<BudgetDocument, 'budget'>, rows: readonly ToMoveRow[], setAsidePotId: string): PotMove[] {
  const accountOf = (destination: BudgetDestination) => destination.kind === 'account' ? destination.accountId : document.budget.pots.find(pot => pot.id === destination.potId)?.accountId
  const home = document.budget.pots.find(pot => pot.id === setAsidePotId)?.accountId
  const moves = new Map<string, PotMove>()
  for (const row of rows) if (!row.front) for (const line of movingLines(row, setAsidePotId)) {
    const key = destinationKey(line.destination)
    const move = moves.get(key) ?? { key, destination: line.destination, pence: 0, items: [], transfer: accountOf(line.destination) !== home }
    move.pence += line.amountPence
    const item = move.items.find(entry => entry.transaction.id === row.transaction.id)
    if (item) item.pence += line.amountPence
    else move.items.push({ transaction: row.transaction, pence: line.amountPence })
    moves.set(key, move)
  }
  return [...moves.values()].filter(move => move.pence !== 0)
    .sort((a, b) => Number(a.pence < 0) - Number(b.pence < 0) || Number(a.transfer) - Number(b.transfer) || Math.abs(b.pence) - Math.abs(a.pence))
}

/**
 * Only the lines from ticked pots: a split row moves the part whose pots were ticked and keeps the rest for
 * next time. `skip` holds the destination keys left unticked (the Set aside step ticks per pot), or `partKey`s for one
 * row's part (the Move sheet ticks per transaction, and per part on a split row). Lines into the set-aside pot itself need
 * no move and always go; rows paying the buffer back always go whole. Rows with nothing left are dropped.
 */
export function fromTicked(rows: readonly ToMoveRow[], skip: ReadonlySet<string>, setAsidePotId: string | undefined): ToMoveRow[] {
  if (!skip.size) return [...rows]
  return rows.flatMap(row => {
    if (row.front) return [row]
    const intoPot = (line: MovedLine) => line.destination.kind === 'pot' && line.destination.potId === setAsidePotId
    const lines = row.lines.filter(line => intoPot(line) || !skip.has(destinationKey(line.destination)) && !skip.has(partKey(row.transaction.id, line.destination)))
    if (!lines.some(line => !intoPot(line))) return []
    return [{ ...row, lines, pence: lines.reduce((sum, line) => sum + line.amountPence, 0) }]
  })
}

/**
 * "Moved": record what these transactions still had to move, at `now`. Transactions with nothing to move are skipped.
 * With `skip`, lines from those unticked pots or accounts, or those unticked parts, stay to move (`fromTicked`).
 */
export function recordMove<T extends Pick<BudgetDocument, 'budget' | 'card'>>(document: T, cardId: string, transactionIds: readonly string[], now: Date, id: string, skip: ReadonlySet<string> = new Set()): T {
  const tracker = cardTracker(document)
  const wanted = new Set(transactionIds)
  const card = tracker.cards.find(row => row.id === cardId)
  const rows = fromTicked(toMove(document, cardId, undefined, localDate(now)).filter(row => wanted.has(row.transaction.id)), skip, card?.setAside?.potId)
  if (!rows.length) return document
  const move: SetAsideMove = { id, cardId, at: now.toISOString(), transactions: rows.map(row => ({ transactionId: row.transaction.id, lines: row.lines })) }
  return { ...document, card: { ...tracker, moves: [...tracker.moves ?? [], move] } }
}

/** Undo a move: its transactions are back to what they had moved before it. */
export function undoMove<T extends Pick<BudgetDocument, 'card'>>(document: T, moveId: string): T {
  const tracker = cardTracker(document)
  const moves = (tracker.moves ?? []).filter(move => move.id !== moveId)
  const next: CardTracker = { ...tracker, moves }
  if (!moves.length) delete next.moves
  return { ...document, card: next }
}

/**
 * Σ a move's lines: what went into the pot (negative: out of it). Lines to the set-aside pot itself are left out, and so
 * are rows paying the buffer back: moved after the Pay tick that covered them, their money went to the Front's source.
 */
export function moveTotal(move: SetAsideMove, setAsidePotId?: string, tracker?: Pick<CardTracker, 'fronts'>): number {
  const fronted = tracker?.fronts?.length ? frontedRows(tracker) : undefined
  return move.transactions.filter(row => !fronted || !paidBackBy(fronted, row.transactionId, move.at)).flatMap(row => row.lines).filter(line => !(line.destination.kind === 'pot' && line.destination.potId === setAsidePotId)).reduce((sum, line) => sum + line.amountPence, 0)
}

/** "the Amex pot", or "the Amex savings pot" when the name already ends in pot. */
export function potPhrase(name: string): string {
  return /\bpot$/i.test(name.trim()) ? `the ${name.trim()}` : `the ${name.trim()} pot`
}
