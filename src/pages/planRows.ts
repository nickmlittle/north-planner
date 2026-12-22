import type { BudgetDocument } from '../domain/budgetDocument'
import type { BudgetItem } from '../domain/monthlyBudget'
import type { PlanChanges } from '../domain/planChanges'
import { accountTypeLabel } from '../domain/accountTypes'
import type { PlanDestination } from '../state/navigation'
import { destinationLabel } from './budgetLabels'

export type PlanGroup = { name: string; key: string; items: BudgetItem[] }
/** How the Plan bands its items: by what they are for, or by where the money goes. */
export type PlanGrouping = 'category' | 'destination'
/** `owner` is set only by Show someone's items. */
export type PlanFilterValues = { query: string; owner: string }

/** An owner as whose accounts it means: "Immy’s accounts", "Joint accounts", "Accounts needing an owner". */
export const ownerAccountsLabel = (owner: string) => owner === 'Joint' ? 'Joint accounts' : owner === 'Needs owner' ? 'Accounts needing an owner' : `${owner}’s accounts`

/** Everything the Plan says about an item besides its name and amount. `accountLabels` are the short names from shortAccountLabels. */
export function planItemLabels(document: BudgetDocument, accountLabels: ReadonlyMap<string, string>) {
  const { accounts, pots, categories } = document.budget
  const adults = document.household.adults
  const potNamed = (potId: string) => pots.find(pot => pot.id === potId)?.name
  const accountFor = (item: BudgetItem) => {
    const destination = item.destination
    if (destination.kind === 'account') return accounts.find(account => account.id === destination.accountId)
    return accounts.find(account => account.id === pots.find(pot => pot.id === destination.potId)?.accountId)
  }
  const ownerGroup = (item: BudgetItem) => {
    const account = accountFor(item)
    if (!account || !account.ownerPersonIds.length) return 'Needs owner'
    if (account.ownerPersonIds.length > 1) return 'Joint'
    return adults.find(person => person.id === account.ownerPersonIds[0])?.name ?? 'Needs owner'
  }
  const categoryName = (item: BudgetItem) => categories.find(category => category.id === item.categoryId)?.name
  return {
    accountFor,
    ownerGroup,
    potName: potNamed,
    categoryName,
    /** The account's short name, "Monzo Joint", for a pot's item too. */
    accountLabel(item: BudgetItem) {
      const account = accountFor(item)
      return (account && accountLabels.get(account.id)) ?? 'Account'
    },
    /** "Bills · Monzo Joint", the same on every screen. */
    destinationLabel(item: BudgetItem) {
      const account = accountFor(item), destination = item.destination
      return destinationLabel((account && accountLabels.get(account.id)) ?? 'Account', destination.kind === 'pot' ? potNamed(destination.potId) ?? 'Pot' : undefined)
    },
    /** Where on Transfers the item's money goes: the account, and the pot's place in the budget (-1 for direct to the account). */
    destinationPlace(item: BudgetItem) {
      const destination = item.destination
      return { accountId: accountFor(item)?.id, potIndex: destination.kind === 'pot' ? pots.findIndex(pot => pot.id === destination.potId) : -1 }
    },
    fundingLabel(item: BudgetItem) {
      if (item.funding === 'fixed') return 'Fixed amounts'
      if (item.funding === 'proportional') return 'Income ratio'
      if (item.funding === 'equal') return 'Equal split'
      if (item.funding === 'single') return `One person · ${adults.find(person => person.id === item.singleFunderId)?.name ?? 'Person'}`
      return 'Custom split'
    },
    /** Search covers the item, its category, account (name, bank, type), pot and owner. */
    matchesSearch(item: BudgetItem, query: string) {
      const needle = query.trim().toLocaleLowerCase()
      if (!needle) return true
      const account = accountFor(item), destination = item.destination
      const pot = destination.kind === 'pot' ? potNamed(destination.potId) ?? '' : ''
      return [item.name, categoryName(item) ?? '', account?.name, account?.provider, accountTypeLabel(account?.accountTypeId), pot, ownerGroup(item)].some(value => value?.toLocaleLowerCase().includes(needle))
    },
  }
}
export type PlanItemLabels = ReturnType<typeof planItemLabels>

