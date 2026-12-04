import { useState, type MouseEvent } from 'react'
import { ChevronRight, X } from 'lucide-react'
import { Breadcrumb, ListRow, PageHeader, Section, Segmented, useMobilePresentation } from '../components/ui'
import type { BudgetDocument } from '../domain/budgetDocument'
import { cardTracker } from '../domain/cardTracker'
import { trends, type TrendMonth, type TrendSeries, type TrendsScope } from '../domain/trends'
import { formatMonth } from '../formatting/month'
import { destinationNamer } from './cardLabels'
import { pounds, signedPounds } from './spendingFormat'
import './Trends.css'

type Props = {
  document: BudgetDocument
  today: string
  /** Trends on one pot, opened from a pot page's Months. */
  potId: string | null
  /** All pots again (clears the pot filter). */
  onAllPots: () => void
  /** A bar's rows: that month on Spending, or the pot's page for that month when Trends is on one pot. */
  onOpenMonth: (month: string, potId: string | null) => void
  /** Back to Spending's page. */
  onBack: () => void
}

const shortMonth = (month: string) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' })
const longMonth = (month: string) => formatMonth(month)

/** How many months Trends shows: a year on desktop, half a year on a phone so each bar stays a 44px target. */
const MONTHS = { desktop: 12, phone: 6 }

/**
 * Trends (sections plan §1.4, PR 13): spend by pot per calendar month as a stacked bar in the pot palette (K11), with a
 * legend, a 2px gap between segments and the current month faded. Hovering or focusing a bar shows its figures; a click
 * (or a second tap on a phone) opens that month's rows. All accounts | Amex only, then the same figures as a table.
 * Opened from a pot page, it's that pot alone.
 */
