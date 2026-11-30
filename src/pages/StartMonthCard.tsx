import { ArrowRight, Check } from 'lucide-react'
import { StatusChip } from '../components/ui'
import type { BudgetDocument } from '../domain/budgetDocument'
import type { HomeTarget } from '../domain/homeInbox'
import type { MonthStart } from '../domain/monthStart'
import { startMonthView } from './startMonthView'
import './StartMonthCard.css'

/**
 * Start <Month> (audit 8, D1, D9, D10, D12; wireframe boards 1, 5 and 6): the month start as four lines, a box per person,
 * and Later. Each line opens the screen that does the job. Built from `monthStart`; it works nothing out itself.
 */
export function StartMonthCard({ document, start, onOpen }: { document: BudgetDocument; start: MonthStart; onOpen: (target: HomeTarget) => void }) {
  const view = startMonthView(document, start)
  const firstTodo = view.lines.find(line => !line.done && !line.locked)?.key
  const laterList = view.later.length > 0 && <div className="start-later">
    <h3>Later · not part of ready</h3>
    <ul>{view.later.map(row => <li key={row.key}><strong>{row.title}</strong><span>{row.text}</span>
      {row.action && <button type="button" className={row.action.label.startsWith('Close') ? 'secondary-button' : 'text-button'} aria-label={row.action.label === 'Open' ? `Open ${row.title}` : undefined} onClick={() => onOpen(row.action!.target)}>{row.action.label}</button>}</li>)}</ul>
  </div>
  return <section className={`start-month${start.ready ? ' is-ready' : ''}`} aria-labelledby="start-month-heading">
    <header className="start-head">
      <h2 id="start-month-heading">Start {view.month}</h2>
      <StatusChip tone={start.ready ? 'positive' : 'warning'}>{view.chip}</StatusChip>
      {!start.ready && <span className="start-hint">{start.lines.amex ? 'Amex first if you can. ' : ''}Only the pot check waits for anything.</span>}
    </header>
    {start.ready ? <p className="start-ready"><Check aria-hidden="true"/>{view.summary}</p> : <>
      <ul className="start-people" aria-label="Who has what to do">{view.people.map(box => <li key={box.personId} className={box.complete ? 'is-complete' : ''}>
        <strong>{box.name}{box.complete ? ' ✓' : ''}</strong><span>{box.text}</span>
      </li>)}</ul>
      <ol className="start-lines" aria-label={`Start ${view.month}`}>{view.lines.map((line, index) => <li key={line.key} className={line.done ? 'is-done' : line.locked ? 'is-locked' : ''}>
        <span className="start-dot" aria-hidden="true">{line.done ? <Check/> : index + 1}</span>
        <div className="start-line-body"><strong>{line.title}{line.done ? <span className="visually-hidden">, done</span> : null}</strong><span className="start-line-status">{line.status}</span></div>
        {line.action && ('target' in line.action
          ? <button type="button" className={line.done ? 'text-button' : line.key === firstTodo ? 'primary-button' : 'secondary-button'} aria-label={line.action.label === 'Open' ? `Open ${line.title}` : undefined} onClick={() => onOpen((line.action as { target: HomeTarget }).target)}>{line.action.label}{line.key === firstTodo && <ArrowRight aria-hidden="true"/>}</button>
          : <span className="start-wait">{line.action.label}</span>)}
      </li>)}</ol>
    </>}
    {laterList}
  </section>
}
