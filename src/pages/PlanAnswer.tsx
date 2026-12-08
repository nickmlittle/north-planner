import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { shiftMonth } from '../domain/cardTracker'
import { planChanges } from '../domain/planChanges'
import { makeFitTask, planAnswer, planState } from '../domain/sectionsModel'
import { Sheet } from '../components/ui'
import { dayDate } from '../formatting/date'
import { formatGBP } from '../formatting/money'
import { formatMonth } from '../formatting/month'
import { ChangeRows } from './ChangeRows'
import { planChangeRows } from './planRows'
import './PlanAnswer.css'

const monthName = (month: string) => formatMonth(month).split(' ')[0]!

/**
 * Plan's answer (§1.6 rows 2 and 4): "January fits · £16.00 to spare" or "January is £118.00 more than your pay", each
 * person's spare or over, and "3 changes since December ›", which opens the change rows (K5). Red only on an over.
 * Under it, at most one exception line (row 3, K2): "Make January fit before Mon 28 Dec · Find £118.00 ›" (Try it) while Home has
 * that task, or in payday week "Anything new or one-off for January?".
 * The items link is your own on a phone ("Your items ›", never another person's), and each person's on a desktop.
 */
export function PlanAnswer({ document, month, today, person, mobile, onItems, onAdd, onFind }: { document: BudgetDocument; month: string; today: string; person: string; mobile: boolean; onItems: (personId: string) => void; onAdd: () => void; onFind: (want: number) => void }) {
  const [changesOpen, setChangesOpen] = useState(false)
  const adults = document.household.adults
  const name = (personId: string) => adults.find(adult => adult.id === personId)?.name ?? 'Someone'
  const fit = planState(document, month, today)
  const answer = planAnswer(fit, name, person)
  const over = fit.perPerson.filter(row => row.spare < 0)
  const mine = adults.some(adult => adult.id === person)
  const links = mobile && mine ? over.filter(row => row.person === person).map(row => ({ personId: row.person, label: 'Your items' }))
    : over.map(row => ({ personId: row.person, label: adults.length > 1 ? `${name(row.person)}’s items` : 'Your items' }))
  const previous = shiftMonth(month, -1)
  const rows = planChangeRows(planChanges(document, previous, month), name)
  const task = makeFitTask(fit, today)
  const makeFit = task?.inStatus ? task : undefined
  const nothing = !fit.perPerson.some(row => row.planned > 0)
  return <section className={`plan-answer${fit.fits ? '' : ' is-over'}`} aria-label="Plan’s answer">
    <p className="plan-answer-headline">{nothing ? `Nothing planned for ${monthName(month)} yet` : answer.headline}</p>
    {!nothing && (answer.people || links.length > 0) && <p className="plan-answer-people">
      {answer.people && <span>{answer.people}</span>}
      {links.map(link => <button key={link.personId} type="button" className="text-button plan-answer-link" onClick={() => onItems(link.personId)}>{link.label}<ChevronRight aria-hidden="true"/></button>)}
    </p>}
    {!nothing && (makeFit ? <p className="plan-answer-exception is-fit"><span>Make {monthName(month)} fit before {dayDate(makeFit.due)}<span className="plan-answer-sep"> · </span></span>
        <button type="button" className="text-button plan-answer-link" onClick={() => onFind(makeFit.over)}>Find {formatGBP(makeFit.over / 100)}<ChevronRight aria-hidden="true"/></button></p>
      : fit.anythingNewDue && fit.fits && <p className="plan-answer-exception"><span>Anything new or one-off for {monthName(month)}?</span>
        <button type="button" className="text-button plan-answer-link" onClick={onAdd}>Add it<ChevronRight aria-hidden="true"/></button></p>)}
    {rows.length > 0 && <p className="plan-answer-changes"><button type="button" className="text-button plan-answer-link" aria-haspopup="dialog" onClick={() => setChangesOpen(true)}>{rows.length} {rows.length === 1 ? 'change' : 'changes'} since {monthName(previous)}<ChevronRight aria-hidden="true"/></button></p>}
    {changesOpen && <Sheet title={`${monthName(month)}: what changed since ${monthName(previous)}`} onClose={() => setChangesOpen(false)} dismissOnScrim footer={<button type="button" className="primary-button" onClick={() => setChangesOpen(false)}>Done</button>}>
      <ChangeRows rows={rows} label={`Changes since ${monthName(previous)}`}/>
    </Sheet>}
  </section>
}
