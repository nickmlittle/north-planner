import type { BudgetDocument } from './budgetDocument'
import { cancelMatch } from './cardRefunds'
import { transactionsToSort } from './cardSorting'
import { cardTracker, destinationKey, type CardAccount, type CardTracker, type MovedLine } from './cardTracker'
import { billPaid, toMove, type ToMoveRow } from './setAside'
import { billOutstanding, floatParts, floatTopUp, type FloatPart } from './payFloat'
import { formatGBP } from '../formatting/money'

/**
 * The card's loop, as the sidebar line says it: "4 to sort · £140.59 to move". To sort: the card's transactions still to
 * sort (Spending's count). To move: what's sorted and not in the card's pot yet, across its bills (`loopMoveRows`).
 * Lines sorted to the card's pot itself are already there, so they're not to move.
 */
export type CardLoop = { toSort: number; toMovePence: number }

/** The card the review is for: the one paid from a pot, else the first. Undefined with no card. */
export const loopCard = (tracker: Pick<CardTracker, 'cards'>) => tracker.cards.find(row => row.setAside) ?? tracker.cards[0]

/** The loop for the card the review is for (`loopCard`). Undefined with no card. */
export function cardLoop(document: Pick<BudgetDocument, 'budget' | 'card' | 'ticks'>, today: string): CardLoop | undefined {
  const tracker = cardTracker(document)
  const card = loopCard(tracker)
  if (!card) return undefined
  // A refund that cancels its purchase out is placed for you (Sort's Placed for you), so it isn't to sort.
  const toSort = transactionsToSort(tracker).filter(row => row.cardId === card.id && !cancelMatch(tracker, row)).length
  return { toSort, toMovePence: movingPence(loopMoveRows(document, card.id, today), card) }
}

/** What these rows move into the card's pot: Σ their lines, less any sorted to that pot itself. */
const movingPence = (rows: readonly ToMoveRow[], card: Pick<CardAccount, 'setAside'>) => rows.flatMap(row => row.lines)
  .filter(line => !(line.destination.kind === 'pot' && line.destination.potId === card.setAside?.potId)).reduce((sum, line) => sum + line.amountPence, 0)

/**
 * The rows the loop's to-move counts, and exactly the rows Moves lists: sorted, not in the card's pot yet and not covered
 * another way, whether or not their bill is paid. Rows the buffer covered at Pay (a stored Front) pay their source back,
 * not the pot: they're left out. So is one on a paid bill that moved and was then re-sorted within the same account.
 */
export function loopMoveRows(document: Pick<BudgetDocument, 'budget' | 'card' | 'ticks'>, cardId: string, today: string): ToMoveRow[] {
  const tracker = cardTracker(document)
  return toMove(document, cardId, undefined, today).flatMap((row): ToMoveRow[] => {
    if (row.front) return []
    if (!billPaid(tracker, row.transaction.statementKey)) return [row]
    const lines = betweenAccounts(document, row.lines)
    return lines.length ? [{ ...row, lines, pence: lines.reduce((sum, line) => sum + line.amountPence, 0) }] : []
  })
}

/** The lines from accounts that owe something, or are owed it, once their own lines are netted. */
function betweenAccounts(document: Pick<BudgetDocument, 'budget'>, lines: readonly MovedLine[]): MovedLine[] {
  const accountOf = ({ destination }: MovedLine) => destination.kind === 'account' ? destination.accountId : document.budget.pots.find(pot => pot.id === destination.potId)?.accountId ?? destinationKey(destination)
  const nets = new Map<string, number>()
  for (const line of lines) nets.set(accountOf(line), (nets.get(accountOf(line)) ?? 0) + line.amountPence)
  return lines.filter(line => nets.get(accountOf(line)) !== 0)
}

/**
 * What paid bills' rows still have to move, and owe the bill they're counted on: the card's pot paid for them with its
 * money. What a top-up at Pay already put in for them isn't owed to that bill. It still moves, then goes back as extra.
 */
export function owedFromPaidBills(document: Pick<BudgetDocument, 'budget' | 'card' | 'ticks'>, card: CardAccount, today: string): { rows: ToMoveRow[]; pence: number } {
  const bills = [...movingFromPaidBills(document, card, today).values()]
  return { rows: bills.flatMap(bill => bill.rows), pence: bills.reduce((sum, bill) => sum + bill.pence, 0) }
}

/** `owedFromPaidBills`, bill by bill. */
function movingFromPaidBills(document: Pick<BudgetDocument, 'budget' | 'card' | 'ticks'>, card: CardAccount, today: string): Map<string, { rows: ToMoveRow[]; pence: number }> {
  const tracker = cardTracker(document)
  const bills = new Map<string, ToMoveRow[]>()
  for (const row of loopMoveRows(document, card.id, today)) if (billPaid(tracker, row.transaction.statementKey)) bills.set(row.transaction.statementKey, [...bills.get(row.transaction.statementKey) ?? [], row])
  const owed = new Map<string, { rows: ToMoveRow[]; pence: number }>()
  for (const [key, rows] of bills) {
    const moving = movingPence(rows, card)
    const pence = floatTopUp(tracker, key) > 0 ? Math.min(moving, billOutstanding(document, key)) : moving
    if (!pence && moving) continue
    owed.set(key, { rows, pence })
  }
  return owed
}

/** A paid bill that still owes the card's pot more than it has to move, and what that waits on. */
export type LentBill = { statementKey: string; pence: number; parts: FloatPart[] }

/** The paid bills the card's pot is still lending to, oldest first: what's to sort, waiting on someone or on its way back. */
export function lentToPaidBills(document: Pick<BudgetDocument, 'budget' | 'card' | 'ticks'>, card: CardAccount, today: string): LentBill[] {
  const tracker = cardTracker(document), moving = movingFromPaidBills(document, card, today)
  return Object.keys(tracker.statements).filter(key => tracker.statements[key]!.cardId === card.id && billPaid(tracker, key)).sort().flatMap(key => {
    const pence = billOutstanding(document, key) - (moving.get(key)?.pence ?? 0)
    return pence > 0 ? [{ statementKey: key, pence, parts: floatParts(document, key) }] : []
  })
}

/** "4 to sort · £140.59 to move", naming only the parts that aren't zero. */
export const loopText = (loop: CardLoop) => [loop.toSort ? `${loop.toSort} to sort` : '', loop.toMovePence ? `${formatGBP(loop.toMovePence / 100)} to move` : ''].filter(Boolean).join(' · ')
