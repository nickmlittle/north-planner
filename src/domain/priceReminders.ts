import type { BudgetDocument } from './budgetDocument'
import type { BillDay, BudgetItem } from './budgetItem'
import { addDays, daysInMonth, monthOf, shiftMonth } from './cardTracker'
import { detailsAt, itemOf, type DatedItem } from './datedItems'
import { laterPrices, setItemPrice } from './itemPrices'
import { billDate } from './recurringBills'
import { undoing, type Press } from './undo'

/**
 * Reminders before a monthly price goes up, for the items the household asked about. Yearly bills have their renewal
 * reminder instead. Everything here is pure.
 */

/** `rise` is the month the price goes up. An entry with nothing in it is ticked, with its date worked out. */
export type PriceReminder = {
  /** A chosen date (YYYY-MM-DD) for that rise. It stops counting once the rise is in another month. */
  cancelBy?: { rise: string; date: string }
  /** The latest rise answered. It covers any before it. */
  answered?: { rise: string; at: string }
}
/** By item id. */
export type PriceReminders = Record<string, PriceReminder>

/** Home starts asking this long before the date to cancel by. */
const REMIND_DAYS = 14
/** How long a rise nobody answered stays on Home, as a renewal does. */
const LATE_DAYS = 28

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const isMonth = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value)
const isDate = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)

/** What's saved, without anything malformed: like a bad pin, it must not lock a budget. */
export function readPriceReminders(value: unknown): PriceReminders | undefined {
  if (!record(value)) return undefined
  const kept = Object.entries(value).flatMap(([id, row]): [string, PriceReminder][] => {
    if (!id || !record(row)) return []
    const { cancelBy, answered } = row
    return [[id, {
      ...record(cancelBy) && isMonth(cancelBy.rise) && isDate(cancelBy.date) ? { cancelBy: { rise: cancelBy.rise, date: cancelBy.date } } : {},
      ...record(answered) && isMonth(answered.rise) && typeof answered.at === 'string' ? { answered: { rise: answered.rise, at: answered.at } } : {},
    }]]
  })
  return kept.length ? Object.fromEntries(kept) : undefined
}

/** Ticks an item, or unticks it. The last one takes the key with it. */
export function setPriceReminder(document: BudgetDocument, itemId: string, reminder: PriceReminder | undefined): BudgetDocument {
  if (!reminder && !document.priceReminders?.[itemId]) return document
  const reminders = { ...document.priceReminders }
  if (reminder) reminders[itemId] = reminder
  else delete reminders[itemId]
  const next: BudgetDocument = { ...document, priceReminders: reminders }
  if (!Object.keys(reminders).length) delete next.priceReminders
  return next
}

/**
 * The last day to cancel before that month's payment. With no day known, the last of the month before. A payment on the
 * 29th to 31st is taken as early as a shorter month makes it.
 */
export const dayBeforePayment = (rise: string, day?: BillDay): string =>
  addDays(day === undefined ? `${rise}-01` : billDate(rise, day === 'last' ? day : Math.min(day, daysInMonth(rise))), -1)

/** The month of the first of these prices that's higher than the one before it.. */
export function firstRise(pence: number | undefined, later: readonly { from: string; pence: number | null | undefined }[]): string | undefined {
  let before: number | null | undefined = pence
  for (const price of later) {
    if (typeof before === 'number' && typeof price.pence === 'number' && price.pence > before) return price.from
    before = price.pence
  }
  return undefined
}

export type PriceRiseInView = {
  /** As it is from the rise. */
  item: BudgetItem
  /** The month it goes up. */
  rise: string
  /** The day it goes up. With `dayKnown` false, it's only as close as North can tell. */
  date: string
  dayKnown: boolean
  wasPence: number
  pence: number
  cancelBy: string
  /** It has gone up. */
  late: boolean
}

type PriceRise = Omit<PriceRiseInView, 'late'>

