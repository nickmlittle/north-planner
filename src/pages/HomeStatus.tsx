import { Check, ChevronRight } from 'lucide-react'
import { useMobilePresentation } from '../components/ui'
import type { HomeTarget, HouseholdState, HouseholdTask, Owner } from '../domain/householdState'
import { pounds } from './spendingFormat'
import './HomeStatus.css'

type Props = {
  state: Pick<HouseholdState, 'status' | 'tasks'>
  /** The device's person (`north.transferPerson`), or `both` on a shared device: no "You" then (§2.6). */
  person: string
  nameOf: (personId: string) => string
  /** Opens a task's target; the task comes along so the app can land on the step it names (sections plan §2.6). */
  onOpen: (target: HomeTarget, task?: HouseholdTask) => void
  /** A renewal's Same price, answered in place with Undo (§1.3). */
  onSamePrice: (task: HouseholdTask) => void
  /** Your own next payday step, on your device: Copy its amount, and Sent it (tick, copy the next, Undo). */
  onCopyStep?: (task: HouseholdTask) => void
  onSentStep?: (task: HouseholdTask) => void
  /** "Did these go?" answered in place (C10): Both went ticks them as confirmed later, with Undo. */
  onConfirmWent?: (task: HouseholdTask) => void
}

/** The owner chip: You (filled pine) on your own device, else the name or Either of you. */
export function OwnerChip({ owner, person, nameOf }: { owner: Owner; person: string; nameOf: (personId: string) => string }) {
  const you = owner.kind === 'person' && owner.personId === person
  const text = owner.kind === 'either' ? 'Either of you' : you ? 'You' : nameOf(owner.personId)
  return <span className={`owner-chip${you ? ' is-you' : ''}`}>{text}</span>
}

/**
 * Home's status (audit 9, §1.3): the household's one answer, "We're up to date" (with Next) or "N things to do" with
 * how urgent it is, then the tasks, each with an owner chip. The first task's action is Home's only primary button. On
 * phones the first task stacks with a full-width button and the rest are rows that open their task.
 */
export function HomeStatus({ state, person, nameOf, onOpen, onSamePrice, onCopyStep, onSentStep, onConfirmWent }: Props) {
  const mobile = useMobilePresentation()
  const { status, tasks } = state
  const title = status.upToDate ? 'We’re up to date' : tasks.length === 1 ? '1 thing to do' : `${tasks.length} things to do`
  // Your own payday step, on your device: it shows the step itself with Copy and Sent it.
  const own = (task: HouseholdTask) => task.kind === 'send' && !!task.step && task.owner.kind === 'person' && task.owner.personId === person && !!onSentStep
  // "Did these go?" keeps both answers on phones too: it's a question, not a place to open.
  const answers = (task: HouseholdTask) => task.kind === 'did-these-go' && !!task.went && !!onConfirmWent
  const act = (task: HouseholdTask) => task.kind === 'renewal' ? onSamePrice(task) : answers(task) ? onConfirmWent!(task) : onOpen(task.target, task)
  return <section className={`home-status${status.upToDate ? ' is-up-to-date' : ''}`} aria-labelledby="home-status-title">
    <header className="home-status-head">
      {status.upToDate && <span className="home-status-check" aria-hidden="true"><Check/></span>}
      <h2 id="home-status-title" className="home-status-title">{title}</h2>
      {status.urgency && <span className={`home-status-urgency is-${status.urgency.tone}`}>{status.urgency.text}</span>}
    </header>
    {status.upToDate && status.next && <p className="home-status-next">{status.next}</p>}
    {tasks.length > 0 && <ul className="home-tasks" aria-label="Things to do">
      {tasks.map((task, index) => {
        const first = index === 0
        const chip = <OwnerChip owner={task.owner} person={person} nameOf={nameOf}/>
        // Phones: after the first, each task is one row that opens it (a renewal opens its sheet).
        if (mobile && !first && !own(task) && !answers(task)) return <li key={task.key} className="home-task is-row">
          <button type="button" className="home-task-open" onClick={() => onOpen(task.target, task)}>
            <span className="home-task-text"><span className="home-task-title">{chip}<strong>{task.title}</strong></span><span className="home-task-meta">{task.meta}</span></span>
            <ChevronRight aria-hidden="true" className="home-task-chevron"/>
          </button>
        </li>
        return <li key={task.key} className={`home-task${first ? ' is-first' : ''}${own(task) ? ' is-own' : ''}${answers(task) ? ' is-answer' : ''}`}>
          <span className="home-task-text"><span className="home-task-title">{chip}<strong>{task.title}</strong></span><span className="home-task-meta">{task.meta}</span></span>
          {own(task) ? <span className="home-task-actions">
            <button type="button" className={first ? 'primary-button' : 'secondary-button'} onClick={() => onCopyStep?.(task)}>Copy {pounds(task.step!.amountPence)}</button>
            <button type="button" className="secondary-button" onClick={() => onSentStep?.(task)} aria-label={`Sent it: ${task.title}`}>Sent it</button>
          </span> : <span className="home-task-actions">
            <button type="button" className={first ? 'primary-button' : 'secondary-button'} onClick={() => act(task)} {...task.title.startsWith(task.action) ? {} : { 'aria-label': `${task.action}: ${task.title}` }}>{task.action}</button>
            {task.kind === 'renewal' && <button type="button" className="text-button" onClick={() => onOpen(task.target, task)}>New price</button>}
            {answers(task) && <button type="button" className="text-button" onClick={() => onOpen(task.target, task)} aria-label={`Show them: ${task.meta.split(' · ')[0]}`}>Show them</button>}
          </span>}
        </li>
      })}
    </ul>}
  </section>
}
