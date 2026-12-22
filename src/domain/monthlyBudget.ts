import { isAccountTypeId, type AccountTypeId } from './accountTypes'
import { shiftItemMonth, validBudgetItem, type BudgetDestination, type BudgetItem } from './budgetItem'
import { changedDetails, editMonth, editRange, nextDate } from './datedItemEdits'
import { detailsOf, itemDates, itemsAt, validDatedItems, type DatedItem, type ItemDetail } from './datedItems'
import type { MonthlyCopies } from './monthlyCopies'

export { DEFAULT_REMIND_WEEKS, monthlyContributionPence, REMIND_WEEKS, validRecurringBill } from './budgetItem'
export type { BillDay, BillPaidBy, BudgetDestination, BudgetFrequency, BudgetItem, FixedContribution, FundingRule, RecurringBill, RemindWeeks } from './budgetItem'

export type IncomeSourceType = 'employment' | 'additional'

export interface BudgetCategory { id: string; name: string }
export interface BudgetAccount { id: string; name: string; ownerPersonIds: string[]; provider?: string; accountTypeId?: AccountTypeId; legacyOwner?: string }
export interface BudgetPot {
  id: string; name: string; accountId: string; kind?: 'spending' | 'savings' | 'credit-card'; provider?: string
  /** This pot is its account's main balance (what its cards spend from), not a pot inside it. At most one per account. */
  main?: true
}
export interface IncomePolicyValue { mode: 'all-income' | 'live-on'; liveOnPence: number; surplusDestination?: BudgetDestination }
export interface IncomePolicy { personId: string; base: IncomePolicyValue; changes: Record<string, IncomePolicyValue> }
export interface IncomeSource {
  id: string
  personId: string
  name: string
  type: IncomeSourceType
  baseAmountPence: number
  baseEffectiveFrom?: string
  changes: Record<string, number>
  liveOnPence?: number
  surplusDestination?: BudgetDestination
  /** Employment only: when pay arrives (Home's "money arrives" dates). Shared by every month. */
  payday?: { day: number; ifNotWorkingDay: 'previous' | 'next' }
  /** Employment only: the account this pay lands in ("Pay lands in"), the source of its person's funding steps. Shared by every month. */
  landsInAccountId?: string
}
export interface MonthlyBudget {
  accounts: BudgetAccount[]
  pots: BudgetPot[]
  categories: BudgetCategory[]
  /** Every item once, with its dates. Read a month with `resolveBudget`. */
  items: DatedItem[]
  incomeSources: IncomeSource[]
  incomePolicies: IncomePolicy[]
}
/** A budget as version 3 saved it, with every item copied into each month that changed. */
export type CopiedBudget = Omit<MonthlyBudget, 'items'> & MonthlyCopies

export interface ResolvedIncomeSource extends IncomeSource { amountPence: number }
export interface ResolvedBudget {
  items: BudgetItem[]
  /** The last month, up to this one, when anything in the plan started, changed or stopped. */
  sourceMonth: string | null
  nextBudgetMonth: string | null
  hasExplicitBudget: boolean
  importedBaseline: boolean
}

export function defaultMonthlyBudget(): MonthlyBudget {
  return { accounts: [], pots: [], categories: [], items: [], incomeSources: [], incomePolicies: [] }
}

/** Each month worked out once for a plan, as many screens ask for the same ones. A changed plan is a new list. */
const resolved = new WeakMap<DatedItem[], Map<string, ResolvedBudget>>()

export function resolveBudget(budget: Pick<MonthlyBudget, 'items'>, month: string): ResolvedBudget {
  let months = resolved.get(budget.items)
  if (!months) resolved.set(budget.items, months = new Map())
  let found = months.get(month)
  if (!found) months.set(month, found = resolveMonth(budget.items, month))
  return found
}

function resolveMonth(items: DatedItem[], month: string): ResolvedBudget {
  const dates = itemDates(items)
  const sourceMonth = dates.filter(key => key <= month).at(-1) ?? null
  return {
    items: itemsAt(items, month), sourceMonth, nextBudgetMonth: dates.find(key => key > month) ?? null, hasExplicitBudget: sourceMonth === month,
    importedBaseline: !sourceMonth && items.some(item => item.spans[0]!.from === undefined),
  }
}

