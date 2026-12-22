import type { HTMLAttributes, ReactNode } from 'react'
import { Check, ChevronRight, CircleAlert } from 'lucide-react'
import { contentIcon } from '../components/ui'
import type { BudgetDocument } from '../domain/budgetDocument'
import { resolveIncomeSources } from '../domain/monthlyBudget'
import { makeFitTask, planState } from '../domain/sectionsModel'
import { longDayDate } from '../formatting/date'
import { monthName } from '../formatting/month'
import { pounds } from './spendingFormat'

/** Whether the month fits: "£1,541.76 to spare", or the alert icon and "£98.24 over your pay". Nothing before there's a plan or pay. */
export function PlanFigure({ document, month, today }: { document: BudgetDocument; month: string; today: string }) {
  const fit = planState(document, month, today)
  if (!fit.perPerson.some(row => row.planned > 0) && !resolveIncomeSources(document.budget, month).length) return null
  return fit.fits ? <p className="status"><Check {...contentIcon}/>{pounds(fit.spare)} to spare</p>
    : <p className="status status--attention"><CircleAlert {...contentIcon}/>{pounds(fit.over)} over your pay</p>
}

/**
 * Plan's answer: the month and whether it fits, then each person's part of it, what they'd have left and the pay it comes
 * from. Attention only on an over, with "Make January fit before Tuesday 15 December." while Home has that task. An over
 * row links to the items behind it: everyone's on a desktop, and only your own on a phone, which is one person's.
 */
export function PlanAnswer({ document, month, today, person, mobile, heading, figures, onItems, onIncome, panel, children }: {
  document: BudgetDocument
  month: string
  today: string
  person: string
  mobile: boolean
  /** The month, as the section's heading. A phone has it in the page's title row, with the figure. */
  heading?: ReactNode
  /** Off for an empty plan with no pay yet, and while a phone shows one destination: the heading alone. */
  figures: boolean
  onItems: (personId: string) => void
  onIncome: () => void
  /** As the phone's Pay section, with `children` after each person's part. */
  panel?: HTMLAttributes<HTMLElement>
  children?: ReactNode
}) {
  const adults = document.household.adults
  const name = (personId: string) => adults.find(adult => adult.id === personId)?.name ?? 'Someone'
  const fit = planState(document, month, today)
  const people = [...fit.perPerson].sort((a, b) => Number(b.person === person) - Number(a.person === person))
  const mine = adults.some(adult => adult.id === person)
  const linked = (personId: string) => !mobile || !mine || personId === person
  const task = makeFitTask(fit, today)
  const hasPay = resolveIncomeSources(document.budget, month).length > 0
  return <section className="section" aria-labelledby="plan-month" {...panel}>
    {heading && <div className="section-head">{heading}{figures && <PlanFigure document={document} month={month} today={today}/>}</div>}
    {figures && task?.inStatus && <p className="section-note">Make {monthName(month)} fit before {longDayDate(task.due)}.</p>}
    {figures && <ul className="payday-card card" aria-label={`Each person’s part of ${monthName(month)}`}>
      {hasPay ? people.map(row => {
        const over = row.spare < 0, id = `plan-person-${row.person}`
        return <li key={row.person}>
          <div className="pay-row figure-row" role="group" aria-labelledby={id}>
            <p className="pay-row__name" id={id}>{name(row.person)}</p>
            <p className={`pay-row__figure${over ? ' status status--item' : ''}`}>{over ? <><CircleAlert {...contentIcon}/>{pounds(-row.spare)} over</> : `${pounds(row.spare)} to spare`}</p>
            <p className="pay-row__meta pay-row__meta--action supporting"><span id={`${id}-planned`}>{pounds(row.planned)} planned of {pounds(row.pay)} pay</span><button type="button" className="button button--quiet" aria-haspopup="dialog" aria-describedby={`${id} ${id}-planned`} onClick={onIncome}>Change</button></p>
          </div>
          {over && linked(row.person) && <button type="button" className="card-action" onClick={() => onItems(row.person)}>Show {adults.length > 1 ? `${name(row.person)}’s` : 'your'} items<ChevronRight {...contentIcon}/></button>}
        </li>
      }) : <li><div className="pay-row figure-row"><p className="pay-row__meta pay-row__meta--action supporting"><span>No income yet, so there’s nothing to split.</span><button type="button" className="button button--quiet" aria-haspopup="dialog" onClick={onIncome}>Add income</button></p></div></li>}
    </ul>}
    {children}
  </section>
}
