import { useState } from 'react'
import { Check, ChevronDown, ChevronRight } from 'lucide-react'
import { contentIcon, useMobilePresentation } from '../components/ui'
import type { HomeTarget, HouseholdState, HouseholdTask } from '../domain/householdState'

type Props = {
  state: Pick<HouseholdState, 'status' | 'tasks'>
  /** The device's person (`north.transferPerson`), or `both` on a shared device. */
  person: string
  /** Today (YYYY-MM-DD): a bill past its date says so. */
  today: string
  nameOf: (personId: string) => string
  /** Opens a task's target; the task comes along so the app can land on the step it names. */
  onOpen: (target: HomeTarget, task?: HouseholdTask) => void
  /** Up to date: "Next: payday, Mon 28 Dec" opens what comes next. */
  onNext?: () => void
  /** A renewal's Same price, answered in place with Undo. */
  onSamePrice: (task: HouseholdTask) => void
}

/** Phones show this many tasks, then Show N more; one more than this is shown rather than hidden behind a row as tall. */
const PHONE_TASKS = 3

/**
 * Home's quiet Things to do: task links, or "We’re up to date" with what comes next. A task that belongs to one person
 * says whose it is in its supporting line. A renewal keeps a small Same price inside its row.
 */
export function HomeStatus({ state, person, today, nameOf, onOpen, onNext, onSamePrice }: Props) {
  const mobile = useMobilePresentation()
  const [expanded, setExpanded] = useState(false)
  const { status, tasks } = state
  const canExpand = mobile && tasks.length > PHONE_TASKS + 1
  const shown = canExpand && !expanded ? tasks.slice(0, PHONE_TASKS) : tasks
  const meta = (task: HouseholdTask) => [
    // Check pots names its person in its title.
    task.owner.kind === 'person' && task.kind !== 'check-pots' ? task.owner.personId === person ? 'Yours' : `${nameOf(task.owner.personId)}’s` : '',
    task.meta,
    task.kind === 'pay-bill' && task.due && task.due < today ? 'overdue' : '',
  ].filter(Boolean).join(' · ')
  return <section className="tasks" aria-labelledby="home-tasks-title">
    <h2 className="quiet-heading" id="home-tasks-title">Things to do</h2>
    {status.upToDate && <p className="home-up-to-date"><Check {...contentIcon}/>We’re up to date</p>}
    {status.upToDate && status.next && <button type="button" className="task-link" onClick={onNext}><span className="task-title">{status.next}</span><ChevronRight className="chevron" {...contentIcon}/></button>}
    {tasks.length > 0 && <ul id="home-task-list" aria-label="Things to do">
      {shown.map(task => <li key={task.key} className="task">
        <button type="button" className="task-link" onClick={() => onOpen(task.target, task)}>
          <span className="task-text"><span className="task-title">{task.title}</span><span className="task-meta supporting">{meta(task)}</span></span>
          <ChevronRight className="chevron" {...contentIcon}/>
        </button>
        {task.kind === 'renewal' && <button type="button" className="button button--quiet button--small home-task-quick" onClick={() => onSamePrice(task)} aria-label={`${task.action}: ${task.title}`}>{task.action}</button>}
      </li>)}
    </ul>}
    {canExpand && <button type="button" className="button button--quiet button--small home-task-more" aria-expanded={expanded} aria-controls="home-task-list" onClick={() => setExpanded(!expanded)}>
      {expanded ? 'Show less' : `Show ${tasks.length - PHONE_TASKS} more`}<ChevronDown className="chevron" {...contentIcon}/>
    </button>}
  </section>
}
