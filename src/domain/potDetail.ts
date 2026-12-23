import type { BudgetDocument } from './budgetDocument'
import { destinationNames } from './accountNames'
import { cardTracker, checkTime, localDate, monthOf, shiftMonth, type BillPayment, type CardTransaction } from './cardTracker'
import { monthSpending, monthTransactions } from './cardSpending'
import { countedTotals, heldOut } from './expectingBack'
import { dismissedByTransaction } from './setAside'
import { resolveBudget } from './monthlyBudget'
import { isPotHere, potBalance } from './potBalances'
import { potGroup } from './potKinds'
import { limitLeft, lowPot } from './potLeft'
import { billsBeforePayday, monthBills, type MonthBill } from './recurringBills'

/**
 * One pot, explained: the sum behind the figure its card shows, what is still to come, and what has been spent. A bills
 * pot's sum is what it holds less what will leave it; a paced pot's is its plan less what is spent. Stores nothing.
 */

type Doc = Pick<BudgetDocument, 'budget' | 'card' | 'household' | 'ticks'>
export type DetailRow = {
  key: string
  name: string
  date: string
  pence: number
  byCard: boolean
  /** A bill that can be marked paid, or changed: which one, what the plan says it costs, and what was recorded. */
  bill?: { itemId: string; month: string; plannedPence: number; payment?: BillPayment }
  /** Another pot or account paid it, so it isn't money out of this pot. */
  elsewhere?: string
}
export type DueRow = DetailRow & { /** A yearly bill: what the plan puts aside each month. */ monthlyPence?: number }
export type PotDetail = {
  potId: string
  name: string
  kind: 'bills' | 'paced'
  state: 'short' | 'covered' | 'spare' | 'unchecked' | 'left' | 'over'
  /** The short, spare, left or over amount, never negative. */
  pence: number
  /** Left only: the budget's figure when the pot holds less, and how far short it is of what it owes the Amex pot (`PotLeft`). The panel gives the short, when there is one. */
  budgetLeft?: number
  shortPence?: number
  /** Signed parts that add up to the figure (negative when short or over). Empty before a bills pot is checked. */
  sum: { label: string; pence: number }[]
  checkedAt?: string
  /** Money has moved since that check, so what the pot holds is worked out. */
  movedSinceCheck: boolean
  payday?: string
  due: DueRow[]
  /** The date of the first bill the pot can't pay. */
  deadline?: string
  /** Card spend still in the pot. The rows are empty when they can't be matched to the total exactly. */
  waiting: DetailRow[]
  waitingPence: number
  /** A bills pot: money that has left it this month. A paced pot: this month's spending. Newest first. */
  spent: DetailRow[]
  /** Card spend reaches this pot, so a late upload changes its figure. */
  usesCard: boolean
  /** Spending, opened on this month, has this pot's card rows to list. */
  inSpending: boolean
}

const sum = (rows: readonly { pence: number }[]) => rows.reduce((total, row) => total + row.pence, 0)
const newestFirst = <T extends DetailRow>(rows: T[]) => rows.sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name, 'en-GB'))

