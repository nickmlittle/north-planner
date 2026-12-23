import type { BudgetDocument } from './budgetDocument'
import { daysInMonth, lastDayOf, shiftMonth } from './cardTracker'
import { isWorkingDay, moneyArrives, weekday } from './workingDays'
import { longDayDate, longDay } from '../formatting/date'
import { monthName } from '../formatting/month'

/**
 * One person's say-so that their pay for a month has landed. `at` is when they confirmed it; a "Not yet" answer is
 * a record with `notYetOn` and no `at`, and `notYetAt` for the moment it was said: it counts for an hour of that day,
 * since pay often lands later the same day. A record saved before `notYetAt` existed counts for its whole day.
 */
export type PayConfirmation = { at?: string; by?: string; amountPence?: number; notYetOn?: string; notYetAt?: string; /** Where it landed, for someone living on a set amount: a later change of account leaves this payday's moves alone. */ landsInAccountId?: string }
/** How long "Not yet" keeps the question away. */
export const NOT_YET_MS = 60 * 60 * 1000
/** Month (YYYY-MM) → person id → confirmation. */
export type PayConfirmations = Record<string, Record<string, PayConfirmation>>
/** Month (YYYY-MM) → person id → the date this month's pay really arrives (YYYY-MM-DD), when it isn't the usual day. */
export type PayDates = Record<string, Record<string, string>>
export type PayState = 'not-due' | 'ask' | 'snoozed' | 'confirmed'

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/
const DATE = /^\d{4}-\d{2}-\d{2}$/
const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)

/** The one-off date a person's pay for `month` arrives, when they've set one. */
export const payDateOverride = (document: Pick<BudgetDocument, 'payDates'>, month: string, personId: string): string | undefined => document.payDates?.[month]?.[personId]

/** The day a person's pay for `month` arrives: their one-off date, else the latest of their salaries' usual days. */
export function arrivalDate(document: Pick<BudgetDocument, 'budget' | 'payDates'>, month: string, personId: string): string | undefined {
  const override = payDateOverride(document, month, personId)
  if (override) return override
  return document.budget.incomeSources
    .filter(source => source.type === 'employment' && source.payday && source.personId === personId)
    .map(source => moneyArrives(month, source.payday!))
    .sort().at(-1)
}

const ordinal = (day: number) => `${day}${day % 100 >= 11 && day % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][day % 10] ?? 'th'}`
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/** What a person's pay usually does, for the sheet that changes it for one month. */
export type UsualPayDay = {
  /** The day the pay arrives when it isn't changed. */
  date: string
  /** "It’s the 28th every month." and, when that day isn't a working day, where it lands instead. */
  text: string
  /** "28th". */
  day: string
  /** The calendar month the pay arrives in ("December" for January's money) and the one after. */
  monthName: string
  nextMonthName: string
}

/** The usual day of a person's pay for `month` (the same salary `arrivalDate` falls back on), with the sentence that says it. */
export function usualPayDay(document: Pick<BudgetDocument, 'budget'>, month: string, personId: string): UsualPayDay | undefined {
  const usual = document.budget.incomeSources
    .filter(source => source.type === 'employment' && source.payday && source.personId === personId)
    .map(source => ({ rule: source.payday!, date: moneyArrives(month, source.payday!) }))
    .sort((a, b) => a.date.localeCompare(b.date)).at(-1)
  if (!usual) return undefined
  const calendar = shiftMonth(month, -1)
  const day = Math.min(usual.rule.day, daysInMonth(calendar))
  const plain = `${calendar}-${String(day).padStart(2, '0')}`
  const why = isWorkingDay(plain) ? '' : weekday(plain) === 0 || weekday(plain) === 6 ? `a ${DAY_NAMES[weekday(plain)]}` : 'a bank holiday'
  const moved = usual.date !== plain && why
    ? ` ${longDay(plain)} is ${why}, so it would land on ${longDayDate(usual.date)}.` : ''
  return {
    date: usual.date, day: ordinal(usual.rule.day), monthName: monthName(calendar), nextMonthName: monthName(shiftMonth(calendar, 1)),
    text: `It’s the ${ordinal(usual.rule.day)} every month.${moved}`,
  }
}

/**
 * Whether to ask about a person's pay today. A tick on any of their steps counts as confirmed, which keeps months
 * ticked before confirming existed from being asked about. A late pay keeps asking; "Not yet" hides it for an hour.
 */
export function payState(document: BudgetDocument, month: string, personId: string, today: string, now: Date = new Date()): PayState {
  const date = arrivalDate(document, month, personId)
  if (!date) return 'not-due'
  const record = document.payConfirmations?.[month]?.[personId]
  if (record?.at || Object.keys(document.ticks?.[month] ?? {}).some(key => key.startsWith(`${personId}:`))) return 'confirmed'
  if (date > today) return 'not-due'
  return record?.notYetOn === today && notYetHolds(record, now) ? 'snoozed' : 'ask'
}

