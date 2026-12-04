import type { ChangeRow } from './planRows'
import { pounds } from './spendingFormat'
import './ChangeRows.css'

const diff = (from: number | undefined, to: number | undefined) => { const pence = (to ?? 0) - (from ?? 0); return pence === 0 ? '' : `${pence > 0 ? '+' : '−'}${pounds(Math.abs(pence))}` }

/** Changes as rows, never a sentence (K5, L2): Payday's "What changes from December" and Plan's "3 changes since December". */
export function ChangeRows({ rows, label }: { rows: readonly ChangeRow[]; label?: string }) {
  return <ul className="change-rows" aria-label={label}>{rows.map(row => <li key={row.key}>
    <span className="change-name">{row.name}</span>
    <span className="change-amounts">{row.from === undefined ? 'new' : pounds(row.from)} → {row.to === undefined ? 'gone' : pounds(row.to)}</span>
    <span className="change-diff">{diff(row.from, row.to)}</span>
  </li>)}</ul>
}
