import type { BudgetDocument } from './budgetDocument'
import { cardTracker, closeDateFor, destinationKey, isWaiting, localDate, parseStatementKey, statementKey as keyOf, type CardAccount, type CardTracker } from './cardTracker'
import { SETTLE_PAY_KEY, statementTransactions } from './cardStatements'
import { owedFromPaidBills } from './cardLoop'
import { floatOutstanding } from './payFloat'
import { potBalance } from './potBalances'
import { movedByTransaction, toMove, usesSetAside } from './setAside'
import { setAsideCheck, shouldHold } from './setAsideCheck'
import { heldOut, heldPence } from './expectingBack'

/**
 * One sum per bill: Bill = In the Amex pot + Lent + To move + To sort + Expecting back + Waiting.
 * - In the Amex pot: what has moved in for the bill's purchases and refunds (lines sorted to the pot itself count).
 * - To move: sorted, not moved yet (`toMove`).
 * - To sort: purchases and refunds not sorted yet and not waiting, less anything they had moved before they were unsorted.
 * - Waiting: rows parked in Waiting, worked out the same way as To sort.
 * - Expecting back: held returns, not refunded yet, while the bill is open (`heldOut`). Closed, they're To move.
 * The oldest bill to pay also carries what paid bills still owe: the Amex pot paid for those with this bill's money, so
 * it's not In the Amex pot. What's sorted is To move, and To move across the bills is what Moves asks for. The rest is
 * Lent: still to sort, waiting on someone or on its way back.
 * The parts add up to the bill by construction. Only for statements paid from the card's set-aside pot.
 */

/**
 * How In the Amex pot is known. **Checked** only after a real check made after the last move, with nothing extra or
 * short: the screens say "Matches Monzo". Otherwise it's **worked out** from the moves.
 */
export type BillKnown = 'worked-out' | 'checked'

export type BillSum = {
  statementKey: string
  cardId: string
  closeDate: string
  /** Today ≤ the close date: "November bill so far". */
  open: boolean
  /** Its Pay tick is in. */
  paid: boolean
  inPotPence: number
  /** What paid bills still owe and can't move yet, on the oldest bill to pay: the pot paid for it with this bill's money. */
  lentPence: number
  toMovePence: number
  /** Sorted transactions with something to move, paid bills' included on the oldest bill to pay. */
  toMove: number
  toSortPence: number
  toSort: number
  /** Rows in Waiting, less anything they had moved before they were unsorted. */
  waitingPence: number
  waiting: number
  /** Held returns, less refunds on the same bill. Once the bill has closed they're part of To move. */
  expectingBackPence: number
  /** Σ purchases and refunds. */
  billPence: number
  /** Closed, and all of it is in the Amex pot, with nothing to sort or waiting: "covered" until the Pay tick. */
  covered: boolean
  known: BillKnown
}

const unpaid = (tracker: Pick<CardTracker, 'statements'>, key: string) => !tracker.statements[key]?.ticks?.[SETTLE_PAY_KEY]

/** "Checked" once the Amex pot was checked after its last move and matched; else "worked out". */
export function amexPotKnown(document: Pick<BudgetDocument, 'budget' | 'card' | 'ticks'>, cardId: string, today: string = localDate()): BillKnown {
  const check = setAsideCheck(document, cardId, today)
  if (!check || check.state !== 'matches' || check.isUnexplained) return 'worked-out'
  return potBalance(document, check.potId, today).since.length === 0 ? 'checked' : 'worked-out'
}