/**
 * The first month with a plan. Months before it show spend only, "before the plan", never "over"
 * against £0.00. Absent when an item has always applied, or nothing is planned yet.
 */
export function planStartMonth(budget: Pick<MonthlyBudget, 'items'>): string | undefined {
  const starts = budget.items.map(item => item.spans[0]!.from)
  return starts.includes(undefined) ? undefined : starts.sort()[0]
}

/** Inclusive calendar-month range affected by an edit; null means no later boundary. */
export interface MonthEditScope { fromMonth: string; throughMonth: string | null }

function editScope(month: string, boundaries: string[]): MonthEditScope {
  const next = boundaries.filter(key => key > month).sort()[0]
  return { fromMonth: month, throughMonth: next ? shiftItemMonth(next, -1) : null }
}

/** How long these details last once an item is edited in a month: until one of them next changes, or the item ends. */
export function itemEditScope(budget: Pick<MonthlyBudget, 'items'>, itemId: string, month: string, details: readonly ItemDetail[]): MonthEditScope {
  const item = budget.items.find(row => row.id === itemId)
  const next = item && nextDate(item, month, details)
  return editScope(month, next ? [next] : [])
}

/** How long an edit lasts: the earliest end of what it changed. An added or removed item, or no change, has no end. */
export function editScopeOf(before: Pick<MonthlyBudget, 'items'>, after: Pick<MonthlyBudget, 'items'>, month: string): MonthEditScope {
  const was = new Map(resolveBudget(before, month).items.map(item => [item.id, item]))
  const ends = resolveBudget(after, month).items.flatMap(item => {
    const old = was.get(item.id), details = old && old !== item ? changedDetails(detailsOf(old), detailsOf(item)) : []
    const { throughMonth } = details.length ? itemEditScope(after, item.id, month, details) : { throughMonth: null }
    return throughMonth ?? []
  })
  return { fromMonth: month, throughMonth: ends.sort()[0] ?? null }
}

export function incomeEditScope(source: IncomeSource, month: string): MonthEditScope {
  return editScope(month, Object.keys(source.changes))
}

export function resolveIncomeSources(budget: MonthlyBudget, month: string): ResolvedIncomeSource[] {
  return budget.incomeSources.flatMap(source => {
    if (source.baseEffectiveFrom && month < source.baseEffectiveFrom) return []
    const changes = Object.keys(source.changes).filter(key => key <= month).sort()
    const amountPence = changes.length ? source.changes[changes.at(-1)!]! : source.baseAmountPence
    return [{ ...source, amountPence }]
  })
}

/**
 * Where a person's pay lands in a month: the landing account of their employment income with the largest amount that
 * month (ties: the first). Null when none is set, or the account no longer exists.
 */
export function payLandsIn(budget: Pick<MonthlyBudget, 'accounts' | 'incomeSources'>, personId: string, month: string): string | null {
  const salaries = resolveIncomeSources(budget as MonthlyBudget, month).filter(source => source.personId === personId && source.type === 'employment' && source.landsInAccountId && budget.accounts.some(account => account.id === source.landsInAccountId))
  const largest = salaries.reduce<typeof salaries[number] | undefined>((best, source) => !best || source.amountPence > best.amountPence ? source : best, undefined)
  return largest?.landsInAccountId ?? null
}

/** The months where the plan changes. */
export function budgetDateMarkers(budget: Pick<MonthlyBudget, 'items'>) { return itemDates(budget.items) }
export function incomeDateMarkers(budget: MonthlyBudget) {
  return [...new Set(budget.incomeSources.flatMap(source => [source.baseEffectiveFrom, ...Object.keys(source.changes)].filter((month): month is string => !!month)))].sort()
}

/**
 * A change to a month's items. What differs runs on from that month: a changed detail until that same detail of that item
 * next changes, an added item with no end, and a removed one gone for good.
 */
export function updateBudgetAtMonth(budget: MonthlyBudget, month: string, change: (items: BudgetItem[]) => BudgetItem[]): MonthlyBudget {
  const items = editMonth(budget.items, month, change)
  return items === budget.items ? budget : { ...budget, items }
}

