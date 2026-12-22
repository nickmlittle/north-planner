import { monthlyContributionPence, shiftItemMonth, type BudgetDestination, type BudgetFrequency, type BudgetItem, type FixedContribution, type FundingRule, type RecurringBill } from './budgetItem'

/**
 * Plan items as they're saved: each once, with the dates it applies and the changes made to it. A change holds only the
 * details that changed, and each runs until that same detail next changes. Everything here is pure.
 */

export interface ItemPrice { entryAmountPence: number; frequency: BudgetFrequency }
export interface ItemSplit { funding: FundingRule; singleFunderId?: string; customShares?: Record<string, number>; contributions?: FixedContribution[] }
export interface ItemDetails { name: string; categoryId: string; destination: BudgetDestination; price: ItemPrice; split: ItemSplit; bill?: RecurringBill }
/** The details that change in a month. A null bill means it stops being a recurring bill. */
export type ItemChange = Partial<Omit<ItemDetails, 'bill'>> & { bill?: RecurringBill | null }
export interface ItemSpan {
  /** The first month it applies. Absent: it always has. */
  from?: string
  /** The last month it applies. Absent: no end. */
  to?: string
  starts: ItemDetails
  /** By month, each after `from`. */
  changes: Record<string, ItemChange>
}
/** More than one span only when the item was missing for a while and came back. */
export interface DatedItem { id: string; spans: ItemSpan[] }

export type ItemDetail = keyof ItemDetails
export const DETAILS: readonly ItemDetail[] = ['name', 'categoryId', 'destination', 'price', 'split', 'bill']

export function detailsOf(item: BudgetItem): ItemDetails {
  return {
    name: item.name, categoryId: item.categoryId, destination: item.destination,
    price: { entryAmountPence: item.entryAmountPence, frequency: item.frequency },
    split: {
      funding: item.funding,
      ...item.singleFunderId !== undefined ? { singleFunderId: item.singleFunderId } : {},
      ...item.customShares !== undefined ? { customShares: item.customShares } : {},
      ...item.contributions !== undefined ? { contributions: item.contributions } : {},
    },
    ...item.bill !== undefined ? { bill: item.bill } : {},
  }
}

export function itemOf(id: string, { name, categoryId, destination, price, split, bill }: ItemDetails): BudgetItem {
  return {
    id, name, categoryId, entryAmountPence: price.entryAmountPence, frequency: price.frequency,
    amountPence: monthlyContributionPence(price.entryAmountPence, price.frequency), destination, funding: split.funding,
    ...split.singleFunderId !== undefined ? { singleFunderId: split.singleFunderId } : {},
    ...split.customShares !== undefined ? { customShares: split.customShares } : {},
    ...split.contributions !== undefined ? { contributions: split.contributions } : {},
    ...bill !== undefined ? { bill } : {},
  }
}

export function withChange(details: ItemDetails, change: ItemChange): ItemDetails {
  const { bill, ...rest } = change
  const next: ItemDetails = { ...details, ...rest }
  if (bill === null) delete next.bill
  else if (bill !== undefined) next.bill = bill
  return next
}

export const spanAt = (item: DatedItem, month: string): ItemSpan | undefined =>
  item.spans.find(span => (span.from === undefined || span.from <= month) && (span.to === undefined || month <= span.to))

export const changeMonths = (span: ItemSpan): string[] => Object.keys(span.changes).sort()

export function detailsAt(item: DatedItem, month: string): ItemDetails | null {
  const span = spanAt(item, month)
  if (!span) return null
  return changeMonths(span).filter(key => key <= month).reduce((details, key) => withChange(details, span.changes[key]!), span.starts)
}

export function itemsAt(items: DatedItem[], month: string): BudgetItem[] {
  return items.flatMap(item => {
    const details = detailsAt(item, month)
    return details ? [itemOf(item.id, details)] : []
  })
}

/** The item as it starts and after each change, by date. */
export function itemVersions(item: DatedItem): BudgetItem[] {
  return item.spans.flatMap(span => {
    let details = span.starts
    return [itemOf(item.id, details), ...changeMonths(span).map(month => itemOf(item.id, details = withChange(details, span.changes[month]!)))]
  })
}

/** Every month where an item starts, changes or has stopped. */
export function itemDates(items: DatedItem[]): string[] {
  return [...new Set(items.flatMap(item => item.spans.flatMap(span =>
    [...span.from !== undefined ? [span.from] : [], ...Object.keys(span.changes), ...span.to !== undefined ? [shiftItemMonth(span.to, 1)] : []])))].sort()
}

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const validMonth = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value)

/** The dates and shape of dated items. `validItem` says whether an item is right in one month, and is asked at every start and change. */
export function validDatedItems(value: unknown, validItem: (item: unknown) => boolean): value is DatedItem[] {
  if (!Array.isArray(value) || !value.every(item => record(item) && typeof item.id === 'string' && !!item.id && Array.isArray(item.spans) && item.spans.length > 0)) return false
  if (new Set(value.map(item => item.id)).size !== value.length) return false
  return (value as DatedItem[]).every(item => item.spans.every((span, index) => {
    const before = item.spans[index - 1]
    if (!record(span) || !record(span.changes) || !validDetails(span.starts, true)) return false
    if (span.from !== undefined && !validMonth(span.from) || span.to !== undefined && !validMonth(span.to)) return false
    if (span.from !== undefined && span.to !== undefined && span.to < span.from) return false
    if (before && (before.to === undefined || span.from === undefined || span.from <= before.to)) return false
    if (!Object.entries(span.changes).every(([month, change]) => validMonth(month) && (span.from === undefined || month > span.from) && (span.to === undefined || month <= span.to) && validDetails(change, false))) return false
    return itemVersions({ id: item.id, spans: [span] }).every(validItem)
  }))
}

/** Enough shape to put an item together; `validItem` judges the rest. */
function validDetails(value: unknown, whole: boolean): boolean {
  if (!record(value)) return false
  if (value.price !== undefined && !record(value.price) || value.split !== undefined && !record(value.split)) return false
  return whole ? value.price !== undefined && value.split !== undefined : DETAILS.some(detail => value[detail] !== undefined)
}