export function Trends({ document, today, potId, onAllPots, onOpenMonth, onBack }: Props) {
  const mobile = useMobilePresentation()
  const [scope, setScope] = useState<TrendsScope>('all')
  const [picked, setPicked] = useState<string | null>(null)
  const card = cardTracker(document).cards[0]
  const pot = potId ? document.budget.pots.find(row => row.id === potId) : undefined
  const filter = pot ? pot.id : null
  const data = trends(document, today, { scope, potId: filter, count: mobile ? MONTHS.phone : MONTHS.desktop })
  const name = destinationNamer(document)
  const seriesName = (series: TrendSeries) => {
    if (!series.potId) return 'Everything else'
    const row = document.budget.pots.find(item => item.id === series.potId)
    const owners = document.budget.accounts.find(account => account.id === row?.accountId)?.ownerPersonIds ?? []
    return owners.length === 1 ? name({ kind: 'pot', potId: series.potId }) : row?.name ?? 'Pot'
  }
  const top = Math.max(1, ...data.months.map(row => Object.values(row.byKey).reduce((sum, pence) => sum + Math.max(0, pence), 0)))
  const shown = data.months.find(row => row.month === picked) ?? data.months.at(-1)
  const title = pot ? `Trends · ${pot.name}` : 'Trends'
  const open = (month: string) => onOpenMonth(month, filter)
  // A mouse click opens the month; a tap shows its figures first, and a second tap on the same bar opens it.
  const onBar = (event: MouseEvent, month: string) => {
    const pointer = (event.nativeEvent as PointerEvent).pointerType
    if ((pointer === 'touch' || pointer === 'pen') && picked !== month) setPicked(month)
    else open(month)
  }
  const parts = (row: TrendMonth) => data.series.filter(series => row.byKey[series.key]).map(series => ({ series, pence: row.byKey[series.key]! }))
  const monthMeta = (row: TrendMonth) => [row.current ? 'so far' : '', row.beforePlan ? 'before the plan' : ''].filter(Boolean).join(' · ')

  return <div className="page-frame trends-page">
    {mobile && <Breadcrumb items={[{ label: 'Spending', onClick: onBack }, { label: 'Trends' }]}/>}
    <PageHeader title={title} titleText={title} breadcrumb={mobile ? undefined : [{ label: 'Spending', onClick: onBack }, { label: 'Trends' }]}
      context={pot ? `Spending from ${pot.name}, by month` : 'Spending by pot, each calendar month'}/>
    <div className="trends-toolbar">
      {card && <Segmented label="Which spending" value={scope} onChange={value => setScope(value as TrendsScope)} options={[{ value: 'all', label: 'All accounts' }, { value: 'amex', label: `${card.name} only` }]}/>}
      {pot && <button type="button" className="trends-chip" onClick={onAllPots} aria-label={`${pot.name} only. Show all pots`}>{pot.name} only<X aria-hidden="true"/></button>}
    </div>
    {!data.months.length ? <p className="trends-none">Nothing spent yet{pot ? ` from ${pot.name}` : ''}. Months show here once there’s spending.</p> : <>
      <section className="trends-chart" aria-label={`${title}: spend by month`}>
        {shown && <div className="trends-readout" aria-live="polite">
          <p className="trends-readout-head"><span>{longMonth(shown.month)}{monthMeta(shown) && <small> · {monthMeta(shown)}</small>}</span><strong>{signedPounds(shown.totalPence)}</strong></p>
          {!pot && <ul className="trends-readout-parts">{parts(shown).map(({ series, pence }) => <li key={series.key}><i style={{ background: series.colour }} aria-hidden="true"/>{seriesName(series)} <span>{signedPounds(pence)}</span></li>)}</ul>}
          <button type="button" className="text-button trends-open" onClick={() => open(shown.month)}>{pot ? `${pot.name} in ${shortMonth(shown.month)}` : `${longMonth(shown.month).split(' ')[0]}’s rows`}<ChevronRight aria-hidden="true"/></button>
        </div>}
        <div className="trends-plot" role="list">
          {data.months.map(row => {
            const total = Object.values(row.byKey).reduce((sum, pence) => sum + Math.max(0, pence), 0)
            return <div key={row.month} role="listitem" className="trends-column">
              <button type="button" className={`trends-bar${row.current ? ' is-current' : ''}${shown?.month === row.month ? ' is-picked' : ''}`}
                aria-label={`${longMonth(row.month)}${monthMeta(row) ? `, ${monthMeta(row)}` : ''}: ${signedPounds(row.totalPence)}. Open its rows`}
                onMouseEnter={() => setPicked(row.month)} onFocus={() => setPicked(row.month)} onClick={event => onBar(event, row.month)}>
                <span className="trends-stack" style={{ height: `${total / top * 100}%` }}>
                  {data.series.filter(series => (row.byKey[series.key] ?? 0) > 0).map(series => <span key={series.key} className="trends-segment" style={{ flexGrow: row.byKey[series.key], background: series.colour }}/>)}
                </span>
              </button>
              <span className="trends-month" aria-hidden="true">{shortMonth(row.month)}</span>
            </div>
          })}
        </div>
        {!pot && <ul className="trends-legend" aria-label="Pots">{data.series.map(series => <li key={series.key}><i style={{ background: series.colour }} aria-hidden="true"/>{seriesName(series)}</li>)}</ul>}
      </section>
      <Section title="As a table">
        {mobile ? <ul className="trends-rows" aria-label="Spend by month">{[...data.months].reverse().map(row => <li key={row.month}>
          <ListRow title={longMonth(row.month)} meta={[monthMeta(row), ...pot ? [] : parts(row).map(({ series, pence }) => `${seriesName(series)} ${pounds(pence)}`)].filter(Boolean).join(' · ')} trailing={signedPounds(row.totalPence)}
            onOpen={() => open(row.month)} label={`${longMonth(row.month)}, ${signedPounds(row.totalPence)}`}/>
        </li>)}</ul>
          : <div className="trends-table-wrap"><table className="trends-table">
            <thead><tr><th scope="col">Month</th>{!pot && data.series.map(series => <th key={series.key} scope="col"><i style={{ background: series.colour }} aria-hidden="true"/>{seriesName(series)}</th>)}<th scope="col">Total</th></tr></thead>
            <tbody>{[...data.months].reverse().map(row => <tr key={row.month}>
              <th scope="row"><button type="button" className="text-button" onClick={() => open(row.month)} aria-label={`${longMonth(row.month)}: open its rows`}>{longMonth(row.month)}</button>{monthMeta(row) && <small>{monthMeta(row)}</small>}</th>
              {!pot && data.series.map(series => <td key={series.key}>{row.byKey[series.key] ? signedPounds(row.byKey[series.key]!) : '—'}</td>)}
              <td className="is-total">{signedPounds(row.totalPence)}</td>
            </tr>)}</tbody>
          </table></div>}
      </Section>
    </>}
  </div>
}
