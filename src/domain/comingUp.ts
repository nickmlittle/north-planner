import type { BudgetDocument } from './budgetDocument'
import { cardTracker, lastDayOf, monthOf, shiftMonth } from './cardTracker'
import { unpaidClosedBills } from './householdState'
import { accountSide, potSide, type Side } from './ownership'
import { potDetail } from './potDetail'
import { monthBills, nextPayLands } from './recurringBills'
import { formatMonth } from '../formatting/month'

export type ComingUpRow = {
  key: string
  date: string
  kind: 'bill' | 'card' | 'payday'
  name: string
  /** Absent on Payday. */
  pence?: number
  side: Side
  /** Its pot can't pay it. */
  short: boolean
}

/**
 * What's still to pay from today to the next payday, soonest first, then Payday: bills not paid yet and closed card
 * bills on their due dates. With no pay dates, it's the rest of this month. The other person's own are left out
 * unless `person` is `'both'`.
 */
export function comingUp(document: BudgetDocument, today: string, person: string): ComingUpRow[] {
  const payday = nextPayLands(document, today)
  const months = [monthOf(today)]
  while (payday && months.at(-1)! < monthOf(payday)) months.push(shiftMonth(months.at(-1)!, 1))
  const end = lastDayOf(months[0]!)
  const inTime = (date: string) => date >= today && (payday ? date < payday : date <= end)

  const deadlines = new Map<string, string | undefined>()
  const short = (potId: string, date: string) => {
    if (!deadlines.has(potId)) deadlines.set(potId, potDetail(document, potId, today)?.deadline)
    const deadline = deadlines.get(potId)
    return !!deadline && date >= deadline
  }

  const bills: ComingUpRow[] = months.flatMap(month => monthBills(document, month, today))
    .filter(bill => bill.state === 'due' && !bill.tracked && inTime(bill.date))
    .map(({ itemId, date, name, amountPence, destination }) => ({
      key: `${itemId}:${date}`, date, kind: 'bill', name, pence: amountPence,
      ...destination.kind === 'pot'
        ? { side: potSide(document, destination.potId), short: short(destination.potId, date) }
        : { side: accountSide(document, destination.accountId), short: false },
    }))
  const cards: ComingUpRow[] = cardTracker(document).cards.flatMap(card => unpaidClosedBills(document, card.id, today)
    // A card bill due on payday is still to pay; a pot bill that day comes out of the new money.
    .filter(bill => inTime(bill.dueDate) || bill.dueDate === payday)
    .map(bill => ({
      key: `card:${bill.statementKey}`, date: bill.dueDate, kind: 'card', name: `${formatMonth(bill.closeDate.slice(0, 7)).split(' ')[0]} bill`,
      pence: bill.billPence, side: accountSide(document, card.payFromAccountId), short: false,
    })))

  const rows = [...bills, ...cards]
    .filter(row => person === 'both' || row.side === 'household' || row.side === person)
    .sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name, 'en-GB'))
  return payday ? [...rows, { key: 'payday', date: payday, kind: 'payday', name: 'Payday', side: 'household', short: false }] : rows
}
