import type { BudgetDocument } from './budgetDocument'
import { monthPaydayPlans } from './monthStages'
import { arrivalDate, payState, type PayState } from './payConfirmation'
import { paydayBehind, type OlderUnticked } from './sectionsModel'
import { paydaySteps } from './transferTicks'
import { list } from '../formatting/list'

/** `<month>:<person>` (or `:household`) keys, for parts of a month that are behind us. */
export const behindKeys = (parts: readonly OlderUnticked[]) => new Set(parts.map(row => `${row.month}:${row.person}`))
const behindUs = (document: BudgetDocument, month: string, today: string) => behindKeys(paydayBehind(document, today).of(month))

/**
 * Whose pay a month's joint pot moves depend on, and where each stands. Only people who can be asked hold them up:
 * a pay date to confirm, and steps of their own that aren't behind us.
 */
export function payerStates(document: BudgetDocument, month: string, today: string, behind: ReadonlySet<string> = behindUs(document, month, today)): Map<string, PayState> {
  const { plans } = monthPaydayPlans(document, month)
  const steps = paydaySteps(plans)
  return new Map(plans.people
    .filter(plan => arrivalDate(document, month, plan.personId) && steps.some(step => step.personId === plan.personId) && !behind.has(`${month}:${plan.personId}`))
    .map(plan => [plan.personId, payState(document, month, plan.personId, today)]))
}

/** The adults the joint pot moves still wait on: those yet to confirm their pay. */
export const jointWaitingOn = (document: BudgetDocument, month: string, today: string, behind?: ReadonlySet<string>): string[] =>
  [...payerStates(document, month, today, behind)].filter(([, state]) => state !== 'confirmed').map(([personId]) => personId)

/** Whose pay that is, in words: "Ben’s pay", and "your and Ben’s pay" for whoever is reading, when it's one of them. */
export const whosePay = (document: Pick<BudgetDocument, 'household'>, waitingOn: readonly string[], reader?: string): string =>
  `${list(waitingOn.map(id => id === reader ? 'your' : `${document.household.adults.find(adult => adult.id === id)?.name ?? 'someone'}’s`))} pay`
