import { useEffect, useRef, useState, type HTMLAttributes, type ReactNode } from 'react'
import { ChevronRight, CircleAlert } from 'lucide-react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { shiftMonth } from '../domain/cardTracker'
import type { AheadChange, AheadMonth } from '../domain/planAhead'
import { contentIcon } from '../components/ui'
import { formatMonth, monthName, nearMonth } from '../formatting/month'
import { shortAccountLabels } from './budgetLabels'
import { planItemLabels, type PlanItemLabels } from './planRows'
import { pounds } from './spendingFormat'

/** What a change does, in figures where it has any: "£2.99 → £8.99", "Starts at £25.00", "Moves to Bills". */
function changeWords(change: AheadChange, labels: PlanItemLabels): string {
  if (change.kind === 'pay') return `${pounds(change.beforePence)} → ${pounds(change.afterPence)}`
  if (change.kind !== 'changed') return change.kind === 'added' ? `Starts at ${pounds(change.item.amountPence)}` : `Stops, was ${pounds(change.item.amountPence)}`
  const { item, before, fields } = change
  return fields.map(field => {
    if (field === 'amount') return item.amountPence !== before.amountPence ? `${pounds(before.amountPence)} → ${pounds(item.amountPence)}` : item.frequency === 'annually' ? 'Paid yearly' : 'Paid monthly'
    if (field === 'destination') return `Moves to ${item.destination.kind === 'pot' ? labels.potName(item.destination.potId) ?? 'another pot' : labels.accountLabel(item)}`
    if (field === 'name') return `Was ${before.name}`
    return labels.fundingLabel(item) === labels.fundingLabel(before) ? 'The split changes' : labels.fundingLabel(item)
  }).join(' · ')
}

/** Look back: one of the last six months, from a menu that opens under its row. */
function LookBack({ now, shown, onChoose }: { now: string; shown: string; onChoose: (month: string) => void }) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null), trigger = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    const grid = root.current?.querySelector('.month-picker__grid')
    ;(grid?.querySelector<HTMLButtonElement>('[aria-current]') ?? grid?.querySelector<HTMLButtonElement>('button:last-child'))?.focus()
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])
  const close = () => { setOpen(false); trigger.current?.focus() }
  return <div ref={root} className="look-back" onKeyDown={event => { if (open && event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close() } }}>
    <button ref={trigger} type="button" className="task-link" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}>
      <span className="task-text"><span className="task-title">Look back</span><span className="task-meta supporting">See the plan as it was in an earlier month</span></span><ChevronRight className="chevron" {...contentIcon}/>
    </button>
    {open && <div className="month-picker" role="dialog" aria-label="Choose an earlier month"><div className="month-picker__grid">
      {[6, 5, 4, 3, 2, 1].map(back => { const month = shiftMonth(now, -back); return <button key={month} type="button" aria-current={month === shown ? 'true' : undefined} aria-label={formatMonth(month)} onClick={() => { close(); onChoose(month) }}>{monthName(month).slice(0, 3)}</button> })}
    </div></div>}
  </div>
}

/**
 * Coming up: each later month with a change in it and what it leaves, then the payday whose moves are next, and a look back.
 * An item opens its form, and pay opens Income.
 */
export function PlanAhead({ document, now, today, shown, months, arrive, payday, onItem, onPay, onOpenPayday, onLookBack, panel }: {
  document: BudgetDocument
  now: string
  today: string
  /** The month on the page: `now`, or the earlier one being looked back at. */
  shown: string
  /** From `planAhead`; null while looking back. */
  months: AheadMonth[] | null
  /** The month a link named: it takes the focus as the page opens. */
  arrive?: string
  /** The month whose payday moves are next. */
  payday: string
  onItem: (itemId: string, from: string) => void
  onPay: (personId: string, from: string) => void
  onOpenPayday?: (month: string) => void
  /** Absent on a phone. */
  onLookBack?: (month: string) => void
  /** As the phone's Coming up section. */
  panel?: HTMLAttributes<HTMLElement>
}) {
  const arrived = useRef<HTMLHeadingElement>(null)
  useEffect(() => { arrived.current?.focus({ preventScroll: true }); arrived.current?.scrollIntoView?.({ block: 'nearest' }) }, [])
  const labels = planItemLabels(document, shortAccountLabels(document.budget.accounts, document.household.adults))
  const person = (id: string) => document.household.adults.find(adult => adult.id === id)?.name ?? 'Someone'
  const link = (title: ReactNode, meta: string, onClick: () => void, opensDialog = false) => <button type="button" className="task-link" aria-haspopup={opensDialog ? 'dialog' : undefined} onClick={onClick}>
    <span className="task-text"><span className="task-title">{title}</span><span className="task-meta supporting">{meta}</span></span><ChevronRight className="chevron" {...contentIcon}/>
  </button>
  return <div className="plan-ahead" {...panel}>
    {!!months?.length && <>
      <h2 className="quiet-heading">Coming up</h2>
      <div className="coming-list">{months.map(({ month, fit, changes }) => <section key={month} className="coming">
        <h3 className="coming__month" ref={month === arrive ? arrived : undefined} tabIndex={month === arrive ? -1 : undefined}>
          <span>{nearMonth(month, today)}</span>
          {fit.fits ? <span className="supporting">{pounds(fit.spare)} to spare</span> : <span className="status status--attention"><CircleAlert {...contentIcon}/>{pounds(fit.over)} over</span>}
        </h3>
        {changes.length ? <ul>{changes.map(change => <li key={change.kind === 'pay' ? `pay:${change.sourceId}` : change.item.id}>
          {change.kind === 'pay'
            ? link(`${person(change.personId)}’s ${change.name}`, changeWords(change, labels), () => onPay(change.personId, month), true)
            : link(change.item.name, changeWords(change, labels), () => onItem(change.item.id, month), true)}
        </li>)}</ul> : <p className="note">Nothing changes this month.</p>}
      </section>)}</div>
    </>}
    {onOpenPayday && link(`Payday for ${monthName(payday)}`, 'Who sends what, and where', () => onOpenPayday(payday))}
    {onLookBack && <LookBack now={now} shown={shown} onChoose={onLookBack}/>}
  </div>
}