/** Items changed or added from `fromMonth` through `throughMonth` only. After it, they're as they were. */
export function changeBudgetThrough(budget: MonthlyBudget, fromMonth: string, throughMonth: string, change: (items: BudgetItem[]) => BudgetItem[]): MonthlyBudget {
  const items = editRange(budget.items, fromMonth, throughMonth, change)
  return items === budget.items ? budget : { ...budget, items }
}

export function updateIncomeAtMonth(budget: MonthlyBudget, month: string, sourceId: string, amountPence: number): MonthlyBudget {
  let found = false
  const incomeSources = budget.incomeSources.map(source => {
    if (source.id !== sourceId) return source
    found = true
    return { ...source, changes: { ...source.changes, [month]: amountPence } }
  })
  return found ? { ...budget, incomeSources } : budget
}

/** A new recurring income source, starting at `month`. */
export function addIncomeSource(budget: MonthlyBudget, month: string, source: Pick<IncomeSource, 'personId' | 'name' | 'type' | 'baseAmountPence'> & Partial<Pick<IncomeSource, 'landsInAccountId'>>): MonthlyBudget {
  return { ...budget, incomeSources: [...budget.incomeSources, { id: crypto.randomUUID(), ...source, baseEffectiveFrom: month, changes: {} }] }
}

export function validMonthlyBudget(value: unknown): value is MonthlyBudget {
  return validBudget(value, (budget, validItem) => !('snapshots' in budget) && !('importedBaseline' in budget) && validDatedItems(budget.items, validItem))
}

/** A budget saved before version 4. */
export function validCopiedBudget(value: unknown): value is CopiedBudget {
  return validBudget(value, (budget, validItem) => {
    const { snapshots, importedBaseline } = budget as Partial<MonthlyCopies>
    const validItems = (items: unknown) => Array.isArray(items) && items.every(validItem) && new Set(items.map((item: BudgetItem) => item.id)).size === items.length
    if (!snapshots || typeof snapshots !== 'object' || Array.isArray(snapshots) || importedBaseline !== undefined && !validItems(importedBaseline)) return false
    return Object.entries(snapshots).every(([month, snapshot]) => /^\d{4}-(0[1-9]|1[0-2])$/.test(month) && !!snapshot && typeof snapshot === 'object' && validItems(snapshot.items) && (snapshot.imported === undefined || typeof snapshot.imported === 'boolean'))
  })
}

