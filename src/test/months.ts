import { itemsAt, itemVersions } from '../domain/datedItems'
import type { BudgetItem, MonthlyBudget } from '../domain/monthlyBudget'
import { copiesFromItems, itemsFromCopies } from '../domain/monthlyCopies'

/**
 * Plans for tests, as whole months: each list applies until the next one given, however the budget saves its items.
 * What's read is a copy, so change it with one of the setters.
 */

/** For a budget literal: `{ ...plannedMonths({ '2026-11': [rent] }) }`. `always` is what applied before the first month. */
export const plannedMonths = (months: Record<string, BudgetItem[]> = {}, always?: BudgetItem[]): Pick<MonthlyBudget, 'items'> => ({
  items: itemsFromCopies({ snapshots: Object.fromEntries(Object.entries(months).map(([month, items]) => [month, { items }])), ...always ? { importedBaseline: always } : {} }),
})

/** Replaces the whole plan. */
export function setMonths(budget: MonthlyBudget, months: Record<string, BudgetItem[]>, always?: BudgetItem[]): void {
  budget.items = structuredClone(plannedMonths(months, always).items)
}

/** The months where the plan changes, and what applied before them. */
function wholeMonths(budget: MonthlyBudget) {
  const { snapshots, importedBaseline } = structuredClone(copiesFromItems(budget.items))
  return { months: Object.fromEntries(Object.entries(snapshots).map(([month, snapshot]) => [month, snapshot.items])), always: importedBaseline }
}

export function setMonth(budget: MonthlyBudget, month: string, items: BudgetItem[]): void {
  const { months, always } = wholeMonths(budget)
  setMonths(budget, { ...months, [month]: items }, always)
}

/** That month follows the one before it again. */
export function dropMonth(budget: MonthlyBudget, month: string): void {
  const { months, always } = wholeMonths(budget)
  delete months[month]
  setMonths(budget, months, always)
}

/** Changes every month's list: return the new one, or change it in place. */
export function editEveryMonth(budget: MonthlyBudget, change: (items: BudgetItem[]) => BudgetItem[] | void): void {
  const { months, always } = wholeMonths(budget)
  const edit = (items: BudgetItem[]) => change(items) ?? items
  setMonths(budget, Object.fromEntries(Object.entries(months).map(([month, items]) => [month, edit(items)])), always && edit(always))
}

export const itemsIn = (budget: MonthlyBudget, month: string): BudgetItem[] => structuredClone(itemsAt(budget.items, month))

/** Every version of every item. */
export const everyItem = (budget: MonthlyBudget): BudgetItem[] => structuredClone(budget.items.flatMap(itemVersions))

/** What applied before the first month given. */
export function setAlways(budget: MonthlyBudget, items: BudgetItem[]): void {
  setMonths(budget, wholeMonths(budget).months, items)
}

/** The plan as it's saved, to compare or put back whole. */
export const savedPlan = (budget: MonthlyBudget): Pick<MonthlyBudget, 'items'> => ({ items: budget.items })

/** Changes that month's list, from it until the next month given: return the new one, or change it in place. */
export function editIn(budget: MonthlyBudget, month: string, change: (items: BudgetItem[]) => BudgetItem[] | void): void {
  const items = itemsIn(budget, month)
  setMonth(budget, month, change(items) ?? items)
}
