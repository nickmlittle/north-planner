import { shiftItemMonth, type BudgetItem } from './budgetItem'
import { changedDetails, changeOf } from './datedItemEdits'
import { detailsOf, itemDates, itemOf, itemsAt, type DatedItem, type ItemDetails } from './datedItems'
import { sameValue } from './undo'

/**
 * How budgets were saved before version 4: every item copied into each month that changed, each copy applying until the
 * next. These turn those copies into dated items, and back again if the old format is ever needed.
 */
export interface MonthlyCopies {
  snapshots: Record<string, { items: BudgetItem[]; imported?: boolean }>
  /** What applied before the first saved month. */
  importedBaseline?: BudgetItem[]
}

/** A month's items by the old rule: the latest copy on or before it, or else the imported ones. */
export function copiesAt(copies: MonthlyCopies, month: string): BudgetItem[] {
  const latest = Object.keys(copies.snapshots).filter(key => key <= month).sort().at(-1)
  return latest ? copies.snapshots[latest]!.items : copies.importedBaseline ?? []
}

export function itemsFromCopies(copies: MonthlyCopies): DatedItem[] {
  const boundaries: { month?: string; items: BudgetItem[] }[] = [
    ...copies.importedBaseline ? [{ items: copies.importedBaseline }] : [],
    ...Object.keys(copies.snapshots).sort().map(month => ({ month, items: copies.snapshots[month]!.items })),
  ]
  const dated = new Map(inOrder(boundaries.map(row => row.items.map(item => item.id))).map(id => [id, { id, spans: [] } as DatedItem]))
  let before = new Map<string, ItemDetails>()
  for (const { month, items } of boundaries) {
    const now = new Map(items.map(item => [item.id, detailsOf(item)]))
    for (const [id, details] of now) {
      const was = before.get(id), { spans } = dated.get(id)!
      if (!was) { spans.push({ ...month !== undefined ? { from: month } : {}, starts: details, changes: {} }); continue }
      const changed = changedDetails(was, details)
      if (changed.length) spans.at(-1)!.changes[month!] = changeOf(was, details, changed)
    }
    for (const id of before.keys()) if (!now.has(id)) dated.get(id)!.spans.at(-1)!.to = shiftItemMonth(month!, -1)
    before = now
  }
  return [...dated.values()]
}

/** One order for every id: the latest list's, with ids only in earlier ones put beside their neighbours there. */
function inOrder(lists: string[][]): string[] {
  const order = [...lists.at(-1) ?? []]
  for (const list of lists.slice(0, -1).reverse()) {
    list.forEach((id, index) => {
      if (order.includes(id)) return
      const next = index ? order.indexOf(list[index - 1]!) + 1 : order.findIndex(placed => list.includes(placed))
      order.splice(next < 0 ? order.length : next, 0, id)
    })
  }
  return order
}

/** A full copy at every month where something changes. */
export function copiesFromItems(items: DatedItem[]): MonthlyCopies {
  const always = items.flatMap(item => item.spans[0]!.from === undefined ? [itemOf(item.id, item.spans[0]!.starts)] : [])
  return {
    snapshots: Object.fromEntries(itemDates(items).map(month => [month, { items: itemsAt(items, month) }])),
    ...always.length ? { importedBaseline: always } : {},
  }
}

/** Whether both hold the same items, amounts and split in every month there could be. Order isn't compared: no figure depends on it. */
export function sameEveryMonth(copies: MonthlyCopies, items: DatedItem[]): boolean {
  const dates = [...new Set([...Object.keys(copies.snapshots), ...itemDates(items)])].sort()
  // Nothing changes between two dates, so each date and a month before the first are every month.
  const months = dates.length ? [shiftItemMonth(dates[0]!, -1), ...dates] : ['2000-01']
  return months.every(month => {
    const was = copiesAt(copies, month), is = new Map(itemsAt(items, month).map(item => [item.id, item]))
    // Through its details, so a field North no longer reads isn't a difference.
    return was.length === is.size && was.every(item => sameValue(itemOf(item.id, detailsOf(item)), is.get(item.id)) && item.amountPence === is.get(item.id)?.amountPence)
  })
}
