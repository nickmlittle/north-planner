/** A synthetic household budget and a way to make a draft of it. */
import { savedMixedTransferDocument } from '../App.testkit'
import type { BudgetDocument } from '../domain/budgetDocument'

export const startingBudget = savedMixedTransferDocument
export function changed(change: (document: BudgetDocument) => void): BudgetDocument {
  const document = startingBudget()
  change(document)
  return document
}
