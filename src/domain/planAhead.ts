import type { BudgetDocument } from './budgetDocument'
import { itemOf, itemDates, detailsAt, type DatedItem } from './datedItems'
import { laterPrices } from './itemPrices'
import { shiftItemMonth, type BudgetItem } from './budgetItem'
import { incomeDateMarkers, type MonthlyBudget } from './monthlyBudget'
import { planChanges, type ItemChangeField } from './planChanges'
import { planFit, type PlanFit } from './sectionsModel'

/** The plan as it is now, and what's already set to change. Everything here is read from the dated plan; nothing is stored. */

/** An item's next price, start or stop. The amount is by the month, as items are listed. */
export type ItemNext = { from: string; kind: 'price' | 'starts' | 'stops'; amountPence?: number; /** Later ones after it. */ more: number }

export function itemNow(item: DatedItem, month: string): { now: BudgetItem | null; next?: ItemNext } {
  const at = (when: string) => { const details = detailsAt(item, when); return details && itemOf(item.id, details) }
  const now = at(month), [change, ...more] = laterPrices(item, month)
  if (!change) return { now }
  return { now, next: { from: change.from, ...change.pence === null ? { kind: 'stops' } : { kind: now ? 'price' : 'starts', amountPence: at(change.from)!.amountPence }, more: more.length } }
}

/** One line of the plan's list: the item as it is, or as it starts when it hasn't yet (`now` is null). */
export type PlanLine = { item: BudgetItem; now: BudgetItem | null; next?: ItemNext }

/** Everything in the plan at a month, with what's still to start. */
export function planLines(budget: Pick<MonthlyBudget, 'items'>, month: string): PlanLine[] {
  return budget.items.flatMap(row => {
    const line = itemNow(row, month), item = line.now ?? (line.next && itemFrom(budget, row.id, month)?.item)
    return item ? [{ item, ...line }] : []
  })
}

/** An item to open: as it is that month, or as it starts when it hasn't yet, with the month its changes would start from. */
export function itemFrom(budget: Pick<MonthlyBudget, 'items'>, itemId: string, month: string): { item: BudgetItem; month: string } | undefined {
  const row = budget.items.find(item => item.id === itemId)
  for (const when of row ? [month, ...laterPrices(row, month).map(change => change.from)] : []) {
    const item = itemNow(row!, when).now
    if (item) return { item, month: when }
  }
  return undefined
}

export type AheadChange =
  | { kind: 'added' | 'removed'; item: BudgetItem }
  | { kind: 'changed'; item: BudgetItem; before: BudgetItem; fields: ItemChangeField[] }
  | { kind: 'pay'; sourceId: string; personId: string; name: string; beforePence: number; afterPence: number }
export type AheadMonth = { month: string; fit: PlanFit; changes: AheadChange[] }

/** Each later month where the plan or the pay changes, with what it leaves. `include` is a month to list even with nothing in it. */
export function planAhead(document: BudgetDocument, month: string, include?: string): AheadMonth[] {
  const dates = new Set([...itemDates(document.budget.items), ...incomeDateMarkers(document.budget), ...include ? [include] : []])
  return [...dates].filter(date => date > month).sort().flatMap(date => {
    const { items, tidyUps, income } = planChanges(document, shiftItemMonth(date, -1), date)
    const changes: AheadChange[] = [
      ...items.map((change): AheadChange => change.kind === 'changed' ? { kind: change.kind, item: change.item, before: change.before, fields: change.fields } : change),
      ...tidyUps.map(({ kind, item, before, fields }): AheadChange => ({ kind, item, before, fields })),
      ...income.map((change): AheadChange => ({ kind: 'pay', ...change })),
    ]
    return changes.length || date === include ? [{ month: date, fit: planFit(document, date), changes }] : []
  })
}
