import { fixedAmountsFit, monthlyContributionPence, shiftItemMonth, validRecurringBill, type BudgetItem } from './budgetItem'
import { changeMonths, DETAILS, detailsAt, detailsOf, itemsAt, spanAt, withChange, type DatedItem, type ItemChange, type ItemDetail, type ItemDetails, type ItemSpan } from './datedItems'
import { sameValue } from './undo'

/**
 * Edits to dated items. Each records only the details that changed, from the month edited, so it runs until that same
 * detail of that same item next changes.
 */

/** The details that differ between two versions of an item. */
export const changedDetails = (before: ItemDetails, after: ItemDetails): ItemDetail[] => DETAILS.filter(detail => !sameValue(before[detail], after[detail]))

const splitFits = ({ price, split }: ItemDetails) => split.funding !== 'fixed' || fixedAmountsFit(split.contributions, monthlyContributionPence(price.entryAmountPence, price.frequency))
const billFits = ({ price, bill }: ItemDetails) => bill === undefined || validRecurringBill(bill, price.frequency)

/**
 * A change to these details, with the ones that depend on them: a fixed split is always saved with the price it adds up
 * to, and a new frequency with its bill. So an earlier edit can't leave half of the pair behind.
 */
export function changeOf(before: ItemDetails, after: ItemDetails, details: readonly ItemDetail[]): ItemChange {
  const kept = new Set(details)
  if ((kept.has('price') || kept.has('split')) && after.split.funding === 'fixed') kept.add('price').add('split')
  if (kept.has('price') && before.price.frequency !== after.price.frequency) kept.add('bill')
  return Object.fromEntries(DETAILS.filter(detail => kept.has(detail)).map(detail => [detail, after[detail] ?? null]))
}

/**
 * Puts these details in force from `month`, leaving the month's other changes as they are. A `planned` detail stays a
 * change even when it now matches the month before.
 */
function setDetails(span: ItemSpan, month: string, after: ItemDetails, details: readonly ItemDetail[], planned: readonly ItemDetail[] = []): ItemSpan {
  if (span.from !== undefined && month <= span.from) return { ...span, starts: after }
  const before = detailsAt({ id: '', spans: [span] }, shiftItemMonth(month, -1))!
  const own = span.changes[month] ?? {}, was = withChange(before, own)
  // Only there for the detail being edited (see changeOf), and no longer different.
  const leftOver = (detail: ItemDetail) => sameValue(before[detail], after[detail]) && (
    detail === 'price' ? details.includes('split') && was.split.funding === 'fixed'
      : detail === 'split' ? details.includes('price') && was.split.funding === 'fixed'
        : detail === 'bill' && details.includes('price') && was.price.frequency !== before.price.frequency)
  const kept = DETAILS.filter(detail => details.includes(detail) ? planned.includes(detail) || !sameValue(before[detail], after[detail])
    : own[detail] !== undefined && !leftOver(detail))
  return { ...span, changes: withMonth(span.changes, month, changeOf(before, after, kept)) }
}

function withMonth(changes: ItemSpan['changes'], month: string, change: ItemChange): ItemSpan['changes'] {
  const next = { ...changes, [month]: change }
  if (!Object.keys(change).length) delete next[month]
  return Object.fromEntries(Object.entries(next).sort(([a], [b]) => a.localeCompare(b)))
}

/** Later months keep the split and bill they had where the edited ones don't fit their own price, and only for as long as they don't. */
function keepLaterRight(edited: ItemSpan, original: ItemSpan, month: string): ItemSpan {
  let span = edited
  for (const later of changeMonths(edited).filter(key => key > month)) {
    const [before, wasBefore] = [span, original].map(row => detailsAt({ id: '', spans: [row] }, shiftItemMonth(later, -1))!) as [ItemDetails, ItemDetails]
    const was = detailsAt({ id: '', spans: [original] }, later)!
    let change = span.changes[later]!
    // A fixed split goes back with the price it was made for.
    if (!splitFits(withChange(before, change))) change = { ...change, price: was.price, split: was.split }
    if (!billFits(withChange(before, change))) {
      if (change.price) change = { ...change, bill: was.bill ?? null }
      // A new bill date made for the old frequency means nothing now, so the edited bill runs on.
      else { change = { ...change }; delete change.bill }
    }
    for (const [detail, fits] of [['split', splitFits], ['bill', billFits]] as const) {
      if (change[detail] === undefined || !change.price || change.split?.funding === 'fixed') continue
      const rest = { ...change }
      delete rest[detail]
      const needed = !fits(withChange(wasBefore, rest)), same = sameValue(before[detail], withChange(before, change)[detail])
      if (needed && same) change = rest
    }
    span = { ...span, changes: withMonth(span.changes, later, change) }
  }
  return span
}

const replaceSpan = (item: DatedItem, old: ItemSpan, span: ItemSpan): DatedItem => ({ ...item, spans: item.spans.map(row => row === old ? span : row) })

/** The item without anything from `month` on, or null when that's all of it. */
function endBefore(item: DatedItem, month: string): DatedItem | null {
  const spans = item.spans.filter(span => span.from === undefined || span.from < month).map(span => span.to !== undefined && span.to < month ? span
    : { ...span, to: shiftItemMonth(month, -1), changes: Object.fromEntries(Object.entries(span.changes).filter(([key]) => key < month)) })
  return spans.length ? { ...item, spans } : null
}

