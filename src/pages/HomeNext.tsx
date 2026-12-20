import { useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { contentIcon } from '../components/ui'
import type { HomeLead, HomeMove } from '../domain/homeFocus'
import type { HomeTarget, HouseholdTask } from '../domain/householdState'
import { HomeMoves } from './HomeMoves'
import { pounds } from './spendingFormat'

type Props = {
  lead: HomeLead
  rest: HouseholdTask[]
  person: string
  today: string
  nameOf: (personId: string) => string
  /** When nothing is up to do: "Next: payday, Mon 28 Dec", and what opens it. */
  next?: string
  onNext: () => void
  onOpen: (target: HomeTarget, task?: HouseholdTask) => void
  onOpenPot: (potId: string) => void
  onCheck: (potId: string) => void
  onSamePrice: (task: HouseholdTask) => void
  onSent: (move: HomeMove) => void
  onUndo: (move: HomeMove) => void
}

/** This many tasks show, then Show N more; one more than this is shown rather than hidden behind a row as tall. */
const SHOWN_TASKS = 3

/** Home's one thing to do, on the dark card, then the other tasks as quiet rows. */
export function HomeNext({ lead, rest, person, today, nameOf, next, onNext, onOpen, onOpenPot, onCheck, onSamePrice, onSent, onUndo }: Props) {
  const [expanded, setExpanded] = useState(false)
  // While you have moves to make, everything else waits behind one line.
  const busy = lead.kind === 'moves' && lead.moves.some(move => !move.done)
  const limit = busy ? 0 : SHOWN_TASKS
  const canExpand = rest.length > limit + 1
  const shown = canExpand && !expanded ? rest.slice(0, limit) : rest
  const theirName = (task: HouseholdTask) => task.owner.kind === 'person' && task.owner.personId !== person ? nameOf(task.owner.personId) : ''
  /** Home's shorter wording for a task. */
  const title = (task: HouseholdTask) => task.kind === 'send' && theirName(task) ? `${theirName(task)}’s moves`
    : task.kind === 'send' && task.owner.kind === 'person' && task.owner.personId === person ? 'Your moves'
    : task.kind === 'joint-moves' ? 'Joint pot moves'
    : task.title
  const meta = (task: HouseholdTask) => [
    // Check pots names its person in its title, and so does another person's moves.
    task.owner.kind === 'person' && task.kind !== 'check-pots' && task.kind !== 'send' ? task.owner.personId === person ? 'Yours' : `${nameOf(task.owner.personId)}’s` : '',
    // Your own steps are listed on the card once your pay lands; until then the count is enough.
    task.meta.split(' · then ')[0]!.replace(/^Last uploaded (.+?), \d+ days? ago$/, 'Last upload $1').replace(/^Then move them into (.+): (£[\d,.]+) so far$/, '$2 so far for $1'),
    task.kind === 'pay-bill' && task.due && task.due < today ? 'overdue' : '',
  ].filter(Boolean).join(' · ')
  const action = (label: string, run: () => void) => <button type="button" className="button home-next__action" onClick={run}>{label}</button>
  const sameprice = (task: HouseholdTask) => task.kind === 'renewal' && <button type="button" className="button button--quiet button--small home-task-quick" onClick={() => onSamePrice(task)} aria-label={`${task.action}: ${task.title}`}>{task.action}</button>
  const key = lead.kind === 'task' ? lead.task.key : lead.kind === 'short' || lead.kind === 'check' || lead.kind === 'pot' ? lead.potId : lead.kind
  // Only a card that arrives while you're here slides in.
  const [firstKey] = useState(key)

  return <section className="home-todo" aria-label="Things to do">
    {lead.kind === 'quiet' && next && <button type="button" className="button button--quiet home-upcoming" onClick={onNext}>{next}<ChevronRight className="chevron" {...contentIcon}/></button>}
    {lead.kind !== 'first' && lead.kind !== 'quiet' && <div key={key} className={'home-next' + (key === firstKey ? '' : ' is-new')}>
      {lead.kind === 'task' && <>
        <h2 className="home-next__title">{title(lead.task)}</h2>
        <p className="home-next__meta">{meta(lead.task)}</p>
        {lead.task.kind === 'renewal' ? <div className="home-next__pair">
          {action('Check price', () => onOpen(lead.task.target, lead.task))}
          {sameprice(lead.task)}
        </div> : action(lead.task.action, () => onOpen(lead.task.target, lead.task))}
      </>}
      {lead.kind === 'short' && <>
        <h2 className="home-next__title">Find {pounds(lead.pence)} for {lead.name}</h2>
        <p className="home-next__meta">See what’s due and choose where it comes from</p>
        {action('Sort it out', () => onOpenPot(lead.potId))}
      </>}
      {lead.kind === 'moves' && <>
        <HomeMoves month={lead.month} moves={lead.moves} onSent={onSent} onUndo={onUndo}/>
        <button type="button" className="button button--quiet home-next__link" onClick={() => onOpen({ view: 'payday', month: lead.month })}>Payday details<ChevronRight className="chevron" {...contentIcon}/></button>
      </>}
      {lead.kind === 'check' && <>
        <h2 className="home-next__title">Check the {lead.name} balance</h2>
        {action('Check it', () => onCheck(lead.potId))}
      </>}
      {lead.kind === 'pot' && <>
        <h2 className="home-next__title">Look at {lead.name}</h2>
        {action('See what was spent', () => onOpenPot(lead.potId))}
      </>}
      {lead.kind === 'funded' && <>
        <svg className="home-seal" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="29"/><path d="M20 33l8 8 16-17"/></svg>
        <h2 className="home-next__title">All moves ticked</h2>
        <button type="button" className="button button--quiet home-next__link" onClick={() => onOpen({ view: 'payday', month: lead.month })}>Open payday<ChevronRight className="chevron" {...contentIcon}/></button>
      </>}
    </div>}
    {rest.length > 0 && <ul id="home-task-list" aria-label="Other things to do">
      {shown.map(task => <li key={task.key} className="task">
        <button type="button" className="task-link" onClick={() => onOpen(task.target, task)}>
          <span className="task-text"><span className="task-title">{title(task)}</span><span className="task-meta supporting">{meta(task)}</span></span>
          <ChevronRight className="chevron" {...contentIcon}/>
        </button>
        {sameprice(task)}
      </li>)}
    </ul>}
    {canExpand && <button type="button" className="button button--quiet button--small home-task-more" aria-expanded={expanded} aria-controls="home-task-list" onClick={() => setExpanded(!expanded)}>
      {expanded ? 'Show less' : busy ? `${rest.length} other things to do` : `Show ${rest.length - limit} more`}<ChevronDown className="chevron" {...contentIcon}/>
    </button>}
  </section>
}
