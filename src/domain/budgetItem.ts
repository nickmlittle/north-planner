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
