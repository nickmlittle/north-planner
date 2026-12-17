import type { ChangeRow } from './planRows'
import { pounds } from './spendingFormat'

const diff = (from: number | undefined, to: number | undefined) => { const pence = (to ?? 0) - (from ?? 0); return pence === 0 ? '' : `${pence > 0 ? '+' : '−'}${pounds(Math.abs(pence))}` }

/** Changes as rows, never a sentence: the name and the difference, then what it was and is. Plan's and Payday's. */
export function ChangeRows({ rows, label }: { rows: readonly ChangeRow[]; label?: string }) {
  return <ul className="records card" aria-label={label}>{rows.map(row => <li key={row.key} className="change">
    <span className="change__name">{row.name}</span>
    <span className="change__by">{diff(row.from, row.to)}</span>
    <span className="supporting">{row.from === undefined ? `New, ${pounds(row.to ?? 0)}` : row.to === undefined ? `Gone, was ${pounds(row.from)}` : `${pounds(row.from)} → ${pounds(row.to)}`}</span>
  </li>)}</ul>
}
