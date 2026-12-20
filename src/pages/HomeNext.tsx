import { useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { contentIcon, MoveStep, useMobilePresentation } from '../components/ui'
import type { HomeLead, HomeMove } from '../domain/homeFocus'
import type { HomeTarget, HouseholdTask } from '../domain/householdState'
import { formatMonth } from '../formatting/month'
import { pounds } from './spendingFormat'

type Props = {
  lead: HomeLead
  rest: HouseholdTask[]
  plan?: 'fit' | 'open'
  person: string
  today: string
  nameOf: (personId: string) => string
  /** When nothing is up to do: "Next: payday, Mon 28 Dec", and what opens it. */
  next?: string
  onNext: () => void
  onOpen: (target: HomeTarget, task?: HouseholdTask) => void
  onOpenPot: (potId: string) => void
  /** Make the plan fit, or open it. */
  onPlan: () => void
  onSamePrice: (task: HouseholdTask) => void
  onSent: (move: HomeMove) => void
  onUndo: (move: HomeMove) => void
}

/** Phones show this many tasks, then Show N more; one more than this is shown rather than hidden behind a row as tall. */
const PHONE_TASKS = 3

/** Home's one thing to do, on the dark card, then the other tasks as quiet rows. */
export function HomeNext({ lead, rest, plan, person, today, nameOf, next, onNext, onOpen, onOpenPot, onPlan, onSamePrice, onSent, onUndo }: Props) {
  const mobile = useMobilePresentation()
  const [expanded, setExpanded] = useState(false)
  const canExpand = mobile && rest.length > PHONE_TASKS + 1
  const shown = canExpand && !expanded ? rest.slice(0, PHONE_TASKS) : rest
  const meta = (task: HouseholdTask) => [
    // Check pots names its person in its title.
    task.owner.kind === 'person' && task.kind !== 'check-pots' ? task.owner.personId === person ? 'Yours' : `${nameOf(task.owner.personId)}’s` : '',
    task.meta,
    task.kind === 'pay-bill' && task.due && task.due < today ? 'overdue' : '',
  ].filter(Boolean).join(' · ')
  const action = (label: string, run: () => void) => <button type="button" className="button home-next__action" onClick={run}>{label}</button>
  const sameprice = (task: HouseholdTask) => task.kind === 'renewal' && <button type="button" className="button button--quiet button--small home-task-quick" onClick={() => onSamePrice(task)} aria-label={`${task.action}: ${task.title}`}>{task.action}</button>
  const key = lead.kind === 'task' ? lead.task.key : lead.kind === 'short' ? lead.potId : lead.kind

  return <section className="home-todo" aria-label="Things to do">
    <div key={key} className={'home-next' + (lead.kind === 'quiet' ? ' home-next--calm' : '')}>
      {lead.kind === 'task' && <>
        <h2 className="home-next__title">{lead.task.title}</h2>
        <p className="home-next__meta">{meta(lead.task)}</p>
        {action(lead.task.kind === 'renewal' ? 'Check the price' : lead.task.action, () => onOpen(lead.task.target, lead.task))}
        {sameprice(lead.task)}
      </>}
      {lead.kind === 'short' && <>
        <h2 className="home-next__title">Find {pounds(lead.pence)} for {lead.name}</h2>
        <p className="home-next__meta">See what’s due and choose where it comes from</p>
        {action('Sort it out', () => onOpenPot(lead.potId))}
      </>}
      {lead.kind === 'fit' && <>
        <h2 className="home-next__title">{lead.unplanned ? 'Look over the plan' : 'Make the plan fit'}</h2>
        {action(lead.unplanned ? 'Open plan' : 'Make the plan fit', onPlan)}
      </>}
      {lead.kind === 'moves' && <>
        <h2 className="home-next__title">{lead.moves.every(move => move.done) ? 'Your moves are done' : `Your moves for ${formatMonth(lead.month).split(' ')[0]}`}</h2>
        <div className="home-next__progress" aria-hidden="true">{lead.moves.map((move, index) => <span key={move.key} className={index < lead.moves.filter(row => row.done).length ? 'is-on' : undefined}/>)}</div>
        <ol className="steps" aria-label="Your payday moves">
          {lead.moves.map(move => <MoveStep key={move.key} text={move.text} copyPence={move.pence} done={move.done} onSent={() => onSent(move)} onUndo={() => onUndo(move)}/>)}
        </ol>
        <button type="button" className="button button--quiet home-next__link" onClick={() => onOpen({ view: 'payday', month: lead.month })}>Open payday<ChevronRight className="chevron" {...contentIcon}/></button>
      </>}
      {lead.kind === 'funded' && <>
        <svg className="home-seal" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="29"/><path d="M20 33l8 8 16-17"/></svg>
        <h2 className="home-next__title">{formatMonth(lead.month).split(' ')[0]} is funded</h2>
        <p className="home-next__meta">All moves ticked</p>
        <button type="button" className="button button--quiet home-next__link" onClick={() => onOpen({ view: 'payday', month: lead.month })}>Open payday<ChevronRight className="chevron" {...contentIcon}/></button>
      </>}
      {lead.kind === 'quiet' && <>
        <h2 className="home-next__title">{rest.length ? 'Nothing for you to do' : 'Nothing to do'}</h2>
        {next && <button type="button" className="task-link" onClick={onNext}><span className="task-title">{next}</span><ChevronRight className="chevron" {...contentIcon}/></button>}
      </>}
    </div>
    {plan && <button type="button" className="task-link" onClick={onPlan}><span className="task-title">{plan === 'fit' ? 'Make the plan fit' : 'Open plan'}</span><ChevronRight className="chevron" {...contentIcon}/></button>}
    {rest.length > 0 && <ul id="home-task-list" aria-label="Other things to do">
      {shown.map(task => <li key={task.key} className="task">
        <button type="button" className="task-link" onClick={() => onOpen(task.target, task)}>
          <span className="task-text"><span className="task-title">{task.title}</span><span className="task-meta supporting">{meta(task)}</span></span>
          <ChevronRight className="chevron" {...contentIcon}/>
        </button>
        {sameprice(task)}
      </li>)}
    </ul>}
    {canExpand && <button type="button" className="button button--quiet button--small home-task-more" aria-expanded={expanded} aria-controls="home-task-list" onClick={() => setExpanded(!expanded)}>
      {expanded ? 'Show less' : `Show ${rest.length - PHONE_TASKS} more`}<ChevronDown className="chevron" {...contentIcon}/>
    </button>}
  </section>
}
