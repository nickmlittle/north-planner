import type { BudgetDocument } from './budgetDocument'
import { budgetTransfers } from './budgetTransfers'
import { payDateOverride } from './payConfirmation'
import { moneyArrives } from './workingDays'
import { resolveBudget } from './monthlyBudget'
import { orderTransferAccounts, paydayPlans } from './personTransfers'
import { buildTransferInstructions, type TransferInstructions } from './transferInstructions'

/** A month's payday plans: the same steps as Payday, from the month's items and transfers. */
export function monthPaydayPlans(document: Pick<BudgetDocument, 'budget' | 'household' | 'ticks'>, month: string) {
  const ids = document.household.adults.map(person => person.id)
  const items = resolveBudget(document.budget, month).items
  const transfers = budgetTransfers(document.budget, ids, month, items)
  let instructions: TransferInstructions | undefined
  try { instructions = buildTransferInstructions(document as BudgetDocument, month) } catch { /* No steps when they can't be worked out. */ }
  const plans = paydayPlans(document, month, orderTransferAccounts(transfers.accounts, instructions, document.budget.accounts, ids, new Map()), instructions)
  return { items, transfers, plans }
}

/** When a month's money arrives: each employment source's payday, in the month before. */
export function moneyArrivesDates(document: Pick<BudgetDocument, 'budget' | 'household' | 'payDates'>, month: string): string[] {
  const adults = new Set(document.household.adults.map(person => person.id))
  const dates = document.budget.incomeSources.filter(source => source.type === 'employment' && source.payday && adults.has(source.personId)).map(source => payDateOverride(document, month, source.personId) ?? moneyArrives(month, source.payday!))
  return [...new Set(dates)].sort()
}

/** Home asks for a bring-in once the last one is this many days old. */
export const BRING_IN_AFTER_DAYS = 3

/** What a person's pay for `month` is planned at: their pay available to plan, from the same figures as Payday. */
export function plannedPay(document: Pick<BudgetDocument, 'budget' | 'household'>, month: string, personId: string): number {
  const ids = document.household.adults.map(person => person.id)
  return budgetTransfers(document.budget, ids, month, resolveBudget(document.budget, month).items).people.find(row => row.personId === personId)?.availablePence ?? 0
}
