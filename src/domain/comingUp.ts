import type { BudgetDocument } from './budgetDocument'
import { addDays, cardTracker, lastDayOf, monthOf, shiftMonth } from './cardTracker'
import { unpaidClosedBills } from './householdState'
import { accountSide, potSide, type Side } from './ownership'
import { potDetail } from './potDetail'
import { arrivalDate, payState } from './payConfirmation'
import { stepsBehind } from './sectionsModel'
import { monthBills, nextPayLands } from './recurringBills'
import { formatMonth } from '../formatting/month'

export type ComingUpRow = {
  key: string
  date: string
  kind: 'bill' | 'card' | 'payday' | 'pay'
  name: string
  /** Absent on Payday. */
  pence?: number
  side: Side
  /** Its pot can't pay it. */
  short: boolean
  /** On a `pay` row: whose pay it is, and the funding month it is for. */
  personId?: string
  month?: string
  /** On a `pay` row: this is the viewer's own, so its date can be changed for the month. */
  editable?: boolean
  /** On a `pay` row: you've confirmed yours or are being asked, so this one is "Due" rather than just a date. */
  due?: boolean
  /** On a `pay` row: the viewer's own, due and not yet confirmed, so the row can say it's in. It covers the hour after "Not yet". */
  confirm?: boolean
}

/**
 * One row per adult for their next pay that still needs them, if it lands by the end of this month: months already
 * confirmed are skipped, and so are months behind us (the payday tasks' `stepsBehind`: landed 14 days ago, or the next
 * month's pay has). A late pay still being asked about keeps its row. Yours is named "Your pay" and is the only one `editable`.
 */
function payRows(document: BudgetDocument, today: string, person: string): ComingUpRow[] {
  const calendar = monthOf(today)
  const end = lastDayOf(calendar)
  const months = [-1, 0, 1, 2].map(step => shiftMonth(calendar, step))
  const needing = (id: string) => months.find(month => {
    const landed = arrivalDate(document, month, id)
    if (!landed || payState(document, month, id, today) === 'confirmed') return false
    const next = arrivalDate(document, shiftMonth(month, 1), id)
    return !stepsBehind(landed, next && next <= today ? next : undefined, today)
  })
  return document.household.adults.flatMap(adult => {
    const month = needing(adult.id)
    const date = month && arrivalDate(document, month, adult.id)
    if (!month || !date || date > end) return []
    const mine = adult.id === person
    // While the card asks "Is your pay in?" it stands for your pay; the other's is then due after it.
    if (mine && payState(document, month, adult.id, today) === 'ask') return []
    const waitingOnYou = !mine && document.household.adults.some(row => row.id === person) && ['ask', 'confirmed'].includes(payState(document, month, person, today))
    return [{
      key: `pay:${month}:${adult.id}`, date, kind: 'pay' as const, month, personId: adult.id, side: adult.id, short: false,
      name: adult.id === person ? 'Your pay' : `${adult.name}’s pay`,
      ...adult.id === person ? { editable: true, ...payState(document, month, adult.id, today) === 'snoozed' ? { confirm: true } : {} } : waitingOnYou ? { due: true } : {},
    }]
  })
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
      pence: bill.billPence, side: accountSide(document, card.payFromAccountId), short: bill.shortPence > 0,
    })))

  const pays = payRows(document, today, person)
  const rows = [...bills, ...cards]
    .filter(row => person === 'both' || row.side === 'household' || row.side === person)
  const order = (a: ComingUpRow, b: ComingUpRow) => a.date.localeCompare(b.date) || Number(b.kind === 'pay') - Number(a.kind === 'pay') || a.name.localeCompare(b.name, 'en-GB')
  if (pays.length) return [...rows, ...pays].sort(order)
  const sorted = rows.sort(order)
  return payday ? [...sorted, { key: 'payday', date: payday, kind: 'payday', name: 'Payday', side: 'household', short: false }] : sorted
}

/** A day's event on Home's calendar: `done` once its date has passed (a bill is taken as paid on its date) or the pay has landed. */
export type CalendarRow = ComingUpRow & { done: boolean }

export type MonthCalendar = { from: string; until: string; rows: CalendarRow[] }

/**
 * Home's calendar: this month, and on into the next so that the week after today always shows. Each bill on its date,
 * closed card bills still to pay on their due dates, and each adult's pay on the day it lands. The other person's own
 * bills are left out unless `person` is `'both'`.
 */
export function monthCalendar(document: BudgetDocument, today: string, person: string): MonthCalendar {
  const month = monthOf(today), from = `${month}-01`
  const end = lastDayOf(month), week = addDays(today, 7), until = week > end ? week : end
  const inside = (date: string) => date >= from && date <= until
  const months = monthOf(until) > month ? [month, monthOf(until)] : [month]
  const deadlines = new Map<string, string | undefined>()
  const short = (potId: string, date: string) => {
    if (!deadlines.has(potId)) deadlines.set(potId, potDetail(document, potId, today)?.deadline)
    const deadline = deadlines.get(potId)
    return !!deadline && date >= deadline
  }
  const bills: CalendarRow[] = months.flatMap(row => monthBills(document, row, today))
    .filter(bill => !bill.tracked && inside(bill.date))
    .map(({ itemId, date, name, amountPence, destination, state }) => ({
      key: `${itemId}:${date}`, date, kind: 'bill' as const, name, pence: amountPence, done: state === 'paid',
      ...destination.kind === 'pot'
        ? { side: potSide(document, destination.potId), short: state === 'due' && short(destination.potId, date) }
        : { side: accountSide(document, destination.accountId), short: false },
    }))
  const cards: CalendarRow[] = cardTracker(document).cards.flatMap(card => unpaidClosedBills(document, card.id, today)
    .filter(bill => inside(bill.dueDate))
    .map(bill => ({
      key: `card:${bill.statementKey}`, date: bill.dueDate, kind: 'card' as const, name: `${formatMonth(bill.closeDate.slice(0, 7)).split(' ')[0]} bill`,
      pence: bill.billPence, side: accountSide(document, card.payFromAccountId), short: bill.shortPence > 0, done: false,
    })))
  const pays: CalendarRow[] = document.household.adults.flatMap(adult => [-1, 0, 1, 2].flatMap(step => {
    const funds = shiftMonth(month, step), date = arrivalDate(document, funds, adult.id)
    if (!date || !inside(date)) return []
    // Today's pay has landed once it's confirmed; until then it leads Next, and your own can be confirmed from its row.
    const state = payState(document, funds, adult.id, today)
    return [{
      key: `pay:${date}:${adult.id}`, date, kind: 'pay' as const, name: adult.id === person ? 'Your pay' : `${adult.name}’s pay`, side: adult.id, personId: adult.id, month: funds, short: false,
      done: date < today || date === today && state === 'confirmed', ...adult.id === person && date === today && (state === 'ask' || state === 'snoozed') ? { confirm: true } : {},
    }]
  }))
  const rows = [...bills, ...cards].filter(row => person === 'both' || row.side === 'household' || row.side === person)
  return { from, until, rows: [...rows, ...pays].sort((a, b) => a.date.localeCompare(b.date) || Number(b.kind === 'pay') - Number(a.kind === 'pay') || a.name.localeCompare(b.name, 'en-GB')) }
}
