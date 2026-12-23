import type { BudgetDocument } from '../domain/budgetDocument'
import { destinationKey } from '../domain/cardTracker'
import { amexPotIds, sortable } from '../domain/cardSorting'
import { onlyExtraPots } from '../domain/liveOn'
import { potFirst, type BudgetDestination } from '../domain/monthlyBudget'
import { destinationNames } from '../domain/accountNames'
import { accountOwnerGroups, shortAccountLabels } from './budgetLabels'

type Labelled = Pick<BudgetDocument, 'budget' | 'household'>

/** Cardholder ending labels share one form in Settings; callers choose how to join multiple holders. */
export function cardholderLabels(cardholders: readonly { personId: string; suffix: string }[], adults: readonly { id: string; name: string }[], joiner: string) {
  return cardholders.map(row => `${adults.find(person => person.id === row.personId)?.name ?? 'Someone'} ··${row.suffix}`).join(joiner)
}

/** A pot or account in a sentence: "Holidays", "Monzo Joint Savings". */
export function shortName(document: Labelled, destination: BudgetDestination) {
  return destination.kind === 'pot' ? document.budget.pots.find(pot => pot.id === destination.potId)?.name ?? 'the pot'
    : shortAccountLabels(document.budget.accounts, document.household.adults).get(destination.accountId) ?? 'the account'
}

/** One name for a pot or account, as Plan and Transfers show it: "Bills · Monzo Joint", or "Monzo Joint" for the account itself. */
export function destinationNamer(document: Labelled) {
  return destinationNames(document.budget, document.household.adults)
}

/** What someone calls the bank an account is at. */
export const bankOf = (document: Pick<BudgetDocument, 'budget'>, accountId: string) => document.budget.accounts.find(account => account.id === accountId)?.provider?.trim() || 'the bank'

export type DestinationOption = { value: string; label: string; destination: BudgetDestination }
export type DestinationGroup = { key: string; label: string; options: DestinationOption[] }

/** Every pot and account, grouped by owner like Plan (Joint, then each adult): each account, then its pots A–Z. */
export function destinationGroups(document: Labelled): DestinationGroup[] {
  const name = destinationNamer(document)
  return accountOwnerGroups(document.budget.accounts, document.household.adults).map(group => ({
    key: group.key,
    label: group.label,
    options: group.accounts.flatMap(account => {
      const destinations: BudgetDestination[] = [{ kind: 'account', accountId: account.id },
        ...document.budget.pots.filter(pot => pot.accountId === account.id).sort((a, b) => a.name.localeCompare(b.name, 'en-GB')).map(pot => ({ kind: 'pot' as const, potId: pot.id }))]
      return destinations.map(destination => ({ value: destinationKey(destination), label: name(destination), destination }))
    }),
  }))
}

/** The destinations a transaction can be sorted to: every pot and account but the Amex pot, pots only pay above a set amount uses (and an account whose main balance is a pot). */
export function sortDestinationGroups(document: Labelled & Pick<BudgetDocument, 'card'>): DestinationGroup[] {
  const amex = new Set([...amexPotIds(document), ...onlyExtraPots(document)])
  return destinationGroups(document).map(group => ({ ...group, options: group.options.filter(option => sortable(option.destination, amex) && potFirst(document.budget, option.destination) === option.destination) })).filter(group => group.options.length)
}

/** Where a pot's usual cover can be: wherever a transaction can be sorted to, but the pot itself. */
export function usualCoverOptions(document: Labelled & Pick<BudgetDocument, 'card'>, potId: string): DestinationGroup[] {
  return sortDestinationGroups(document).map(group => ({ ...group, options: group.options.filter(({ destination }) => destination.kind !== 'pot' || destination.potId !== potId) })).filter(group => group.options.length)
}

const ordinals = ['th', 'st', 'nd', 'rd']
/** 1st, 2nd, 3rd, 4th … 21st, 24th. */
export function ordinal(day: number): string {
  const mod100 = day % 100
  return `${day}${mod100 >= 11 && mod100 <= 13 ? 'th' : ordinals[day % 10] ?? 'th'}`
}

export { dayDate, shortDate } from '../formatting/date'
