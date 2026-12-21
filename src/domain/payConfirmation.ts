import type { BudgetDocument } from './budgetDocument'
import { moneyArrives } from './workingDays'

/**
 * One person's say-so that their pay for a month has landed. `at` is when they confirmed it; a "Not yet" answer is
 * a record with `notYetOn` and no `at`, so it only counts for that one day.
 */
export type PayConfirmation = { at?: string; by?: string; amountPence?: number; notYetOn?: string }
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

/**
 * Whether to ask about a person's pay today. A tick on any of their steps counts as confirmed, which keeps months
 * ticked before confirming existed from being asked about. A late pay keeps asking; "Not yet" hides it for the day.
 */
export function payState(document: BudgetDocument, month: string, personId: string, today: string): PayState {
  const date = arrivalDate(document, month, personId)
  if (!date) return 'not-due'
  const record = document.payConfirmations?.[month]?.[personId]
  if (record?.at || Object.keys(document.ticks?.[month] ?? {}).some(key => key.startsWith(`${personId}:`))) return 'confirmed'
  if (date > today) return 'not-due'
  return record?.notYetOn === today ? 'snoozed' : 'ask'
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

/** "Not yet": hide the question until tomorrow. */
export const snoozePay = (document: BudgetDocument, month: string, personId: string, today: string): BudgetDocument =>
  withConfirmation(document, month, personId, { notYetOn: today })

/** Set the day this month's pay arrives, or `null` to go back to the usual day. */
export function setPayDate(document: BudgetDocument, month: string, personId: string, date: string | null): BudgetDocument {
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
    const { at, by, amountPence, notYetOn } = record
    return (at === undefined || typeof at === 'string' && at.length > 0) && (by === undefined || typeof by === 'string')
      && (amountPence === undefined || Number.isSafeInteger(amountPence) && (amountPence as number) >= 0)
      && (notYetOn === undefined || typeof notYetOn === 'string' && DATE.test(notYetOn))
  }))
}

export function validPayDates(value: unknown): value is PayDates {
  if (!isRecord(value)) return false
  return Object.entries(value).every(([month, people]) => MONTH.test(month) && isRecord(people)
    && Object.entries(people).every(([person, date]) => !!person && typeof date === 'string' && DATE.test(date)))
}
