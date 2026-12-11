import { ChevronRight } from 'lucide-react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { makeFitTask, planAnswer, planState } from '../domain/sectionsModel'
import { dayDate } from '../formatting/date'
import { formatMonth } from '../formatting/month'
import './PlanAnswer.css'

const monthName = (month: string) => formatMonth(month).split(' ')[0]!

/**
 * Plan's answer (§1.6 rows 2 and 4): "January fits · £16.00 to spare" or "January is £118.00 more than your pay", each
 * person's spare or over. Red only on an over.
 * Under it, at most one exception line (row 3, K2): "Make January fit before Mon 28 Dec" while Home has
 * that task, or in payday week "Anything new or one-off for January?".
 * The items link is your own on a phone ("Your items ›", never another person's), and each person's on a desktop.
 */
export function PlanAnswer({ document, month, today, person, mobile, onItems, onAdd }: { document: BudgetDocument; month: string; today: string; person: string; mobile: boolean; onItems: (personId: string) => void; onAdd: () => void }) {
  const adults = document.household.adults
  const name = (personId: string) => adults.find(adult => adult.id === personId)?.name ?? 'Someone'
  const fit = planState(document, month, today)
  const answer = planAnswer(fit, name, person)
  const over = fit.perPerson.filter(row => row.spare < 0)
  const mine = adults.some(adult => adult.id === person)
  const links = mobile && mine ? over.filter(row => row.person === person).map(row => ({ personId: row.person, label: 'Your items' }))
    : over.map(row => ({ personId: row.person, label: adults.length > 1 ? `${name(row.person)}’s items` : 'Your items' }))
  const task = makeFitTask(fit, today)
  const makeFit = task?.inStatus ? task : undefined
  const nothing = !fit.perPerson.some(row => row.planned > 0)
  return <section className={`plan-answer${fit.fits ? '' : ' is-over'}`} aria-label="Plan’s answer">
    <p className="plan-answer-headline">{nothing ? `Nothing planned for ${monthName(month)} yet` : answer.headline}</p>
    {!nothing && (answer.people || links.length > 0) && <p className="plan-answer-people">
      {answer.people && <span>{answer.people}</span>}
      {links.map(link => <button key={link.personId} type="button" className="text-button plan-answer-link" onClick={() => onItems(link.personId)}>{link.label}<ChevronRight aria-hidden="true"/></button>)}
    </p>}
    {!nothing && (makeFit ? <p className="plan-answer-exception is-fit">Make {monthName(month)} fit before {dayDate(makeFit.due)}</p>
      : fit.anythingNewDue && fit.fits && <p className="plan-answer-exception"><span>Anything new or one-off for {monthName(month)}?</span>
        <button type="button" className="text-button plan-answer-link" onClick={onAdd}>Add it<ChevronRight aria-hidden="true"/></button></p>)}
  </section>
}