/** An item's rises after a month, soonest first. A start, a stop, a return and a change to or from yearly aren't rises. */
function risesAfter(row: DatedItem, reminder: PriceReminder, month: string): PriceRise[] {
  return laterPrices(row, month).flatMap(({ from: rise, pence }): PriceRise[] => {
    const before = detailsAt(row, shiftMonth(rise, -1))?.price, details = detailsAt(row, rise)
    if (pence === null || !before || !details || before.frequency !== 'monthly' || details.price.frequency !== 'monthly' || pence <= before.entryAmountPence) return []
    const day = details.bill?.day
    const cancelBy = reminder.cancelBy?.rise === rise ? reminder.cancelBy.date : dayBeforePayment(rise, day)
    // A date chosen inside the month says it isn't taken before then.
    const date = day !== undefined ? billDate(rise, day) : monthOf(cancelBy) === rise ? addDays(cancelBy, 1) : `${rise}-01`
    return [{ item: itemOf(row.id, details), rise, date, dayKnown: day !== undefined, wasPence: before.entryAmountPence, pence, cancelBy }]
  })
}

/** Each ticked item's next rise to answer, once it's time: from two weeks before its date to four weeks after it goes up. */
export function priceRisesInView(document: Pick<BudgetDocument, 'budget' | 'priceReminders'>, today: string): PriceRiseInView[] {
  const since = shiftMonth(monthOf(addDays(today, -LATE_DAYS)), -1)
  return document.budget.items.flatMap((row): PriceRiseInView[] => {
    const reminder = document.priceReminders?.[row.id]
    if (!reminder) return []
    const next = risesAfter(row, reminder, since).find(({ rise, date, cancelBy }) =>
      !(reminder.answered && rise <= reminder.answered.rise) && today >= addDays(cancelBy, -REMIND_DAYS) && today <= addDays(date, LATE_DAYS))
    return next ? [{ ...next, late: next.date <= today }] : []
  }).sort((a, b) => a.cancelBy.localeCompare(b.cancelBy) || a.item.name.localeCompare(b.item.name, 'en-GB'))
}

/** The month an item stops when it's cancelled today: the rise's, or the first whose payment hasn't been taken. */
export function cancelledFrom(document: Pick<BudgetDocument, 'budget' | 'priceReminders'>, itemId: string, rise: string, today: string): string {
  const row = document.budget.items.find(item => item.id === itemId)
  const first = row && risesAfter(row, document.priceReminders?.[itemId] ?? {}, shiftMonth(rise, -1)).find(next => next.rise === rise)?.date
  const taken = (month: string) => month === rise && first ? first : billDate(month, row && detailsAt(row, month)?.bill?.day || 1)
  let month = rise
  while (taken(month) <= today) month = shiftMonth(month, 1)
  return month
}

/** `keep` leaves the plan alone. `cancelled` stops the item. Either way that rise isn't asked about again. */
export function answerPriceRise(document: BudgetDocument, itemId: string, rise: string, answer: 'keep' | 'cancelled', today: string, now: Date = new Date()): BudgetDocument {
  if (!document.budget.items.some(row => row.id === itemId)) return document
  const answered = setPriceReminder(document, itemId, { ...document.priceReminders?.[itemId], answered: { rise, at: now.toISOString() } })
  return answer === 'keep' ? answered : { ...answered, budget: setItemPrice(document.budget, itemId, { from: cancelledFrom(document, itemId, rise, today), pence: null }) }
}

/** Undo for an answer: puts back the reminder and the item, unless either has changed since. */
export function undoPriceRiseAnswer(press: Press, itemId: string): (current: BudgetDocument) => BudgetDocument {
  const dated = (document: BudgetDocument) => document.budget.items.find(row => row.id === itemId)
  return undoing(press, document => [document.priceReminders?.[itemId], dated(document)], (current, before) => {
    const undone = setPriceReminder(current, itemId, before.priceReminders?.[itemId])
    return { ...undone, budget: { ...undone.budget, items: undone.budget.items.map(row => row.id === itemId ? dated(before) ?? row : row) } }
  })
}
