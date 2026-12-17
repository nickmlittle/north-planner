import { useState } from 'react'
import { Check, ChevronDown, ChevronRight } from 'lucide-react'
import { useMobilePresentation } from '../components/ui'
import type { HomeTarget, HouseholdState, HouseholdTask, Owner } from '../domain/householdState'
import './HomeStatus.css'

type Props = {
  state: Pick<HouseholdState, 'status' | 'tasks'>
  /** The device's person (`north.transferPerson`), or `both` on a shared device: no "You" then. */
  person: string
  badgeCount: number
  nameOf: (personId: string) => string
  /** Opens a task's target; the task comes along so the app can land on the step it names. */
  onOpen: (target: HomeTarget, task?: HouseholdTask) => void
  /** Up to date: "Next: payday, Mon 28 Dec ›" opens what comes next. */
  onNext?: () => void
  /** A renewal's Same price, answered in place with Undo. */
  onSamePrice: (task: HouseholdTask) => void

}

/** Phones show this many tasks, then Show N more. */
const PHONE_TASKS = 3

/** The owner chip: You (filled pine) on your own device, else the person's name; none for either of you. */
function OwnerChip({ owner, person, nameOf }: { owner: Owner; person: string; nameOf: (personId: string) => string }) {
  if (owner.kind === 'either') return null
  const you = owner.personId === person
  return <span className={`owner-chip${you ? ' is-you' : ''}`}>{you ? 'You' : nameOf(owner.personId)}</span>
}

/**
 * Home's tasks: "We’re up to date" with Next, or "N things to do" and the tasks, each with its owner chip (none for
 * either of you). The first task's action is Home's only primary button; the rest are rows that open their task (a
 * renewal's row keeps a small Same price). Phones show the first three, then Show N more; desktop shows them all.
 */
export function HomeStatus({ state, person, nameOf, onOpen, onNext, onSamePrice, badgeCount }: Props) {
  const mobile = useMobilePresentation()
  const [expanded, setExpanded] = useState(false)
  const { status, tasks } = state
  const title = status.upToDate ? 'We’re up to date' : tasks.length === 1 ? '1 thing to do' : `${tasks.length} things to do`
  const shown = mobile && !expanded ? tasks.slice(0, PHONE_TASKS) : tasks
  const hidden = tasks.slice(PHONE_TASKS)
  const canExpand = mobile && tasks.length > PHONE_TASKS
  return <section className={`home-status${status.upToDate ? ' is-up-to-date' : ''}`} aria-labelledby="home-status-title">
    <header className="home-status-head">
      {status.upToDate && <span className="home-status-check" aria-hidden="true"><Check/></span>}
      <h2 id="home-status-title" className="home-status-title">{title}</h2>
      {status.urgency && <span className={`home-status-urgency is-${status.urgency.tone}`}>{status.urgency.text}</span>}
    </header>
    {!status.upToDate && badgeCount > 0 && badgeCount !== tasks.length && <p className="home-task-meta">The Home badge counts tasks for this device that are undated or due within 3 days.</p>}
    {status.upToDate && status.next && <button type="button" className="text-button home-status-next" onClick={onNext}>{status.next}<ChevronRight aria-hidden="true"/></button>}
    {tasks.length > 0 && <ul id="home-task-list" className="home-tasks" aria-label="Things to do">
      {shown.map(task => <li key={task.key} className="home-task is-row">
        <button type="button" className="home-task-open" onClick={() => onOpen(task.target, task)}>
          <span className="home-task-text"><span className="home-task-title"><OwnerChip owner={task.owner} person={person} nameOf={nameOf}/><strong>{task.title}</strong></span><span className="home-task-meta">{task.meta}</span></span>
          <ChevronRight aria-hidden="true" className="home-task-chevron"/>
        </button>
        {task.kind === 'renewal' && <button type="button" className="text-button home-task-quick" onClick={() => onSamePrice(task)} aria-label={task.action + ': ' + task.title}>{task.action}</button>}
      </li>)}
    </ul>}
    {canExpand && <button type="button" className="home-task-more" aria-expanded={expanded} aria-controls="home-task-list" onClick={() => setExpanded(!expanded)}>
      <strong>{expanded ? 'Show less' : `Show ${hidden.length} more`}</strong>{!expanded && <span className="home-task-meta">{hidden.map(task => task.title).join(' · ')}</span>}<ChevronDown aria-hidden="true" className="home-task-chevron"/>
    </button>}
  </section>
}
