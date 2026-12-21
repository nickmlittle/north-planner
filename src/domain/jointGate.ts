import type { BudgetDocument } from './budgetDocument'
import { monthPaydayPlans } from './monthStages'
import { arrivalDate, payState, type PayState } from './payConfirmation'
import { paydayMonths } from './sectionsModel'
import { paydaySteps } from './transferTicks'

/** `<month>:<person>` keys whose open steps are behind us. */
const behindUs = (document: BudgetDocument, today: string) => new Set(paydayMonths(document, today).older.map(row => `${row.month}:${row.person}`))

/**
 * Whose pay a month's joint pot moves depend on, and where each stands. Only people who can be asked hold them up:
 * a pay date to confirm, and steps of their own that aren't behind us.
 */
export function payerStates(document: BudgetDocument, month: string, today: string, behind: ReadonlySet<string> = behindUs(document, today)): Map<string, PayState> {
  const { plans } = monthPaydayPlans(document, month)
  const steps = paydaySteps(plans)
  return new Map(plans.people
    .filter(plan => arrivalDate(document, month, plan.personId) && steps.some(step => step.personId === plan.personId) && !behind.has(`${month}:${plan.personId}`))
    .map(plan => [plan.personId, payState(document, month, plan.personId, today)]))
}

/** The adults the joint pot moves still wait on: those yet to confirm their pay. */
export const jointWaitingOn = (document: BudgetDocument, month: string, today: string, behind?: ReadonlySet<string>): string[] =>
  [...payerStates(document, month, today, behind)].filter(([, state]) => state !== 'confirmed').map(([personId]) => personId)