export function potDetail(document: Doc, potId: string, today: string = localDate(), month: string = monthOf(today)): PotDetail | undefined {
  const pot = document.budget.pots.find(row => row.id === potId)
  const group = pot && potGroup(document, potId)
  if (!pot || !group) return undefined
  const tracker = cardTracker(document)
  const here = isPotHere(document.budget, potId)
  const card = tracker.cards[0]?.name ?? 'card'
  const linesFor = (row: CardTransaction) => sum((row.sort?.lines ?? []).filter(line => here(line.destination)).map(line => ({ pence: line.amountPence })))
  const usesCard = tracker.transactions.some(row => row.sort?.lines.some(line => here(line.destination)))
  const balance = potBalance(document, potId, today)
  const mine = (bill: MonthBill) => bill.destination.kind === 'pot' && bill.destination.potId === potId
  const names = destinationNames(document.budget, document.household.adults)
  const fromHere = (payment: BillPayment) => payment.source.kind === 'pot' ? payment.source.potId === potId : here(payment.source)
  const billRow = (bill: MonthBill): DetailRow => {
    const item = resolveBudget(document.budget, bill.date.slice(0, 7)).items.find(entry => entry.id === bill.itemId)
    const { payment } = bill
    return {
      key: `${bill.itemId}:${bill.date}`, name: bill.name, date: payment?.date ?? bill.date, pence: bill.amountPence, byCard: bill.tracked,
      ...bill.tracked || !item ? {} : { bill: { itemId: bill.itemId, month: bill.date.slice(0, 7), plannedPence: item.frequency === 'annually' ? item.entryAmountPence : item.amountPence, ...payment ? { payment } : {} } },
      ...payment && mine(bill) && !fromHere(payment) ? { elsewhere: names(payment.source) } : {},
    }
  }
  /** Bills gone out this month: assumed on their day, and those marked paid this month for this pot or by it. */
  const gonePaid = (month: string): DetailRow[] => [
    ...monthBills(document, month, today).filter(bill => mine(bill) && bill.state === 'paid' && !bill.tracked && !bill.payment),
    ...(tracker.billPayments ?? []).filter(payment => monthOf(payment.date) === month)
      .flatMap(payment => monthBills(document, payment.month, today).filter(bill => bill.itemId === payment.itemId && (mine(bill) || fromHere(payment)))),
  ].map(billRow)
  const transactionRow = (row: CardTransaction, pence: number): DetailRow => ({ key: row.id, name: row.merchant, date: row.date, pence, byCard: true })
  const inSpending = monthTransactions(tracker, month).some(row => linesFor(row) !== 0)
  // What has left a bills pot is by the calendar: a month funded early hasn't taken anything yet.
  const gone = group === 'tracked' ? month : monthOf(today)
  const paid = gonePaid(gone)
  const base = {
    potId, name: pot.name, usesCard, inSpending, waitingPence: balance.waitingPence, movedSinceCheck: balance.since.length > 0,
    ...balance.checked ? { checkedAt: checkTime(balance.checked) } : {},
  }

  if (group === 'tracked') {
    const row = monthSpending(document, month, today).rows.find(item => item.key === `pot:${potId}`)
    const planned = row?.plannedPence ?? 0, spentPence = row?.spentPence ?? 0, taken = row?.takenPence ?? 0
    const { leftPence: left, ...why } = limitLeft(document, potId, row?.leftPence ?? 0, month, today)
    // What the figure on the card leaves out of the budget's: money that has gone from the pot, not from the plan.
    const notThere = lowPot({ leftPence: left, ...why }) ? (why.shortPence ? -why.shortPence : left) - (row?.leftPence ?? 0) : 0
    const held = heldOut(tracker, today)
    const counted = monthTransactions(tracker, month).flatMap(transaction => {
      const pence = sum([...countedTotals(transaction, held).values()].filter(line => line.destination.kind === 'pot' && line.destination.potId === potId))
      return pence ? [transactionRow(transaction, pence)] : []
    })
    const spent = newestFirst([...counted, ...paid])
    const due = monthBills(document, month, today).filter(bill => mine(bill) && bill.state === 'due').map(billRow)
    return {
      ...base, kind: 'paced', state: left < 0 ? 'over' : 'left', pence: Math.abs(left), ...why, due, spent,
      waiting: waitingRows(), deadline: undefined,
      sum: [{ label: 'Planned this month', pence: planned }, { label: 'Spent', pence: -spentPence }, ...taken ? [{ label: 'Used to cover last month', pence: -taken }] : [], ...notThere ? [{ label: 'Not in the pot', pence: notThere }] : []],
    }
  }

  const { payday } = billsBeforePayday(document, potId, today)
  const months = [monthOf(today)]
  while (payday && months.at(-1)! < monthOf(payday)) months.push(shiftMonth(months.at(-1)!, 1))
  // The same bills `billsBeforePayday` counts, so the rows add up to the figure on the card.
  const due: DueRow[] = months.flatMap(at => monthBills(document, at, today)
    .filter(bill => mine(bill) && bill.state === 'due' && !bill.tracked && (!payday || bill.date < payday))
    .map(bill => {
      const item = resolveBudget(document.budget, at).items.find(entry => entry.id === bill.itemId)
      return { ...billRow(bill), ...item?.frequency === 'annually' ? { monthlyPence: item.amountPence } : {} }
    }))
  const moved = monthTransactions(tracker, gone).flatMap(transaction => {
    const pence = sum((tracker.moves ?? []).flatMap(move => move.transactions).filter(entry => entry.transactionId === transaction.id)
      .flatMap(entry => entry.lines).filter(line => here(line.destination)).map(line => ({ pence: line.amountPence })))
    return pence ? [transactionRow(transaction, pence)] : []
  })
  const shared = { ...base, kind: 'bills' as const, due, ...payday ? { payday } : {}, spent: newestFirst([...moved, ...paid]), waiting: waitingRows() }
  if (balance.freePence === undefined) return { ...shared, state: 'unchecked', pence: 0, sum: [], deadline: undefined }
  let running = balance.balancePence! - balance.waitingPence
  const deadline = due.find(row => (running -= row.pence) < 0)?.date
  const stillToCome = sum(due)
  return {
    ...shared, deadline, pence: Math.abs(balance.freePence),
    state: balance.freePence < 0 ? 'short' : stillToCome ? 'covered' : 'spare',
    sum: [
      { label: `In ${pot.name}`, pence: balance.balancePence! },
      ...stillToCome ? [{ label: 'Still to come', pence: -stillToCome }] : [],
      ...balance.waitingPence ? [{ label: `Spent on the ${card}, not moved yet`, pence: -balance.waitingPence }] : [],
    ],
  }

  /** Card spend on this pot not yet moved out of it, when the rows account for the whole waiting figure. */
  function waitingRows(): DetailRow[] {
    const movedBy = new Map<string, number>()
    for (const move of tracker.moves ?? []) for (const entry of move.transactions) for (const line of entry.lines) if (here(line.destination)) movedBy.set(entry.transactionId, (movedBy.get(entry.transactionId) ?? 0) + line.amountPence)
    for (const [id, totals] of dismissedByTransaction(document, today)) for (const row of totals.values()) if (here(row.destination)) movedBy.set(id, (movedBy.get(id) ?? 0) + row.pence)
    const rows = tracker.transactions.flatMap(transaction => {
      const pence = linesFor(transaction) - (movedBy.get(transaction.id) ?? 0)
      return pence ? [transactionRow(transaction, pence)] : []
    })
    return sum(rows) === balance.waitingPence ? newestFirst(rows) : []
  }
}

