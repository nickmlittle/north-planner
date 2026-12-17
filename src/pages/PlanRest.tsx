import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { shiftMonth } from '../domain/cardTracker'
import { planChanges } from '../domain/planChanges'
import { planState } from '../domain/sectionsModel'
import { contentIcon, Sheet } from '../components/ui'
import { monthName } from '../formatting/month'
import { ChangeRows } from './ChangeRows'
import { planChangeRows } from './planRows'

const named = (names: string[]) => names.length > 3 ? `${names.slice(0, 2).join(', ')} and ${names.length - 2} more` : names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] ?? ''

/** Plan's links: what changed since last month, the month's payday, and in payday week a reminder to add anything new. */
export function PlanRest({ document, month, today, onAdd, onOpenPayday }: { document: BudgetDocument; month: string; today: string; onAdd: () => void; onOpenPayday?: (month: string) => void }) {
  const [changesOpen, setChangesOpen] = useState(false)
  const name = (personId: string) => document.household.adults.find(adult => adult.id === personId)?.name ?? 'Someone'
  const previous = monthName(shiftMonth(month, -1))
  const rows = planChangeRows(planChanges(document, shiftMonth(month, -1), month), name)
  const fit = planState(document, month, today)
  const link = (title: string, meta: string, onClick: () => void, opensDialog = false) => <button type="button" className="task-link" aria-haspopup={opensDialog ? 'dialog' : undefined} onClick={onClick}>
    <span className="task-text"><span className="task-title">{title}</span><span className="task-meta supporting">{meta}</span></span><ChevronRight className="chevron" {...contentIcon}/>
  </button>
  return <>
    <h2 className="quiet-heading">More for {monthName(month)}</h2>
    <ul>
      {fit.anythingNewDue && fit.fits && <li className="task">{link('Anything new or one-off?', 'Add it before payday', onAdd, true)}</li>}
      {rows.length > 0 && <li className="task">{link(`${rows.length} ${rows.length === 1 ? 'change' : 'changes'} since ${previous}`, named([...new Set(rows.map(row => row.name))]), () => setChangesOpen(true), true)}</li>}
      {onOpenPayday && <li className="task">{link(`Payday for ${monthName(month)}`, 'Who sends what, and where', () => onOpenPayday(month))}</li>}
    </ul>
    {changesOpen && <Sheet title={`Changes since ${previous}`} size="sm" className="north-foundation plan-sheet" onClose={() => setChangesOpen(false)} dismissOnScrim footer={<button type="button" className="button button--primary" onClick={() => setChangesOpen(false)}>Done</button>}>
      <ChangeRows rows={rows} label={`Changes since ${previous}`}/>
    </Sheet>}
  </>
}
