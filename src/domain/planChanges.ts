import type { BudgetDocument } from './budgetDocument'
import { budgetTransfers } from './budgetTransfers'
import { resolveBudget, resolveIncomeSources, type BudgetItem } from './monthlyBudget'
import { sameDestination } from './cardTracker'

/**
 * What changed in a month's plan since the month before (audit 8, D6, F3): the source of Plan's "N changes since <Month>"
 * rows and Payday's In the plan. Both months come from `resolveBudget`, so a month with no snapshot of its own compares as
 * its source month. The monthly "Looks right" and its stored checks retired in sections PR 17 (C12).
 */

export type ItemChangeField = 'amount' | 'destination' | 'funding' | 'name'
export type PlanChange =
  | { kind: 'added'; item: BudgetItem }
  | { kind: 'removed'; item: BudgetItem }
  /** `replaced`: the month before's item was removed and this one added in its place (a new id), not edited. */
  | { kind: 'changed'; item: BudgetItem; before: BudgetItem; fields: ItemChangeField[]; replaced?: true }
export type IncomeChange = { sourceId: string; personId: string; name: string; beforePence: number; afterPence: number }

export type PlanChanges = {
  from: string
  to: string
  /** New, then changed, then gone; each in the plan's own order. Tidy-ups aren't here. */
  items: PlanChange[]
  /**
   * Tidy-ups: changes that leave every amount and who pays it the same (a pot move, a rename, or an item replaced by one
   * like it in the same account). They're listed apart and not counted as changes.
   */
  tidyUps: Array<Extract<PlanChange, { kind: 'changed' }>>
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

const sameName = (a: BudgetItem, b: BudgetItem) => a.name.trim().toLocaleLowerCase('en-GB') === b.name.trim().toLocaleLowerCase('en-GB')
const sameMoney = (a: BudgetItem, b: BudgetItem) => a.amountPence === b.amountPence && a.entryAmountPence === b.entryAmountPence && a.frequency === b.frequency && fundingKey(a) === fundingKey(b)

/**
 * `to`'s plan against `from`'s: items added, removed and changed, income that changed, and the balance before → after.
 * Items match by id; then a removed item and an added one with the same name, in the same pot or an account with the same
 * owners, are one item replaced (a new id), and only what differs counts. Changes that leave every amount and who pays
 * it the same are tidy-ups, listed apart: a pot move, a rename, or a removed and an added item in the same account with
 * the same amount and funding.
 */
export function planChanges(document: Pick<BudgetDocument, 'budget' | 'household'>, from: string, to: string): PlanChanges {
  const before = resolveBudget(document.budget, from).items, after = resolveBudget(document.budget, to).items
  const { accounts, pots } = document.budget
  const accountOf = (item: BudgetItem) => item.destination.kind === 'account' ? item.destination.accountId : pots.find(pot => pot.id === (item.destination as { potId: string }).potId)?.accountId
  const owners = (item: BudgetItem) => [...accounts.find(account => account.id === accountOf(item))?.ownerPersonIds ?? []].sort().join(',')
  let addedItems = after.filter(item => !before.some(old => old.id === item.id))
  let removedItems = before.filter(item => !after.some(row => row.id === item.id))
  const replaced: Array<{ before: BudgetItem; item: BudgetItem }> = []
  const pair = (match: (old: BudgetItem, item: BudgetItem) => boolean) => {
    for (const item of [...addedItems]) {
      const old = removedItems.find(row => match(row, item))
      if (!old) continue
      replaced.push({ before: old, item })
      addedItems = addedItems.filter(row => row !== item)
      removedItems = removedItems.filter(row => row !== old)
    }
  }
  // The same item added again: same name, and the same pot or an account with the same owners.
  pair((old, item) => sameName(old, item) && (sameDestination(old.destination, item.destination) || !!owners(old) && owners(old) === owners(item)))
  // Then one renamed and moved: the same account, amount and funding.
  pair((old, item) => !!accountOf(old) && accountOf(old) === accountOf(item) && sameMoney(old, item))
  const added: PlanChange[] = addedItems.map(item => ({ kind: 'added', item }))
  const removed: PlanChange[] = removedItems.map(item => ({ kind: 'removed', item }))
  const changedAll: Array<Extract<PlanChange, { kind: 'changed' }>> = after.flatMap(item => {
    const swap = replaced.find(row => row.item === item)
    const old = swap?.before ?? before.find(row => row.id === item.id)
    const fields = old ? [...itemChanges(old, item), ...!sameName(old, item) ? ['name' as const] : []] : []
    return old && fields.length ? [{ kind: 'changed' as const, item, before: old, fields, ...swap ? { replaced: true as const } : {} }] : []
  })
  const isTidy = (change: { fields: ItemChangeField[] }) => !change.fields.includes('amount') && !change.fields.includes('funding')
  const changed = changedAll.filter(change => !isTidy(change)), tidyUps = changedAll.filter(isTidy)
  const incomeBefore = resolveIncomeSources(document.budget, from), incomeAfter = resolveIncomeSources(document.budget, to)
  const adults = new Set(document.household.adults.map(person => person.id))
  const income = [...new Set([...incomeBefore, ...incomeAfter].map(source => source.id))].flatMap(id => {
    const old = incomeBefore.find(row => row.id === id), now = incomeAfter.find(row => row.id === id)
    const source = (now ?? old)!
    const beforePence = old?.amountPence ?? 0, afterPence = now?.amountPence ?? 0
    return beforePence !== afterPence && adults.has(source.personId) ? [{ sourceId: id, personId: source.personId, name: source.name, beforePence, afterPence }] : []
  })
  const was = balanceOf(document, from, before), is = balanceOf(document, to, after)
  return { from, to, items: [...added, ...changed, ...removed], tidyUps, income, balance: { beforePence: was.balancePence, afterPence: is.balancePence }, plannedPence: is.plannedPence, availablePence: is.availablePence }
}