/** A bill's sum. Null unless the statement is paid from the card's set-aside pot. */
export function billSum(document: Pick<BudgetDocument, 'budget' | 'card' | 'ticks'>, statementKey: string, today: string = localDate()): BillSum | null {
  const tracker = cardTracker(document)
  const parsed = parseStatementKey(statementKey)
  const card = tracker.cards.find(row => row.id === parsed?.cardId)
  if (!parsed || !card?.setAside || !usesSetAside(card, statementKey)) return null
  const moved = movedByTransaction(tracker)
  const movedFor = (id: string) => [...moved.get(id)?.values() ?? []].reduce((sum, row) => sum + row.pence, 0)
  const rows = statementTransactions(tracker, statementKey).filter(row => row.kind !== 'payment')
  const billPence = rows.reduce((sum, row) => sum + row.amountPence, 0)
  const earlier = owedFromPaidBills(document, card, today)
  const lent = Math.max(0, floatOutstanding(document, card.id) - earlier.pence)
  const carries = (earlier.rows.length > 0 || lent > 0) && billsToPay(tracker, card, today)[0] === statementKey
  const owes = carries ? earlier : { rows: [], pence: 0 }, lentPence = carries ? lent : 0
  const inPotPence = rows.reduce((sum, row) => sum + movedFor(row.id), 0) - owes.pence - lentPence
  const own = toMove(document, card.id, statementKey, today), moving = [...own, ...owes.rows]
  const sorted = rows.filter(row => row.sort)
  const expectingBackPence = heldPence(heldOut(tracker, today), sorted)
  const toMovePence = own.reduce((sum, row) => sum + row.pence, 0) + owes.pence
  // A purchase and its refund that cancel out in their pot leave no move to make.
  const nets = new Map<string, number>()
  for (const line of moving.flatMap(row => row.lines)) nets.set(destinationKey(line.destination), (nets.get(destinationKey(line.destination)) ?? 0) + line.amountPence)
  const unsorted = rows.filter(row => !row.sort)
  const owed = (list: typeof rows) => list.reduce((sum, row) => sum + row.amountPence - movedFor(row.id), 0)
  const waiting = unsorted.filter(isWaiting), toSort = unsorted.filter(row => !isWaiting(row))
  const open = today <= parsed.closeDate
  return {
    statementKey, cardId: card.id, closeDate: parsed.closeDate, open, paid: !unpaid(tracker, statementKey),
    inPotPence, lentPence, toMovePence, toMove: moving.length, toSortPence: owed(toSort), toSort: toSort.length, waitingPence: owed(waiting), waiting: waiting.length, expectingBackPence, billPence,
    covered: !open && lentPence === 0 && [...nets.values()].every(pence => pence === 0) && unsorted.length === 0, known: amexPotKnown(document, card.id, today),
  }
}

/** The card North pays from a pot (the Amex), if any. */
export const potCard = (document: Pick<BudgetDocument, 'card'>): CardAccount | undefined => cardTracker(document).cards.find(card => card.setAside)

/** The keys of the bills the Amex pot is paying (`potBills`). */
function billsToPay(tracker: CardTracker, card: CardAccount, today: string): string[] {
  const openKey = keyOf(card.id, closeDateFor(today, card.closeDay)), moved = movedByTransaction(tracker)
  const keys = new Set([...tracker.transactions.filter(row => row.cardId === card.id).map(row => row.statementKey), ...Object.keys(tracker.statements).filter(key => tracker.statements[key]!.cardId === card.id), openKey])
  return [...keys].sort().filter(key => {
    if (!usesSetAside(card, key) || !unpaid(tracker, key)) return false
    // A closed bill with nothing on it and nothing in the pot isn't one to pay.
    const rows = statementTransactions(tracker, key).filter(row => row.kind !== 'payment')
    return key === openKey || rows.reduce((sum, row) => sum + row.amountPence, 0) !== 0
      || rows.reduce((sum, row) => sum + [...moved.get(row.id)?.values() ?? []].reduce((total, part) => total + part.pence, 0), 0) !== 0
  })
}

/**
 * The bills the Amex pot is paying, oldest first: every statement paid from it with no Pay tick that has
 * something on it, then the open one (even when empty).
 */
export function potBills(document: Pick<BudgetDocument, 'budget' | 'card' | 'ticks'>, cardId: string, today: string = localDate()): BillSum[] {
  const tracker = cardTracker(document)
  const card = tracker.cards.find(row => row.id === cardId)
  return card?.setAside ? billsToPay(tracker, card, today).map(key => billSum(document, key, today)!) : []
}

/**
 * How much of any extra money in the Amex pot its bills need, so it isn't asked for back: what the pot would be under once
 * every closed bill is paid, with only what it should hold and what's still to move.
 */
export function neededInPot(document: Pick<BudgetDocument, 'budget' | 'card' | 'ticks'>, cardId: string, today: string = localDate()): number {
  const toPay = potBills(document, cardId, today).filter(bill => !bill.open).reduce((sum, bill) => sum + bill.billPence - bill.toMovePence, 0)
  return Math.max(0, toPay - shouldHold(document, cardId))
}

/** Home's bill: the oldest unpaid bill until it's paid, then the open one. Null without a set-aside pot. */
export function homeBill(document: Pick<BudgetDocument, 'budget' | 'card' | 'ticks'>, today: string = localDate()): BillSum | null {
  const card = potCard(document)
  return card ? potBills(document, card.id, today)[0] ?? null : null
}
