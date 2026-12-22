/** A plan item as it stands in one month, and the parts it's made of. */

export type FundingRule = 'proportional' | 'equal' | 'custom' | 'single' | 'fixed'
export type BudgetFrequency = 'monthly' | 'annually'
export type BudgetDestination = { kind: 'account'; accountId: string } | { kind: 'pot'; potId: string }
export interface FixedContribution { personId: string; amountPence: number }
/** The day a recurring bill comes out: 1–28, or the month's last day. There are no 29th–31st days. */
export type BillDay = number | 'last'
export type BillPaidBy = 'direct-debit' | 'card'
/** Weeks before a yearly bill renews that Home reminds you; 0 is off. */
export type RemindWeeks = 0 | 2 | 4 | 6 | 8
export const REMIND_WEEKS: readonly RemindWeeks[] = [2, 4, 6, 8, 0]
export const DEFAULT_REMIND_WEEKS: RemindWeeks = 4
/** A plan item that comes out on a set date. */
export interface RecurringBill {
  paidBy: BillPaidBy
  /** Card only: a tracked card's id (`card.cards[].id`). Absent, or a card no longer in North, means "Another card". */
  cardId?: string
  day: BillDay
  /** Yearly items only: 1–12. With `day`, this is the renewal date. */
  month?: number
  /** Yearly items only: weeks before the renewal to remind. Absent means the default, 4. */
  remindWeeks?: RemindWeeks
}
export interface BudgetItem {
  id: string
  name: string
  categoryId: string
  entryAmountPence: number
  frequency: BudgetFrequency
  amountPence: number
  destination: BudgetDestination
  funding: FundingRule
  singleFunderId?: string
  customShares?: Record<string, number>
  contributions?: FixedContribution[]
  /** A recurring bill: how it's paid and the day it comes out. Absent for every other item. */
  bill?: RecurringBill
}

export function monthlyContributionPence(amountPence: number, frequency: BudgetFrequency): number {
  return frequency === 'annually' ? Math.round(amountPence / 12) : amountPence
}

/** The month `count` months after this one, or before it when negative (YYYY-MM). */
export function shiftItemMonth(month: string, count: number): string {
  const index = Number(month.slice(0, 4)) * 12 + Number(month.slice(5)) - 1 + count
  return `${String(Math.floor(index / 12)).padStart(4, '0')}-${String(index % 12 + 1).padStart(2, '0')}`
}

/** A recurring bill's shape, for an item of this frequency. */
export function validRecurringBill(value: unknown, frequency: BudgetFrequency): value is RecurringBill {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const bill = value as RecurringBill
  if (bill.paidBy !== 'direct-debit' && bill.paidBy !== 'card') return false
  if (bill.cardId !== undefined && (bill.paidBy !== 'card' || typeof bill.cardId !== 'string' || !bill.cardId)) return false
  if (bill.day !== 'last' && !(Number.isSafeInteger(bill.day) && bill.day >= 1 && bill.day <= 28)) return false
  if (frequency === 'annually') return Number.isSafeInteger(bill.month) && bill.month! >= 1 && bill.month! <= 12 && (bill.remindWeeks === undefined || REMIND_WEEKS.includes(bill.remindWeeks))
  return bill.month === undefined && bill.remindWeeks === undefined
}

/** Fixed amounts add up to the item's monthly amount. */
export const fixedAmountsFit = (contributions: FixedContribution[] | undefined, amountPence: number): boolean =>
  Array.isArray(contributions) && contributions.reduce((sum, row) => sum + row.amountPence, 0) === amountPence

/** An item on its own. Whether its category, destination and people exist is for the budget and document to check. */
export function validBudgetItem(raw: unknown): raw is BudgetItem {
  if (!raw || typeof raw !== 'object') return false
  const item = raw as BudgetItem
  return typeof item.name === 'string' && !!item.name.trim()
    && Number.isSafeInteger(item.entryAmountPence) && item.entryAmountPence >= 0 && ['monthly', 'annually'].includes(item.frequency)
    && Number.isSafeInteger(item.amountPence) && item.amountPence === monthlyContributionPence(item.entryAmountPence, item.frequency)
    && ['proportional', 'equal', 'custom', 'single', 'fixed'].includes(item.funding)
    && (item.singleFunderId === undefined || typeof item.singleFunderId === 'string')
    && (item.customShares === undefined || Object.values(item.customShares).every(value => typeof value === 'number' && Number.isFinite(value) && value >= 0))
    && (item.contributions === undefined || Array.isArray(item.contributions)
      && item.contributions.every(row => typeof row.personId === 'string' && Number.isSafeInteger(row.amountPence) && row.amountPence >= 0)
      && new Set(item.contributions.map(row => row.personId)).size === item.contributions.length)
    && (item.funding !== 'fixed' || fixedAmountsFit(item.contributions, item.amountPence))
    && (item.bill === undefined || validRecurringBill(item.bill, item.frequency))
}
