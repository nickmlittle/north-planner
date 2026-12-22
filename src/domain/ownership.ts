import type { BudgetDocument } from './budgetDocument'
import { loopCard } from './cardLoop'
import { cardTracker } from './cardTracker'
import type { HouseholdTask } from './householdState'
import { resolveBudget, type BudgetDestination } from './monthlyBudget'

/** Whose something is: `'household'`, or a person's id. */
export type Side = string

type Owned = Pick<BudgetDocument, 'budget' | 'household'>

/** An account with one adult as owner is theirs. Two owners, or none, is the household's. */
export function accountSide(document: Owned, accountId: string | undefined): Side {
  const owners = document.budget.accounts.find(account => account.id === accountId)?.ownerPersonIds ?? []
  const [owner] = owners
  return owners.length === 1 && document.household.adults.some(adult => adult.id === owner) ? owner! : 'household'
}

/** A pot follows its account. */
export const potSide = (document: Owned, potId: string): Side =>
  accountSide(document, document.budget.pots.find(pot => pot.id === potId)?.accountId)

export const destinationSide = (document: Owned, destination: BudgetDestination): Side =>
  destination.kind === 'pot' ? potSide(document, destination.potId) : accountSide(document, destination.accountId)

/**
 * Whose a task is, as `person` sees it (`'both'` on a shared device). Card tasks follow the account that pays the
 * card, a renewal or a price going up the account its item is paid from, and a task asked of you by name is yours. Anything else,
 * the other person's included, is the household's.
 */
export function taskSide(document: BudgetDocument, task: HouseholdTask, person: string): Side {
  const side = ownerSide(document, task)
  return person === 'both' || side === person ? side : 'household'
}

function ownerSide(document: BudgetDocument, task: HouseholdTask): Side {
  if (task.owner.kind === 'person') return task.owner.personId
  if (['card-loop', 'upload', 'refunds', 'pay-bill', 'amex-gap'].includes(task.kind)) {
    return accountSide(document, loopCard(cardTracker(document))?.payFromAccountId)
  }
  const { target } = task
  if (target.view !== 'renewal' && target.view !== 'price-rise') return 'household'
  const { itemId } = target
  const destination = resolveBudget(document.budget, target.view === 'renewal' ? target.date.slice(0, 7) : target.rise).items.find(item => item.id === itemId)?.destination
  return destination ? destinationSide(document, destination) : 'household'
}