/** Within the hour of a "Not yet"; a record with no time holds for its day. */
const notYetHolds = (record: PayConfirmation, now: Date) => !record.notYetAt || now.getTime() - Date.parse(record.notYetAt) < NOT_YET_MS

/** When the soonest "Not yet" still holding today runs out, in milliseconds since the epoch: the moment to ask again. */
export function nextPayAsk(document: Pick<BudgetDocument, 'payConfirmations'>, today: string, now: Date = new Date()): number | undefined {
  const ends = Object.values(document.payConfirmations ?? {}).flatMap(people => Object.values(people))
    .filter(record => !record.at && record.notYetOn === today && record.notYetAt)
    .map(record => Date.parse(record.notYetAt!) + NOT_YET_MS).filter(end => end > now.getTime())
  return ends.length ? Math.min(...ends) : undefined
}

function withConfirmation(document: BudgetDocument, month: string, personId: string, record: PayConfirmation | null): BudgetDocument {
  const monthRecords = { ...document.payConfirmations?.[month] }
  if (record) monthRecords[personId] = record
  else delete monthRecords[personId]
  const payConfirmations = { ...document.payConfirmations }
  if (Object.keys(monthRecords).length) payConfirmations[month] = monthRecords
  else delete payConfirmations[month]
  const next: BudgetDocument = { ...document, payConfirmations }
  if (!Object.keys(payConfirmations).length) delete next.payConfirmations
  return next
}

export const confirmPay = (document: BudgetDocument, month: string, personId: string, now: Date, by?: string, amountPence?: number): BudgetDocument =>
  withConfirmation(document, month, personId, { at: now.toISOString(), ...by ? { by } : {}, ...amountPence !== undefined ? { amountPence } : {} })

export const undoConfirmPay = (document: BudgetDocument, month: string, personId: string): BudgetDocument => withConfirmation(document, month, personId, null)

/** Put a person's record for a month back as it was (`undefined`: none), for Undo. */
export const restorePayRecord = (document: BudgetDocument, month: string, personId: string, record: PayConfirmation | undefined): BudgetDocument =>
  withConfirmation(document, month, personId, record ?? null)

/** "Not yet": hide the question for an hour. */
export const snoozePay = (document: BudgetDocument, month: string, personId: string, today: string, now: Date = new Date()): BudgetDocument =>
  withConfirmation(document, month, personId, { notYetOn: today, notYetAt: now.toISOString() })

/**
 * The dates a one-off pay date may take for `month`: from the 1st of the month before the usual date's month to the end
 * of that month, so the pay stays inside the month it funds. None for a person with no usual pay day.
 */
export function payDateRange(document: Pick<BudgetDocument, 'budget'>, month: string, personId: string): { min: string; max: string } | undefined {
  const usual = usualPayDay(document, month, personId)
  if (!usual) return undefined
  const calendar = usual.date.slice(0, 7)
  return { min: `${shiftMonth(calendar, -1)}-01`, max: lastDayOf(calendar) }
}

/** Set the day this month's pay arrives, or `null` to go back to the usual day. A date outside `payDateRange` changes nothing. */
export function setPayDate(document: BudgetDocument, month: string, personId: string, date: string | null): BudgetDocument {
  const range = date === null ? undefined : payDateRange(document, month, personId)
  if (date !== null && (!DATE.test(date) || range && (date < range.min || date > range.max))) return document
  const monthDates = { ...document.payDates?.[month] }
  if (date === null) delete monthDates[personId]
  else monthDates[personId] = date
  const payDates = { ...document.payDates }
  if (Object.keys(monthDates).length) payDates[month] = monthDates
  else delete payDates[month]
  const next: BudgetDocument = { ...document, payDates }
  if (!Object.keys(payDates).length) delete next.payDates
  return next
}

export function validPayConfirmations(value: unknown): value is PayConfirmations {
  if (!isRecord(value)) return false
  return Object.entries(value).every(([month, people]) => MONTH.test(month) && isRecord(people) && Object.entries(people).every(([person, record]) => {
    if (!person || !isRecord(record)) return false
    const { at, by, amountPence, notYetOn, notYetAt, landsInAccountId } = record
    return (at === undefined || typeof at === 'string' && at.length > 0) && (by === undefined || typeof by === 'string') && (landsInAccountId === undefined || typeof landsInAccountId === 'string')
      && (amountPence === undefined || Number.isSafeInteger(amountPence) && (amountPence as number) >= 0)
      && (notYetOn === undefined || typeof notYetOn === 'string' && DATE.test(notYetOn))
      && (notYetAt === undefined || typeof notYetAt === 'string' && !Number.isNaN(Date.parse(notYetAt)))
  }))
}

export function validPayDates(value: unknown): value is PayDates {
  if (!isRecord(value)) return false
  return Object.entries(value).every(([month, people]) => MONTH.test(month) && isRecord(people)
    && Object.entries(people).every(([person, date]) => !!person && typeof date === 'string' && DATE.test(date)))
}