/** Everything in a budget, with `validPlan` for how its items are saved. */
function validBudget(value: unknown, validPlan: (budget: Record<string, unknown>, validItem: (item: unknown) => boolean) => boolean): boolean {
  if (!value || typeof value !== 'object') return false
  const b = value as MonthlyBudget
  const ids = (items: Array<{ id: string }>) => items.every(item => item && typeof item.id === 'string' && !!item.id) && new Set(items.map(item => item.id)).size === items.length
  const validMonth = (month: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(month)
  if (!Array.isArray(b.categories) || !ids(b.categories) || b.categories.some(category => typeof category.name !== 'string' || !category.name.trim()) || new Set(b.categories.map(category => category.name.trim().toLocaleLowerCase())).size !== b.categories.length) return false
  if (!Array.isArray(b.accounts) || !ids(b.accounts) || b.accounts.some(account => typeof account.name !== 'string' || !account.name.trim() || !Array.isArray(account.ownerPersonIds) || account.ownerPersonIds.some(id => typeof id !== 'string') || account.provider !== undefined && typeof account.provider !== 'string' || account.accountTypeId !== undefined && !isAccountTypeId(account.accountTypeId) || account.legacyOwner !== undefined && typeof account.legacyOwner !== 'string')) return false
  if (!Array.isArray(b.pots) || !ids(b.pots) || b.pots.some(pot => typeof pot.name !== 'string' || !pot.name.trim() || !b.accounts.some(account => account.id === pot.accountId) || pot.kind !== undefined && !['spending', 'savings', 'credit-card'].includes(pot.kind) || (pot.main !== undefined && pot.main !== true))) return false
  if (new Set(b.pots.filter(pot => pot.main).map(pot => pot.accountId)).size !== b.pots.filter(pot => pot.main).length) return false
  const categoryIds = new Set(b.categories.map(category => category.id))
  const validItem = (raw: unknown) => validBudgetItem(raw) && typeof raw.id === 'string' && !!raw.id && categoryIds.has(raw.categoryId) && validDestination(raw.destination, b)
  if (!validPlan(value as Record<string, unknown>, validItem)) return false
  if (!Array.isArray(b.incomePolicies) || b.incomePolicies.some(policy => !policy || typeof policy.personId !== 'string' || !validPolicyValue(policy.base) || !policy.changes || typeof policy.changes !== 'object' || Array.isArray(policy.changes) || Object.entries(policy.changes).some(([month, rule]) => !validMonth(month) || !validPolicyValue(rule)))) return false
  if (!Array.isArray(b.incomeSources) || !ids(b.incomeSources) || b.incomeSources.some(source => source.landsInAccountId !== undefined && typeof source.landsInAccountId !== 'string') || b.incomeSources.some(source => typeof source.personId !== 'string' || typeof source.name !== 'string' || !source.name.trim() || !['employment', 'additional'].includes(source.type) || !Number.isSafeInteger(source.baseAmountPence) || source.baseAmountPence < 0 || source.baseEffectiveFrom !== undefined && !validMonth(source.baseEffectiveFrom) || !source.changes || typeof source.changes !== 'object' || Array.isArray(source.changes) || Object.entries(source.changes).some(([month, amount]) => !validMonth(month) || !Number.isSafeInteger(amount) || amount < 0) || source.liveOnPence !== undefined && (!Number.isSafeInteger(source.liveOnPence) || source.liveOnPence < 0) || source.surplusDestination !== undefined && !validDestination(source.surplusDestination, b) || source.payday !== undefined && !(source.payday && typeof source.payday === 'object' && Number.isSafeInteger(source.payday.day) && source.payday.day >= 1 && source.payday.day <= 31 && ['previous', 'next'].includes(source.payday.ifNotWorkingDay)))) return false
  return true

  function validPolicyValue(value: unknown): value is IncomePolicyValue {
    if (!value || typeof value !== 'object') return false
    const policy = value as IncomePolicyValue
    return ['all-income', 'live-on'].includes(policy.mode) && Number.isSafeInteger(policy.liveOnPence) && policy.liveOnPence >= 0 && (policy.surplusDestination === undefined || validDestination(policy.surplusDestination, b))
  }
}

/** The pot that is this account's main balance, if one is flagged. */
export const mainPotOf = (budget: Pick<MonthlyBudget, 'pots'>, accountId: string): BudgetPot | undefined => budget.pots.find(pot => pot.main && pot.accountId === accountId)
/** Whether this pot is its account's main balance. */
export const isMainPot = (budget: Pick<MonthlyBudget, 'pots'>, potId: string): boolean => !!budget.pots.find(pot => pot.id === potId)?.main
/** A destination as the pot that holds it: an account with a main pot is that pot; anything else is itself. */
export const potFirst = (budget: Pick<MonthlyBudget, 'pots'>, destination: BudgetDestination): BudgetDestination => {
  const main = destination.kind === 'account' ? mainPotOf(budget, destination.accountId) : undefined
  return main ? { kind: 'pot', potId: main.id } : destination
}

export function validDestination(value: unknown, budget: Pick<MonthlyBudget, 'accounts' | 'pots'>): value is BudgetDestination {
  if (!value || typeof value !== 'object') return false
  const destination = value as BudgetDestination
  if (destination.kind === 'account') return typeof destination.accountId === 'string' && budget.accounts.some(account => account.id === destination.accountId)
  if (destination.kind === 'pot') return typeof destination.potId === 'string' && budget.pots.some(pot => pot.id === destination.potId)
  return false
}

export function resolveIncomePolicy(budget: MonthlyBudget, personId: string, month: string) {
  const policy = budget.incomePolicies.find(row => row.personId === personId)
  if (!policy) return { mode: 'all-income' as const, liveOnPence: 0, surplusDestination: undefined }
  const dates = Object.keys(policy.changes).filter(key => key <= month).sort()
  return dates.length ? policy.changes[dates.at(-1)!]! : policy.base
}
