import { useState, type HTMLAttributes } from 'react'
import { ChevronDown } from 'lucide-react'
import { contentIcon } from '../components/ui'
import { daysBetween } from '../domain/cardTracker'
import type { ComingUpRow } from '../domain/comingUp'
import { longDayDate } from '../formatting/date'
import { plural, pounds } from './spendingFormat'

const SHOWN = 6

/** What's still to pay up to payday, soonest first. */
export function ComingUp({ rows, today, sideName, panel }: { rows: ComingUpRow[]; today: string; sideName: (side: string) => string; panel?: HTMLAttributes<HTMLElement> }) {
  const [expanded, setExpanded] = useState(false)
  if (!rows.length) return null
  const shown = expanded ? rows : rows.slice(0, SHOWN)
  return <section className="home-coming" aria-labelledby="home-coming-title" {...panel}>
    <h2 className="section-title" id="home-coming-title">Coming up</h2>
    <ol className="home-events" id="home-events">{shown.map(row => {
      const days = daysBetween(today, row.date)
      return <li key={row.key} className={row.short ? 'home-event is-short' : 'home-event'}>
        <span>
          <strong>{row.name}{row.pence !== undefined && ` ${pounds(row.pence).replace(/\.00$/, '')}`}</strong>
          <span className="supporting">{longDayDate(row.date)} · {row.kind === 'payday' ? days ? `in ${plural(days, 'day')}` : 'today' : sideName(row.side)}</span>
        </span>
        {row.short && <span className="status status--item">Short</span>}
      </li>
    })}</ol>
    {rows.length > SHOWN && <button type="button" className="button button--quiet button--small home-task-more" aria-expanded={expanded} aria-controls="home-events" onClick={() => setExpanded(!expanded)}>
      {expanded ? 'Show less' : `Show ${rows.length - SHOWN} more`}<ChevronDown className="chevron" {...contentIcon}/>
    </button>}
  </section>
}
