import type { BudgetAccount, BudgetDestination, MonthlyBudget } from './monthlyBudget'
import { accountTypeLabel, accountTypes } from './accountTypes'

type Adult = { id: string; name: string }

/** Who an account is for: "Joint", the owner's name, or "Needs owner". */
export function accountOwnerLabel(account: BudgetAccount, adults: Adult[]): string {
  if (!account.ownerPersonIds.length) return 'Needs owner'
  if (account.ownerPersonIds.length > 1) return 'Joint'
  return adults.find(person => person.id === account.ownerPersonIds[0])?.name ?? 'Needs owner'
}

/** True when the stored name is the user's own (not just the account type the form filled in). */
function hasNickname(account: BudgetAccount): boolean {
  const name = account.name.trim().toLocaleLowerCase()
  return !!name && !accountTypes.some(type => type.label.toLocaleLowerCase() === name)
}

/** The account's type label; migrated accounts may only have it as their stored name. */
const typeOf = (account: BudgetAccount) => accountTypeLabel(account.accountTypeId) || (hasNickname(account) ? '' : account.name.trim())

/**
 * The one short name for an account wherever a chosen destination is shown (Plan, editor, Transfers):
 * the nickname, else "Monzo Joint" / "Starling Ada". Without a bank it's "Joint · Current account";
 * without an owner, "Monzo · Needs owner". Clashes add a short type ("Monzo Joint Savings", a lone current
 * account keeps the plain name), then "(Account N)".
 */
export function shortAccountLabels(accounts: BudgetAccount[], adults: Adult[]): Map<string, string> {
  const base = accounts.map(account => {
    if (hasNickname(account)) return account.name.trim()
    const owner = accountOwnerLabel(account, adults), provider = account.provider?.trim()
    if (!provider) return `${owner} · ${typeOf(account) || 'Account'}`
    return owner === 'Needs owner' ? `${provider} · ${owner}` : `${provider} ${owner}`
  })
  const counts = (labels: string[]) => labels.reduce((map, label) => map.set(label, (map.get(label) ?? 0) + 1), new Map<string, number>())
  // In a clash, a lone current account keeps the plain name ("Monzo Joint"); the others add a short type ("Monzo Joint Savings").
  const isCurrent = (account: BudgetAccount) => typeOf(account).toLocaleLowerCase() === 'current account'
  const qualified = accounts.map((account, index) => {
    const label = base[index]!, type = typeOf(account)
    const clash = accounts.filter((_, other) => base[other] === label)
    if (clash.length < 2 || !type || label.includes(type) || clash.every(other => typeOf(other) === type)) return label
    if (isCurrent(account) && clash.filter(isCurrent).length === 1) return label
    const shortType = type.replace(/ account$/i, '')
    return label.includes(' · ') ? `${label} · ${shortType}` : `${label} ${shortType}`
  })
  const qualifiedCounts = counts(qualified)
  const seen = new Map<string, number>()
  return new Map(accounts.map((account, index) => {
    const label = qualified[index]!
    const number = (seen.get(label) ?? 0) + 1
    seen.set(label, number)
    return [account.id, qualifiedCounts.get(label)! > 1 ? `${label} (Account ${number})` : label]
  }))
}

/** One name for a pot or account: "Bills · Monzo Joint", or "Monzo Joint" for the account itself. */
export function destinationNames(budget: Pick<MonthlyBudget, 'accounts' | 'pots'>, adults: Adult[]) {
  const accounts = shortAccountLabels(budget.accounts, adults)
  const account = (accountId: string) => accounts.get(accountId) ?? 'Account'
  return (destination: BudgetDestination) => {
    if (destination.kind === 'account') return account(destination.accountId)
    const pot = budget.pots.find(row => row.id === destination.potId)
    return pot ? `${pot.name} · ${account(pot.accountId)}` : 'Pot'
  }
}

/** The same in a sentence: a pot by its own name, unless another pot shares it. */
export function shortDestinationNames(budget: Pick<MonthlyBudget, 'accounts' | 'pots'>, adults: Adult[]) {
  const full = destinationNames(budget, adults)
  return (destination: BudgetDestination) => {
    const pot = destination.kind === 'pot' ? budget.pots.find(row => row.id === destination.potId) : undefined
    return pot && budget.pots.filter(row => row.name === pot.name).length === 1 ? pot.name : full(destination)
  }
}
