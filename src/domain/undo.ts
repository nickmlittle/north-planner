import type { BudgetDocument } from './budgetDocument'
import { foldMainBalance } from './mainBalance'

type Change = (current: BudgetDocument) => BudgetDocument

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
/** Equal however the keys are ordered: a budget read back from the server can order them differently. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((value, index) => sameValue(value, b[index]))
  if (!isRecord(a) || !isRecord(b)) return false
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every(key => sameValue(a[key], b[key]))
}

/** The budget just before a press and just after. Filled as the change is made, which React can leave until it draws. */
export type Press = { before?: BudgetDocument; after?: BudgetDocument }

/** Makes `change`, noting in `press` what it did. */
export const noting = (press: Press, change: Change): Change => current => {
  press.before = current
  // As it's saved.
  press.after = foldMainBalance(change(current))
  return press.after
}

/**
 * Undo for a press: `restore` puts back the one record it wrote, which is what `record` reads. Once someone has changed
 * that record since, it's no longer this press's to undo, so nothing changes and the same budget comes back.
 */
export const undoing = (press: Press, record: (document: BudgetDocument) => unknown, restore: (current: BudgetDocument, before: BudgetDocument) => BudgetDocument): Change => current =>
  press.before && press.after && sameValue(record(current), record(press.after)) ? restore(current, press.before) : current
