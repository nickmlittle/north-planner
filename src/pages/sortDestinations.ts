import type { BudgetDocument } from '../domain/budgetDocument'
import { destinationNames } from '../domain/accountNames'
import { amexPotIds, sortable } from '../domain/cardSorting'
import { cardTracker, destinationKey, type CardTransaction } from '../domain/cardTracker'
import type { BudgetDestination } from '../domain/monthlyBudget'
import { accountOwner } from '../domain/sortPreview'

/**
 * The pot or account a merchant went to last time, when it went to one that's still there: the suggestion a row to sort
 * offers in one tap. Without one the row waits for a choice.
 */
export function lastTimeSuggestion(document: Pick<BudgetDocument, 'budget' | 'card'>, row: CardTransaction): BudgetDestination | undefined {
  const previous = cardTracker(document).transactions.filter(other => other.id !== row.id && other.merchant === row.merchant && other.sort?.lines.length === 1)
    .sort((a, b) => b.date.localeCompare(a.date))[0]
  const destination = previous?.sort?.lines[0]?.destination
  if (!destination || !sortable(destination, amexPotIds(document))) return undefined
  const exists = destination.kind === 'pot' ? document.budget.pots.some(pot => pot.id === destination.potId) : document.budget.accounts.some(account => account.id === destination.accountId)
  return exists ? destination : undefined
}

export type SortOption = { value: string; label: string; destination: BudgetDestination }

/**
 * What Sort calls each pot and account. A pot is its own name; its owner follows only when another pot a row can go in
 * shares it ("Treats · Yours", "Treats · Joint"), and its account when one owner has both. An account says it's one. `person` is this device's, so
 * their own read "Yours".
 */
export function sortNames(document: Pick<BudgetDocument, 'budget' | 'household' | 'card'>, person: string) {
  const { accounts, pots } = document.budget
  const adults = document.household.adults
  const amex = amexPotIds(document)
  const full = destinationNames(document.budget, adults)
  const key = (text: string) => text.trim().toLocaleLowerCase('en-GB')
  const choices = pots.filter(pot => !amex.has(pot.id)).map(pot => ({ id: pot.id, key: key(pot.name), owner: accountOwner(document, pot.accountId) }))
  const ownerLabel = (owner: string) => owner === 'joint' ? 'Joint' : owner === 'needs-owner' ? 'Needs owner' : owner === person ? 'Yours' : `${adults.find(adult => adult.id === owner)?.name ?? 'Someone'}’s`
  const named = (destination: BudgetDestination, grouped: boolean) => {
    if (destination.kind === 'account') { const label = full(destination); return /\baccount$/i.test(label) ? label : `${label} account` }
    const pot = pots.find(row => row.id === destination.potId)
    if (!pot) return 'Pot'
    const owner = accountOwner(document, pot.accountId)
    const same = choices.filter(row => row.id !== pot.id && row.key === key(pot.name))
    if (same.some(row => row.owner === owner)) return full(destination)
    return same.length && !grouped ? `${pot.name} · ${ownerLabel(owner)}` : pot.name
  }
  const option = (destination: BudgetDestination, grouped: boolean): SortOption => ({ value: destinationKey(destination), label: named(destination, grouped), destination })
  // Joint, then this person's, then each other adult's: pots by name, then the accounts themselves.
  const owners = ['joint', ...[...adults].sort((a, b) => Number(b.id === person) - Number(a.id === person)).map(adult => adult.id), 'needs-owner']
  const groups = owners.map(owner => ({
    owner, label: ownerLabel(owner),
    options: [
      ...pots.filter(pot => !amex.has(pot.id) && accountOwner(document, pot.accountId) === owner).sort((a, b) => a.name.localeCompare(b.name, 'en-GB')).map(pot => option({ kind: 'pot', potId: pot.id }, true)),
      ...accounts.filter(account => accountOwner(document, account.id) === owner).map(account => option({ kind: 'account', accountId: account.id }, true)),
    ],
  })).filter(group => group.options.length)
  return { name: (destination: BudgetDestination) => named(destination, false), option: (destination: BudgetDestination) => option(destination, false), ownerLabel, groups }
}

export type SortNames = ReturnType<typeof sortNames>
