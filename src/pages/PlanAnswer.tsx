import type { HTMLAttributes } from 'react'
import { Check, ChevronRight, CircleAlert } from 'lucide-react'
import { contentIcon } from '../components/ui'
import type { BudgetDocument } from '../domain/budgetDocument'
import { resolveIncomeSources } from '../domain/monthlyBudget'
import { planFit } from '../domain/sectionsModel'
import { monthName, nearMonth } from '../formatting/month'
import { pounds } from './spendingFormat'

/** What the plan leaves: "£1,541.76 to spare", or the alert icon and "£98.24 over", with "this month" where there's room. Nothing before there's a plan or pay. */
export function PlanFigure({ document, month, thisMonth = false }: { document: BudgetDocument; month: string; thisMonth?: boolean }) {
  const fit = planFit(document, month), when = thisMonth ? ' this month' : ''
  if (!fit.perPerson.some(row => row.planned > 0) && !resolveIncomeSources(document.budget, month).length) return null
  return fit.fits ? <p className="status"><Check {...contentIcon}/>{pounds(fit.spare)} to spare{when}</p>
    : <p className="status status--attention"><CircleAlert {...contentIcon}/>{pounds(fit.over)} over{when}</p>
}

/**
 * Plan's answer: what the plan leaves this month, then each person's part of it and the pay it comes from. Attention only on
 * an over. An over row links to the items behind it: everyone's on a desktop, and only your own on a phone, which is one
 * person's. An earlier month says which one it is, with the way back, and nothing in it changes.
 */
export function PlanAnswer({ document, month, today, past, person, mobile, headed, figures, onItems, onIncome, onNow, panel }: {
  document: BudgetDocument
  month: string
  today: string
  /** An earlier month, read only. */
  past: boolean
  person: string
  mobile: boolean
  /** Its own heading. A phone's title row has the figure. */
  headed: boolean
  /** Off for an empty plan with no pay yet: the heading alone. */
  figures: boolean
  onItems: (personId: string) => void
  onIncome: () => void
  /** Back from an earlier month. */
  onNow: () => void
  /** As the phone's Pay section. */
  panel?: HTMLAttributes<HTMLElement>
}) {
  const adults = document.household.adults
  const name = (personId: string) => adults.find(adult => adult.id === personId)?.name ?? 'Someone'
  const fit = planFit(document, month)
  const people = [...fit.perPerson].sort((a, b) => Number(b.person === person) - Number(a.person === person))
  const mine = adults.some(adult => adult.id === person)
  const linked = (personId: string) => !mobile || !mine || personId === person
  const hasPay = resolveIncomeSources(document.budget, month).length > 0
  return <section className="section" aria-labelledby={headed ? 'plan-month' : undefined} {...panel}>
    {headed && <div className="section-head"><h2 className="section-title" id="plan-month">Household plan{past && ` in ${nearMonth(month, today)}`}</h2>{past && <button type="button" className="button button--quiet" onClick={onNow}>Back to now</button>}{figures && <PlanFigure document={document} month={month} thisMonth={!past}/>}</div>}
    {figures && <ul className={`payday-card card${hasPay && people.length === 2 ? ' payday-card--pair' : ''}`} aria-label={`Each person’s part of ${monthName(month)}`}>
      {hasPay ? people.map(row => {
        const over = row.spare < 0, id = `plan-person-${row.person}`
        return <li key={row.person}>
          <div className="pay-row figure-row" role="group" aria-labelledby={id}>
            <p className="pay-row__name" id={id}>{name(row.person)}</p>
            <p className={`pay-row__figure${over ? ' status status--item' : ''}`}>{over ? <><CircleAlert {...contentIcon}/>{pounds(-row.spare)} over</> : `${pounds(row.spare)} to spare`}</p>
            <p className="pay-row__meta pay-row__meta--action supporting"><span id={`${id}-planned`}>{pounds(row.planned)} planned of {pounds(row.pay)} pay</span>{!past && <button type="button" className="button button--quiet" aria-haspopup="dialog" aria-describedby={`${id} ${id}-planned`} onClick={onIncome}>Change</button>}</p>
          </div>
          {over && linked(row.person) && <button type="button" className="card-action" onClick={() => onItems(row.person)}>Show {adults.length > 1 ? `${name(row.person)}’s` : 'your'} items<ChevronRight {...contentIcon}/></button>}
        </li>
      }) : <li><div className="pay-row figure-row"><p className="pay-row__meta pay-row__meta--action supporting"><span>No income yet, so there’s nothing to split.</span>{!past && <button type="button" className="button button--quiet" aria-haspopup="dialog" onClick={onIncome}>Add income</button>}</p></div></li>}
    </ul>}
  </section>
}