/** Whether an item goes to the destination Transfers sent us to: a pot, an account's direct items, or anything in the account. */
export function matchesPlanDestination(item: BudgetItem, destination: PlanDestination | null | undefined, labels: PlanItemLabels) {
  if (!destination) return true
  if (destination.kind === 'pot') return item.destination.kind === 'pot' && item.destination.potId === destination.id
  if (destination.kind === 'direct') return item.destination.kind === 'account' && item.destination.accountId === destination.id
  return labels.accountFor(item)?.id === destination.id
}

/** "Bills · Monzo Joint", "Direct to account · Monzo Joint", or a note that it has gone. */
export function planDestinationLabel(document: BudgetDocument, destination: PlanDestination | null | undefined, accountLabels: ReadonlyMap<string, string>) {
  if (!destination) return ''
  const gone = 'Destination no longer available'
  if (destination.kind === 'pot') {
    const pot = document.budget.pots.find(row => row.id === destination.id)
    const account = pot && accountLabels.get(pot.accountId)
    return pot && account ? destinationLabel(account, pot.name) : gone
  }
  const account = accountLabels.get(destination.id)
  if (!account) return gone
  return destination.kind === 'direct' ? `Direct to account · ${account}` : account
}

/** The group an item sits in on the Plan: its category, or the pot or account its money goes to. Items whose category has gone share one "Uncategorised" group. */
export function planGroupKey(item: BudgetItem, grouping: PlanGrouping, labels: PlanItemLabels) {
  if (grouping === 'destination') return item.destination.kind === 'pot' ? `destination:pot:${item.destination.potId}` : `destination:account:${item.destination.accountId}`
  return `category:${labels.categoryName(item) === undefined ? '' : item.categoryId}`
}

/**
 * The Plan's rows. A search is one list with no groups. Categories keep first-appearance order. Destinations follow Transfers' `accountOrder`:
 * each account's own items, then its pots in the budget's order.
 */
export function groupPlanItems(items: BudgetItem[], filters: PlanFilterValues, labels: PlanItemLabels, grouping: PlanGrouping = 'category', accountOrder: readonly string[] = []): { groups: PlanGroup[]; matching: BudgetItem[] } {
  const matching = items.filter(item => labels.matchesSearch(item, filters.query) && (filters.owner === 'All' || labels.ownerGroup(item) === filters.owner))
  const needle = filters.query.trim().toLocaleLowerCase()
  if (needle && matching.length) {
    // One list: names first, since Return changes the first.
    const named = (item: BudgetItem) => item.name.toLocaleLowerCase().includes(needle)
    const found = [...matching.filter(named), ...matching.filter(item => !named(item))]
    return { groups: [{ key: 'found', name: 'Found', items: found }], matching: found }
  }
  const groups = new Map<string, PlanGroup>()
  for (const item of matching) {
    const key = planGroupKey(item, grouping, labels)
    const group = groups.get(key) ?? { name: grouping === 'destination' ? labels.destinationLabel(item) : labels.categoryName(item) ?? 'Uncategorised', key, items: [] }
    group.items.push(item)
    groups.set(key, group)
  }
  if (grouping === 'category') return { groups: [...groups.values()], matching }
  const place = (group: PlanGroup) => { const { accountId, potIndex } = labels.destinationPlace(group.items[0]!), index = accountId ? accountOrder.indexOf(accountId) : -1; return { account: index < 0 ? accountOrder.length : index, potIndex } }
  return { groups: [...groups.values()].sort((a, b) => { const x = place(a), y = place(b); return x.account - y.account || x.potIndex - y.potIndex }), matching }
}

/** One change: the name, old → new ("new" or "gone" when there's no amount), and the difference right-aligned. */
export type ChangeRow = { key: string; name: string; from?: number; to?: number }

/** The plan's changes since the month before as rows: items, then income ("Ben’s Salary"). */
export function planChangeRows(changes: Pick<PlanChanges, 'items' | 'income'>, name: (personId: string) => string): ChangeRow[] {
  return [
    ...changes.items.map(change => ({ key: `${change.kind}:${change.item.id}`, name: change.item.name,
      from: change.kind === 'added' ? undefined : (change.kind === 'changed' ? change.before : change.item).amountPence,
      to: change.kind === 'removed' ? undefined : change.item.amountPence })),
    ...changes.income.map(row => ({ key: `income:${row.sourceId}`, name: `${name(row.personId)}’s ${row.name}`, from: row.beforePence, to: row.afterPence })),
  ]
}
