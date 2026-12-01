import { ChevronRight, CircleAlert, CircleCheck } from 'lucide-react'
import { useMobilePresentation } from '../components/ui'
import type { HomeTarget } from '../domain/homeInbox'
import type { HomeRow, HouseholdState } from '../domain/householdState'
import './HomeRows.css'

const STATE_WORDS: Record<HomeRow['state'], string> = { ok: 'Done', warn: 'Needs doing', wait: 'Under way' }

/** ✓ done or fine, ! needs doing, a dashed circle while under way. Words always go with the colour (the row's text). */
function RowIcon({ state }: { state: HomeRow['state'] }) {
  return <span className={`home-row-icon is-${state}`} aria-hidden="true">{state === 'ok' ? <CircleCheck/> : state === 'warn' ? <CircleAlert/> : <span className="home-row-dot"/>}</span>
}

/**
 * Home's rows (audit 9, §1.5): Plan, Payday and Amex. Each is its icon, name, one line of state and its sum, and the
 * whole row opens its screen. On phones each is one line (icon, name, short text, chevron), 52px tall.
 */
export function HomeRows({ rows, onOpen }: { rows: HouseholdState['rows']; onOpen: (target: HomeTarget) => void }) {
  const mobile = useMobilePresentation()
  const list = [rows.plan, rows.payday, ...rows.amex ? [rows.amex] : []]
  return <ul className="home-rows" aria-label="Plan, Payday and Amex">
    {list.map(row => {
      const [first, ...rest] = row.lines
      return <li key={row.title}>
        <button type="button" className={`home-row is-${row.state}`} onClick={() => onOpen(row.target)}>
          <RowIcon state={row.state}/>
          <span className="home-row-name">{row.title}</span>
          <span className="home-row-text">
            {mobile ? <span className="home-row-first">{row.short}</span>
              : <span className="home-row-first">{first}{row.figure && <> · <span className="home-row-figure">{row.figure.text}</span></>}</span>}
            {!mobile && rest.map(line => <span key={line} className="home-row-line">{line}</span>)}
          </span>
          <span className="visually-hidden">{STATE_WORDS[row.state]}</span>
          <ChevronRight aria-hidden="true" className="home-row-chevron"/>
        </button>
      </li>
    })}
  </ul>
}