/** New items from `month`, each until `through` or, if it already comes back later, until then. */
function addItems(items: DatedItem[], added: BudgetItem[], month: string, through?: string): DatedItem[] {
  return added.reduce((list, row) => {
    const existing = list.find(item => item.id === row.id)
    const next = existing?.spans.find(span => span.from !== undefined && span.from > month)?.from
    const ends = [through, next && shiftItemMonth(next, -1)].filter((end): end is string => !!end).sort()[0]
    const span: ItemSpan = { from: month, ...ends ? { to: ends } : {}, starts: detailsOf(row), changes: {} }
    if (!existing) return [...list, { id: row.id, spans: [span] }]
    const spans = [...existing.spans, span].sort((a, b) => (a.from ?? '').localeCompare(b.from ?? ''))
    return list.map(item => item === existing ? { ...item, spans } : item)
  }, items)
}

/** What an edit to a month's list did: the items it added, removed and changed. */
function compare(items: DatedItem[], month: string, change: (items: BudgetItem[]) => BudgetItem[]) {
  const before = itemsAt(items, month), after = change(before)
  const next = new Map(after.map(row => [row.id, row]))
  const changed = new Map(before.flatMap(row => {
    const now = next.get(row.id)
    const details = now ? changedDetails(detailsOf(row), detailsOf(now)) : []
    return now && details.length ? [[row.id, { after: detailsOf(now), details }] as const] : []
  }))
  const had = new Set(before.map(row => row.id))
  return { changed, removed: new Set(before.filter(row => !next.has(row.id)).map(row => row.id)), added: after.filter(row => !had.has(row.id)) }
}

/** Changes a month's list. Changed details and added items run on from it; a removed item ends the month before. */
export function editMonth(items: DatedItem[], month: string, change: (items: BudgetItem[]) => BudgetItem[]): DatedItem[] {
  const { changed, removed, added } = compare(items, month, change)
  if (!changed.size && !removed.size && !added.length) return items
  const kept = items.flatMap(item => {
    if (removed.has(item.id)) return endBefore(item, month) ?? []
    const edit = changed.get(item.id)
    if (!edit) return item
    const span = spanAt(item, month)!
    return replaceSpan(item, span, keepLaterRight(setDetails(span, month, edit.after, edit.details), span, month))
  })
  return addItems(kept, added, month)
}

const LINKED: readonly ItemDetail[] = ['price', 'split', 'bill']

/** Changes or adds items from `from` through `through`, over any change to the same details in between, then puts back what they were. */
export function editRange(items: DatedItem[], from: string, through: string, change: (items: BudgetItem[]) => BudgetItem[]): DatedItem[] {
  const { changed, removed, added } = compare(items, from, change)
  if (removed.size) throw new Error('An item can’t be removed for some months only.')
  if (!changed.size && !added.length) return items
  const back = shiftItemMonth(through, 1)
  const edited = items.map(item => {
    const edit = changed.get(item.id)
    if (!edit) return item
    const original = spanAt(item, from)!
    const apply = (details: readonly ItemDetail[]) => {
      const inside = Object.entries(original.changes).flatMap(([month, row]): [string, ItemChange][] => {
        if (month <= from || month > through) return [[month, row]]
        const rest = Object.fromEntries(Object.entries(row).filter(([detail]) => !details.includes(detail as ItemDetail)))
        return Object.keys(rest).length ? [[month, rest]] : []
      })
      let span = setDetails({ ...original, changes: Object.fromEntries(inside) }, from, edit.after, details)
      if (original.to === undefined || original.to >= back) {
        const after = detailsAt(item, back)!, own = original.changes[back] ?? {}
        // A change already planned for then stays one, unless all it did was go back to what applied before the range.
        const before = detailsAt({ id: '', spans: [original] }, shiftItemMonth(from, -1))
        span = setDetails(span, back, after, details, details.filter(detail => own[detail] !== undefined && !(before && sameValue(before[detail], after[detail]))))
      }
      return span
    }
    const fits = (span: ItemSpan) => {
      let now = span.starts
      return [now, ...changeMonths(span).map(month => now = withChange(now, span.changes[month]!))].every(row => splitFits(row) && billFits(row))
        && Object.values(span.changes).every(row => row.split?.funding !== 'fixed' || row.price)
    }
    const narrow = apply(edit.details)
    // A split or bill changed inside the range was made for a price that no longer applies there.
    return replaceSpan(item, original, fits(narrow) ? narrow : apply([...new Set([...edit.details, ...LINKED])]))
  })
  return addItems(edited, added, from, through)
}

/** What's planned for an item after `month`, which removing it from then takes away too. */
export function laterDates(item: DatedItem, month: string): { month: string; change: ItemChange | 'returns' }[] {
  const span = spanAt(item, month)
  return [
    ...span ? changeMonths(span).filter(key => key > month).map(key => ({ month: key, change: span.changes[key]! })) : [],
    ...item.spans.flatMap(row => row.from !== undefined && row.from > month ? [{ month: row.from, change: 'returns' as const }] : []),
  ]
}

/** The first month after `month` when one of these details changes or the item has ended; null when it runs on. */
export function nextDate(item: DatedItem, month: string, details: readonly ItemDetail[]): string | null {
  const span = spanAt(item, month)
  if (!span) return null
  return changeMonths(span).find(key => key > month && details.some(detail => span.changes[key]![detail] !== undefined))
    ?? (span.to !== undefined ? shiftItemMonth(span.to, 1) : null)
}
