import { useState, type Dispatch, type SetStateAction } from 'react'
import { ChevronRight } from 'lucide-react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { shiftMonth } from '../domain/cardTracker'
import { planChanges } from '../domain/planChanges'
import { Sheet, useToast } from '../components/ui'
import { formatMonth } from '../formatting/month'
import { ChangeRows } from './ChangeRows'
import { PlanIncome } from './PlanIncome'
import { planChangeRows } from './planRows'
import './PlanAnswer.css'

const monthName = (month: string) => formatMonth(month).split(' ')[0]!

/**
 * Plan's panel at rest: Income, "3 changes since December ›" (which opens the change rows) and "Payday for January ›".
 * On desktop it is the workspace panel; on a phone it sits under the answer.
 */
export function PlanRest({ document, setDocument, month, incomeOpen, onIncomeOpenChange, onOpenPayday }: { document: BudgetDocument; setDocument: Dispatch<SetStateAction<BudgetDocument>>; month: string; incomeOpen: boolean; onIncomeOpenChange: (open: boolean) => void; onOpenPayday?: (month: string) => void }) {
  const [changesOpen, setChangesOpen] = useState(false)
  const { show, toast } = useToast()
  const name = (personId: string) => document.household.adults.find(adult => adult.id === personId)?.name ?? 'Someone'
  const previous = shiftMonth(month, -1)
  const rows = planChangeRows(planChanges(document, previous, month), name)
  return <div className="plan-rest">
    <PlanIncome document={document} setDocument={setDocument} month={month} notify={show} open={incomeOpen} onOpenChange={onIncomeOpenChange}/>
    {rows.length > 0 && <p className="plan-rest-line"><button type="button" className="text-button plan-answer-link" aria-haspopup="dialog" onClick={() => setChangesOpen(true)}>{rows.length} {rows.length === 1 ? 'change' : 'changes'} since {monthName(previous)}<ChevronRight aria-hidden="true"/></button></p>}
    {onOpenPayday && <p className="plan-rest-line"><button type="button" className="text-button plan-answer-link" onClick={() => onOpenPayday(month)}>Payday for {monthName(month)}<ChevronRight aria-hidden="true"/></button></p>}
    {changesOpen && <Sheet title={`${monthName(month)}: what changed since ${monthName(previous)}`} onClose={() => setChangesOpen(false)} dismissOnScrim footer={<button type="button" className="primary-button" onClick={() => setChangesOpen(false)}>Done</button>}>
      <ChangeRows rows={rows} label={`Changes since ${monthName(previous)}`}/>
    </Sheet>}
    {toast}
  </div>
}
