import type { BudgetDocument } from '../../domain/budgetDocument'
import { budgetDateMarkers, incomeDateMarkers } from '../../domain/monthlyBudget'
import { PageHeader } from '../../components/ui/PageHeader'
import { MonthControl } from '../MonthControl'
import { formatMonth } from '../../formatting/month'

type Props = { document: BudgetDocument; month: string; onMonthChange: (month: string) => void; carriedOverNote: string | null; revertLabel?: string; onRevert: () => void; onAddItem?: () => void }

/**
 * Plan's shared page header: title, month control, then page actions.
 */
export function BudgetPageHeader({ document, month, onMonthChange, carriedOverNote, revertLabel, onRevert, onAddItem }: Props) {
 const monthControl=<MonthControl month={month} onChange={onMonthChange} budgetMarkers={budgetDateMarkers(document.budget)} incomeMarkers={incomeDateMarkers(document.budget)} revertLabel={revertLabel} onRevert={onRevert}/>
 return <PageHeader title={`Plan, ${formatMonth(month)}`} titleText="Plan" monthLabel={formatMonth(month)} context={carriedOverNote ?? undefined}
  actions={<>{monthControl}{onAddItem&&<button type="button" className="primary-button" onClick={onAddItem}>Add item</button>}</>}/>
}
