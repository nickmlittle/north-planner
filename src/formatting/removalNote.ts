import { laterDates } from '../domain/datedItemEdits'
import type { BudgetItem, MonthlyBudget } from '../domain/monthlyBudget'
import { formatGBP } from './money'
import { formatMonth } from './month'

/** What removing an item from a month takes away beyond it: the changes and returns planned later. Absent when there are none. */
export function removalNote(budget: Pick<MonthlyBudget, 'items'>, item: BudgetItem, month: string): string | undefined {
  const dated = budget.items.find(row => row.id === item.id)
  const later = dated ? laterDates(dated, month) : []
  const [first] = later
  if (!first) return undefined
  if (later.length > 1 || first.change === 'returns') {
    const months = later.map(row => formatMonth(row.month))
    return `This also removes what’s planned for it in ${months.length > 1 ? `${months.slice(0, -1).join(', ')} and ${months.at(-1)}` : months[0]}.`
  }
  const { price, ...others } = first.change
  return price && !Object.keys(others).length ? `This also removes the change to ${formatGBP(price.entryAmountPence / 100)} in ${formatMonth(first.month)}.` : `This also removes its change in ${formatMonth(first.month)}.`
}
