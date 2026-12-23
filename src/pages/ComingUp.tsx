import { useState, type HTMLAttributes } from 'react'
import { ChevronDown, Pencil } from 'lucide-react'
import { contentIcon } from '../components/ui'
import { daysBetween, shiftMonth } from '../domain/cardTracker'
import type { ComingUpRow, MonthCalendar } from '../domain/comingUp'
import { ComingCalendar } from './ComingCalendar'
import { longDayDate } from '../formatting/date'
import { monthName } from '../formatting/month'
import { plural, pounds } from './spendingFormat'

const SHOWN = 6

/** What's still to pay up to payday, soonest first. On a phone, given the month's `calendar`, it's that calendar. */
export function ComingUp({ rows, today, sideName, panel, onEditPay, onPayIn, calendar }: { rows: ComingUpRow[]; today: string; sideName: (side: string) => string; panel?: HTMLAttributes<HTMLElement>; onEditPay?: (row: ComingUpRow) => void; onPayIn?: (row: ComingUpRow) => void; calendar?: MonthCalendar }) {
  const [expanded, setExpanded] = useState(false)
  if (!rows.length) return null
  // A phone's section is the month as a calendar; a wide page keeps the list beside its sections.
  if (calendar && panel && 'role' in panel) return <section className="home-coming" aria-labelledby="home-coming-title" {...panel}>
    <h2 className="section-title" id="home-coming-title">Coming up</h2>
    <ComingCalendar calendar={calendar} rows={rows} today={today} sideName={sideName} onEditPay={onEditPay} onPayIn={onPayIn}/>
  </section>
  const shown = expanded ? rows : rows.slice(0, SHOWN)
  return <section className="home-coming" aria-labelledby="home-coming-title" {...panel}>
    <h2 className="section-title" id="home-coming-title">Coming up</h2>
    <ol className="home-events" id="home-events">{shown.map(row => {
      const days = daysBetween(today, row.date)
      const other = row.kind === 'pay' && !row.editable
      return <li key={row.key} className={row.short ? 'home-event is-short' : other ? 'home-event is-other' : 'home-event'}>
        <span>
          <strong>{row.name}{row.pence !== undefined && ` ${pounds(row.pence).replace(/\.00$/, '')}`}</strong>
          <span className="supporting">{row.kind === 'pay'
            ? row.editable && onEditPay
              ? <button type="button" className="button button--quiet date-edit" aria-label={`Change your pay date for ${monthName(shiftMonth(row.month!, -1))}, now ${longDayDate(row.date)}`} onClick={() => onEditPay(row)}>{longDayDate(row.date)}<Pencil {...contentIcon}/></button>
              : `${row.due ? 'Due ' : ''}${longDayDate(row.date)}`
            : <>{longDayDate(row.date)} · {row.kind === 'payday' ? days ? `in ${plural(days, 'day')}` : 'today' : sideName(row.side)}</>}</span>
        </span>
        {row.short && <span className="status status--item">Short</span>}
        {row.confirm && onPayIn && <button type="button" className="button button--outline button--small" onClick={() => onPayIn(row)}>Yes, it’s in</button>}
      </li>
    })}</ol>
    {rows.length > SHOWN && <button type="button" className="button button--quiet button--small home-task-more" aria-expanded={expanded} aria-controls="home-events" onClick={() => setExpanded(!expanded)}>
      {expanded ? 'Show less' : `Show ${rows.length - SHOWN} more`}<ChevronDown className="chevron" {...contentIcon}/>
    </button>}
  </section>
}
