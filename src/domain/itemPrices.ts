import { monthlyContributionPence, shiftItemMonth, type BudgetFrequency, type BudgetItem } from './budgetItem'
import { changeMonths, detailsAt, itemOf, spanAt, withChange, type DatedItem, type ItemDetails } from './datedItems'
import { updateBudgetAtMonth, type MonthlyBudget } from './monthlyBudget'

/**
 * One item's price through time: what it changes to and from which month, or that it stops. Each price runs until that
 * item's own next one. Everything else about the item stays as it is.
 */

/** `pence` is as entered (a yearly item's yearly price); null is a stop. */
export type PriceChange = { from: string; pence: number | null }

/** Every later price in date order: its start if that's still to come, each change, a stop, and a return after one. */
export function laterPrices(item: DatedItem, month: string): PriceChange[] {
  const all = item.spans.flatMap((span, index): PriceChange[] => {
    let details = span.starts
    const follows = index > 0 && shiftItemMonth(item.spans[index - 1]!.to!, 1) === span.from
    const before = follows ? detailsAt(item, item.spans[index - 1]!.to!) : null
    const next = item.spans[index + 1]
    return [
      ...span.from !== undefined && !(before && samePrice(before, details)) ? [{ from: span.from, pence: details.price.entryAmountPence }] : [],
      ...changeMonths(span).flatMap(key => {
        const was = details
        details = withChange(details, span.changes[key]!)
        return samePrice(was, details) ? [] : [{ from: key, pence: details.price.entryAmountPence }]
      }),
      ...span.to !== undefined && next?.from !== shiftItemMonth(span.to, 1) ? [{ from: shiftItemMonth(span.to, 1), pence: null }] : [],
    ]
  })
  return all.filter(change => change.from > month)
}

const samePrice = (a: ItemDetails, b: ItemDetails) => a.price.entryAmountPence === b.price.entryAmountPence && a.price.frequency === b.price.frequency

/**
 * Sets a price from a month, or stops the item then, which takes anything planned after with it. `replaces` is the month
 * of the change this one moves. Fixed amounts add up to their own price, so theirs changes only with the item's split.
 */
export function setItemPrice(budget: MonthlyBudget, itemId: string, change: PriceChange, replaces?: string): MonthlyBudget {
  let from = replaces !== undefined && replaces !== change.from ? removePriceChange(budget, itemId, replaces) : budget
  const { pence } = change
  if (pence === null) return updateBudgetAtMonth(from, change.from, items => items.filter(row => row.id !== itemId))
  // A price in the month it stops takes the stop's place, so it stays one item and later edits reach all of it.
  if (from.items.some(row => row.id === itemId && !detailsAt(row, change.from) && row.spans.some(span => span.to === shiftItemMonth(change.from, -1)))) from = removePriceChange(from, itemId, change.from)
  const item = from.items.find(row => row.id === itemId)
  if (!item) return budget
  const details = detailsAt(item, change.from)
  if ((details ?? nearest(item, change.from)).split.funding === 'fixed') return budget
  const priced = (row: BudgetItem): BudgetItem => ({ ...row, entryAmountPence: pence, amountPence: monthlyContributionPence(pence, row.frequency) })
  return updateBudgetAtMonth(from, change.from, items => details
    ? items.map(row => row.id === itemId ? priced(row) : row)
    : [...items, priced(itemOf(itemId, nearest(item, change.from)))])
}

/** Whether changing the price takes more than a monthly number: a yearly item, or fixed amounts, which are its split. */
export const moreThanAPrice = ({ price, split }: ItemDetails): boolean => price.frequency !== 'monthly' || split.funding === 'fixed'

/** The item as it last was before a month it's missing from, or as it first will be. */
function nearest(item: DatedItem, month: string): ItemDetails {
  const before = item.spans.filter(span => span.to !== undefined && span.to < month).at(-1)
  return before ? detailsAt(item, before.to!)! : item.spans[0]!.starts
}

/** Takes away the price change, stop or return in a month, so what came before it runs on. */
export function removePriceChange(budget: MonthlyBudget, itemId: string, month: string): MonthlyBudget {
  const item = budget.items.find(row => row.id === itemId)
  if (!item) return budget
  const before = shiftItemMonth(month, -1)
  const saved = (spans: DatedItem['spans']): MonthlyBudget => ({ ...budget, items: budget.items.map(row => row === item ? { ...item, spans } : row) })
  const returns = item.spans.findIndex((span, index) => index > 0 && span.from === month)
  if (returns > 0) return saved(item.spans.filter((_, index) => index !== returns))
  const stops = item.spans.findIndex(span => span.to === before)
  if (stops >= 0) {
    const next = item.spans[stops + 1]?.from
    return saved(item.spans.map((span, index) => {
      if (index !== stops) return span
      const { to, ...open } = span
      void to
      return next ? { ...open, to: shiftItemMonth(next, -1) } : open
    }))
  }
  const span = spanAt(item, month)
  if (!span?.changes[month]?.price) return budget
  const was = itemOf(itemId, detailsAt(item, before)!)
  return updateBudgetAtMonth(budget, month, items => items.map(row => row.id !== itemId ? row : {
    ...row, entryAmountPence: was.entryAmountPence, frequency: was.frequency, amountPence: was.amountPence,
    ...row.funding === 'fixed' || was.funding === 'fixed' ? splitOf(was) : {},
    ...row.frequency !== was.frequency ? { bill: was.bill } : {},
  }))
}

const splitOf = ({ funding, singleFunderId, customShares, contributions }: BudgetItem) => ({ funding, singleFunderId, customShares, contributions })

/**
 * Every later price of an item at once, as its form lists them: what isn't listed goes, and what's already so is left
 * alone. `frequency` is given when how often it's paid has changed, since that reaches each later price too.
 */
export function setLaterPrices(budget: MonthlyBudget, itemId: string, month: string, prices: readonly PriceChange[], frequency?: BudgetFrequency): MonthlyBudget {
  const planned = (from: MonthlyBudget) => { const item = from.items.find(row => row.id === itemId); return item ? laterPrices(item, month) : [] }
  const listed = (change: PriceChange) => prices.some(row => row.from === change.from && (row.pence === null) === (change.pence === null))
  const kept = planned(budget).reverse().filter(change => !listed(change)).reduce((next, change) => removePriceChange(next, itemId, change.from), budget)
  const item = kept.items.find(row => row.id === itemId), bill = item && detailsAt(item, month)?.bill
  // In date order: a stop takes what follows with it, so anything listed after it is put back.
  return [...prices].sort((a, b) => a.from.localeCompare(b.from)).reduce((next, change) => {
    const { pence } = change
    if (!planned(next).some(row => row.from === change.from && row.pence === pence)) next = setItemPrice(next, itemId, change)
    return pence === null || !frequency ? next : updateBudgetAtMonth(next, change.from, items => items.map(row => row.id !== itemId || row.frequency === frequency ? row
      : { ...row, frequency, bill, entryAmountPence: pence, amountPence: monthlyContributionPence(pence, frequency) }))
  }, kept)
}
