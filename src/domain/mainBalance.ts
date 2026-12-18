import type { BudgetDocument } from './budgetDocument'
import type { BudgetDestination, BudgetItem } from './monthlyBudget'
import { potFirst } from './monthlyBudget'

/**
 * An account's main balance is one pot (the one flagged `main`), so anything that names such an account itself, whether
 * a plan item or card spend sorted to it, means that pot. This rewrites those sorts, rules and plan items to name the
 * pot, so nothing is missed or counted twice. It runs when a document is read and each time it's saved, and returns the
 * same object when there's nothing to change.
 */
export function foldMainBalance<T extends Pick<BudgetDocument, 'budget' | 'card'>>(document: T): T {
  const { budget, card } = document
  if (!budget.pots.some(pot => pot.main)) return document
  let changed = false
  const fold = (destination: BudgetDestination): BudgetDestination => {
    const next = potFirst(budget, destination)
    if (next !== destination) changed = true
    return next
  }
  const items = (list: BudgetItem[]) => list.map(item => item.destination.kind === 'account' && potFirst(budget, item.destination) !== item.destination ? { ...item, destination: fold(item.destination) } : item)
  const snapshots = Object.fromEntries(Object.entries(budget.snapshots).map(([month, snapshot]) => [month, { ...snapshot, items: items(snapshot.items) }]))
  const importedBaseline = budget.importedBaseline && items(budget.importedBaseline)
  const transactions = card?.transactions.map(row => !row.sort?.lines.some(line => line.destination.kind === 'account') ? row
    : { ...row, sort: { ...row.sort, lines: row.sort.lines.map(line => ({ ...line, destination: fold(line.destination) })) } })
  const rules = card?.rules.map(rule => ({
    ...rule,
    ...rule.destination ? { destination: fold(rule.destination) } : {},
    ...rule.split ? { split: rule.split.map(part => ({ ...part, destination: fold(part.destination) })) } : {},
  }))
  if (!changed) return document
  return { ...document, budget: { ...budget, snapshots, ...importedBaseline ? { importedBaseline } : {} }, ...card ? { card: { ...card, transactions: transactions!, rules: rules! } } : {} }
}
