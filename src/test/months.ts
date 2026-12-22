import type { BudgetItem, MonthlyBudget } from '../domain/monthlyBudget'
import { copiesAt } from '../domain/monthlyCopies'

/**
 * Plans for tests, as whole months: each list applies until the next one given, however the budget saves its items.
 * What's read is a copy, so change it with one of the setters.
 */

/** For a budget literal: `{ ...plannedMonths({ '2026-11': [rent] }) }`. `always` is what applied before the first month. */
export const plannedMonths = (months: Record<string, BudgetItem[]> = {}, always?: BudgetItem[]): Pick<MonthlyBudget, 'snapshots' | 'importedBaseline'> => ({
  snapshots: Object.fromEntries(Object.entries(months).map(([month, items]) => [month, { items }])),
  ...always ? { importedBaseline: always } : {},
})

/** Replaces the whole plan. */
export function setMonths(budget: MonthlyBudget, months: Record<string, BudgetItem[]>, always?: BudgetItem[]): void {
  delete budget.importedBaseline
  Object.assign(budget, structuredClone(plannedMonths(months, always)))
}

/** The months given a list, and what applied before them. */
const wholeMonths = (budget: MonthlyBudget) => structuredClone({
  months: Object.fromEntries(Object.entries(budget.snapshots).map(([month, snapshot]) => [month, snapshot.items])),
  always: budget.importedBaseline,
})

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

export const itemsIn = (budget: MonthlyBudget, month: string): BudgetItem[] => structuredClone(copiesAt(budget, month))

/** Every version of every item. */
export function everyItem(budget: MonthlyBudget): BudgetItem[] {
  const { months, always } = wholeMonths(budget)
  return [...always ?? [], ...Object.values(months).flat()]
}

/** What applied before the first month given. */
export function setAlways(budget: MonthlyBudget, items: BudgetItem[]): void {
  setMonths(budget, wholeMonths(budget).months, items)
}

/** The plan as it's saved, to compare or put back whole. */
export const savedPlan = (budget: MonthlyBudget): ReturnType<typeof plannedMonths> => ({
  snapshots: budget.snapshots, ...budget.importedBaseline ? { importedBaseline: budget.importedBaseline } : {},
})

/** Changes that month's list, from it until the next month given: return the new one, or change it in place. */
export function editIn(budget: MonthlyBudget, month: string, change: (items: BudgetItem[]) => BudgetItem[] | void): void {
  const items = itemsIn(budget, month)
  setMonth(budget, month, change(items) ?? items)
}
