import type { BudgetDocument } from '../domain/budgetDocument'
import { bufferSource, destinationKey, sameDestination, type CardAccount } from '../domain/cardTracker'
import { amexPotIds, sortable } from '../domain/cardSorting'
import type { BudgetDestination } from '../domain/monthlyBudget'
import { accountOwnerGroups, destinationLabel, shortAccountLabels } from './budgetLabels'

type Labelled = Pick<BudgetDocument, 'budget' | 'household'>

/** Cardholder ending labels share one form across Settings boards; callers choose how to join multiple holders. */
export function cardholderLabels(cardholders: readonly { personId: string; suffix: string }[], adults: readonly { id: string; name: string }[], joiner: string) {
  return cardholders.map(row => `${adults.find(person => person.id === row.personId)?.name ?? 'Someone'} ··${row.suffix}`).join(joiner)
}

/** A pot or account in a sentence: "Holidays", "Monzo Joint Savings". */
export function shortName(document: Labelled, destination: BudgetDestination) {
  return destination.kind === 'pot' ? document.budget.pots.find(pot => pot.id === destination.potId)?.name ?? 'the pot'
    : shortAccountLabels(document.budget.accounts, document.household.adults).get(destination.accountId) ?? 'the account'
}

/** Where the waiting was covered from (W11): "the buffer" for the card's buffer, else the pot or account's name. */
export function frontSourceName(document: Labelled, card: Pick<CardAccount, 'bufferDestination' | 'payFromAccountId' | 'setAside'>, source: BudgetDestination) {
  return sameDestination(source, bufferSource(card)) ? 'the buffer' : shortName(document, source)
}

/** One name for a pot or account, as Plan and Transfers show it: "Bills · Monzo Joint", or "Monzo Joint" for the account itself. */
export function destinationNamer(document: Labelled) {
  const accounts = shortAccountLabels(document.budget.accounts, document.household.adults)
  const account = (accountId: string) => accounts.get(accountId) ?? 'Account'
  return (destination: BudgetDestination) => {
    if (destination.kind === 'account') return account(destination.accountId)
    const pot = document.budget.pots.find(row => row.id === destination.potId)
    return pot ? destinationLabel(account(pot.accountId), pot.name) : 'Pot'
  }
}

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

/** The destinations a transaction can be sorted to: every pot and account but the Amex pot (sections plan §2.7, rule 1). */
export function sortDestinationGroups(document: Labelled & Pick<BudgetDocument, 'card'>): DestinationGroup[] {
  const amex = amexPotIds(document)
  return destinationGroups(document).map(group => ({ ...group, options: group.options.filter(option => sortable(option.destination, amex)) })).filter(group => group.options.length)
}

const ordinals = ['th', 'st', 'nd', 'rd']
/** 1st, 2nd, 3rd, 4th … 21st, 24th. */
export function ordinal(day: number): string {
  const mod100 = day % 100
  return `${day}${mod100 >= 11 && mod100 <= 13 ? 'th' : ordinals[day % 10] ?? 'th'}`
}

export { dayDate, shortDate } from '../formatting/date'
