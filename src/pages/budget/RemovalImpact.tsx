import { ImpactPreview } from '../../components/ImpactPreview'
import type { BudgetDocument } from '../../domain/budgetDocument'
import { budgetImpact } from '../../domain/budgetImpact'
import type { BudgetItem } from '../../domain/monthlyBudget'
import { formatMonth } from '../../formatting/month'
import { removalNote } from '../../formatting/removalNote'

/** What removing an item does, for either place that asks first. */
export function RemovalImpact({ document, next, month, item }: { document: BudgetDocument; next: BudgetDocument; month: string; item: BudgetItem }) {
  const note = removalNote(document.budget, item, month)
  return <>
    <ImpactPreview scopeText={`From ${formatMonth(month)}`} result={budgetImpact(document, next, month, [])} document={next}/>
    {note && <p>{note}</p>}
  </>
}
