import type { BudgetDocument } from './budgetDocument'
import { budgetTransfers } from './budgetTransfers'
import { resolveBudget, resolveIncomeSources, type BudgetItem, type MonthlyBudget } from './monthlyBudget'
import { sameDestination } from './cardTracker'

/**
 * What changed in a month's plan since the month before (audit 8, D6, F3), and "Looks right" (MP1). Both months come from
 * `resolveBudget`, so a month with no snapshot of its own compares as its source month. Rules: docs/product-design-spec.md,
 * "Starting the month".
 */

/** "Looks right" on a month's plan: when, and a hash of the month's resolved items at that moment. */
export type PlanCheck = { at: string; itemsHash: string }
/** Month (YYYY-MM) → its check. */
export type PlanChecks = Record<string, PlanCheck>

export type ItemChangeField = 'amount' | 'destination' | 'funding'
export type PlanChange =
  | { kind: 'added'; item: BudgetItem }
  | { kind: 'removed'; item: BudgetItem }
  | { kind: 'changed'; item: BudgetItem; before: BudgetItem; fields: ItemChangeField[] }
export type IncomeChange = { sourceId: string; personId: string; name: string; beforePence: number; afterPence: number }

export type PlanChanges = {
  from: string
  to: string
  /** New, then changed, then gone; each in the plan's own order. */
  items: PlanChange[]
  income: IncomeChange[]
  /** Available − planned, before and after: + unassigned, − over. */
  balance: { beforePence: number; afterPence: number }
  /** Planned and available in the later month. */
  plannedPence: number
  availablePence: number
}

const fundingKey = (item: BudgetItem) => JSON.stringify([item.funding, item.singleFunderId ?? null, Object.entries(item.customShares ?? {}).sort(), [...item.contributions ?? []].sort((a, b) => a.personId.localeCompare(b.personId)).map(row => [row.personId, row.amountPence])])

/** What differs between two versions of an item: its monthly amount, where it goes, and who funds it. */
export function itemChanges(before: BudgetItem, after: BudgetItem): ItemChangeField[] {
  return [
    ...before.amountPence !== after.amountPence || before.entryAmountPence !== after.entryAmountPence || before.frequency !== after.frequency ? ['amount' as const] : [],
    ...!sameDestination(before.destination, after.destination) ? ['destination' as const] : [],
    ...fundingKey(before) !== fundingKey(after) ? ['funding' as const] : [],
  ]
}

const balanceOf = (document: Pick<BudgetDocument, 'budget' | 'household'>, month: string, items: BudgetItem[]) => {
  const transfers = budgetTransfers(document.budget, document.household.adults.map(person => person.id), month, items)
  return { availablePence: transfers.availablePence, plannedPence: transfers.plannedPence, balancePence: transfers.availablePence - transfers.plannedPence }
}

/** `to`'s plan against `from`'s: items added, removed and changed, income that changed, and the balance before → after. */
export function planChanges(document: Pick<BudgetDocument, 'budget' | 'household'>, from: string, to: string): PlanChanges {
  const before = resolveBudget(document.budget, from).items, after = resolveBudget(document.budget, to).items
  const added: PlanChange[] = after.filter(item => !before.some(old => old.id === item.id)).map(item => ({ kind: 'added', item }))
  const changed: PlanChange[] = after.flatMap(item => {
    const old = before.find(row => row.id === item.id)
    const fields = old ? itemChanges(old, item) : []
    return old && fields.length ? [{ kind: 'changed' as const, item, before: old, fields }] : []
  })
  const removed: PlanChange[] = before.filter(item => !after.some(row => row.id === item.id)).map(item => ({ kind: 'removed', item }))
  const incomeBefore = resolveIncomeSources(document.budget, from), incomeAfter = resolveIncomeSources(document.budget, to)
  const adults = new Set(document.household.adults.map(person => person.id))
  const income = [...new Set([...incomeBefore, ...incomeAfter].map(source => source.id))].flatMap(id => {
    const old = incomeBefore.find(row => row.id === id), now = incomeAfter.find(row => row.id === id)
    const source = (now ?? old)!
    const beforePence = old?.amountPence ?? 0, afterPence = now?.amountPence ?? 0
    return beforePence !== afterPence && adults.has(source.personId) ? [{ sourceId: id, personId: source.personId, name: source.name, beforePence, afterPence }] : []
  })
  const was = balanceOf(document, from, before), is = balanceOf(document, to, after)
  return { from, to, items: [...added, ...changed, ...removed], income, balance: { beforePence: was.balancePence, afterPence: is.balancePence }, plannedPence: is.plannedPence, availablePence: is.availablePence }
}

/** A short, stable hash of a month's resolved items (FNV-1a over their JSON, ordered by id): what Looks right saw. */
export function itemsHash(budget: MonthlyBudget, month: string): string {
  const items = [...resolveBudget(budget, month).items].sort((a, b) => a.id.localeCompare(b.id))
  const text = JSON.stringify(items)
  let hash = 0x811c9dc5
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return `${hash.toString(16).padStart(8, '0')}:${items.length}`
}

export type PlanCheckState = 'unchecked' | 'checked' | 'changed'

/** Looks right was pressed for the month (checked), and the plan has changed since (changed), or never (unchecked). */
export function planCheckState(document: Pick<BudgetDocument, 'budget' | 'planChecks'>, month: string): { state: PlanCheckState; at?: string } {
  const check = document.planChecks?.[month]
  if (!check) return { state: 'unchecked' }
  return { state: check.itemsHash === itemsHash(document.budget, month) ? 'checked' : 'changed', at: check.at }
}

/** "Looks right": store when, and what the month's items were. */
export function checkPlan<T extends Pick<BudgetDocument, 'budget' | 'planChecks'>>(document: T, month: string, now: Date): T {
  return { ...document, planChecks: { ...document.planChecks, [month]: { at: now.toISOString(), itemsHash: itemsHash(document.budget, month) } } }
}

/** Undo "Looks right": the month's check as it was before (or none). */
export function restorePlanCheck<T extends Pick<BudgetDocument, 'planChecks'>>(document: T, month: string, check: PlanCheck | undefined): T {
  const planChecks = { ...document.planChecks }
  if (check) planChecks[month] = check
  else delete planChecks[month]
  const next = { ...document, planChecks } as T & { planChecks?: PlanChecks }
  if (!Object.keys(planChecks).length) delete next.planChecks
  return next
}

export function validPlanChecks(value: unknown): value is PlanChecks {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  return Object.entries(value).every(([month, check]) => /^\d{4}-(0[1-9]|1[0-2])$/.test(month) && !!check && typeof check === 'object' && !Array.isArray(check)
    && typeof (check as PlanCheck).at === 'string' && !Number.isNaN(Date.parse((check as PlanCheck).at)) && typeof (check as PlanCheck).itemsHash === 'string' && !!(check as PlanCheck).itemsHash)
}
