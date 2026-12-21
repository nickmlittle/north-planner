import { useState, type Ref } from 'react'
import { ChevronRight } from 'lucide-react'
import { contentIcon } from '../components/ui'
import type { HomeLead, HomeMove } from '../domain/homeFocus'
import type { HomeTarget, HouseholdTask } from '../domain/householdState'
import { longDayDate } from '../formatting/date'
import { formatMonth } from '../formatting/month'
import { HomeMoves } from './HomeMoves'
import { SamePrice } from './HomeTasks'
import { taskDetail, taskTitle, type TaskWords } from './homeTaskText'
import { pounds } from './spendingFormat'

type Props = TaskWords & {
  lead: HomeLead
  /** The card's Find has been finished: it says so instead of the lead. */
  done?: { name: string; fact: string; onUndo: () => void }
  /** Whose the card is: "Household", "Yours" or a name. */
  side: string
  /** It's the household's, so a task on it says whose it is. */
  household: boolean
  /** When nothing is up to do: "Next: payday, Mon 28 Dec", and what opens it. */
  next?: string
  /** What opens it; without one the line is only words (when your pay is due). */
  onNext?: () => void
  onOpen: (target: HomeTarget, task?: HouseholdTask) => void
  onOpenPot: (potId: string) => void
  onCheck: (potId: string) => void
  onPlan: () => void
  onFind: (potId: string) => void
  onSamePrice: (task: HouseholdTask) => void
  onSent: (move: HomeMove) => void
  onUndo: (move: HomeMove) => void
  /** What "Is your pay in?" is for: the pay in pence the plan expects. */
  payPence?: number
  onPayIn: (lead: Extract<HomeLead, { kind: 'pay' }>) => void
  onPayNotYet: (lead: Extract<HomeLead, { kind: 'pay' }>) => void
  /** Where focus lands when what you pressed has gone. */
  focusRef?: Ref<HTMLElement>
}

/** Home's one thing to do, on the dark card; on a quiet day, a line of words. */
export function HomeNext({ lead, done, side, household, next, onNext, onOpen, onOpenPot, onCheck, onPlan, onFind, onSamePrice, onSent, onUndo, payPence, onPayIn, onPayNotYet, focusRef, ...words }: Props) {
  const action = (label: string, run: () => void) => <button type="button" className="button home-next__action" onClick={run}>{label}</button>
  const meta = (...parts: (string | undefined)[]) => <p className="home-next__meta">{[side, ...parts].filter(Boolean).join(' · ')}</p>
  const key = done ? 'done' : lead.kind === 'task' || lead.kind === 'joint' ? lead.task.key : lead.kind === 'short' || lead.kind === 'check' || lead.kind === 'pot' ? lead.potId : lead.kind
  // Only a card that arrives while you're here slides in.
  const [firstKey] = useState(key)

  const seal = <svg className="home-seal" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="29"/><path d="M20 33l8 8 16-17"/></svg>

  return <section className="home-todo" aria-label="Next" ref={focusRef} tabIndex={-1}>
    {done ? <div key={key} className="home-next home-next--done is-new">
      {seal}
      <div>
        <h2 className="home-next__title">{done.name} is covered</h2>
        <p className="home-next__meta">{done.fact}</p>
      </div>
      {action('Undo', done.onUndo)}
    </div> : <>
    {lead.kind === 'quiet' && <>
      <p className="home-calm">Nothing needs you today</p>
      {next && (onNext ? <button type="button" className="button button--quiet home-upcoming" onClick={onNext}>{next}<ChevronRight className="chevron" {...contentIcon}/></button> : <p className="supporting">{next}</p>)}
    </>}
    {lead.kind !== 'quiet' && <div key={key} className={'home-next' + (lead.kind === 'moves' && lead.settled ? ' home-next--done' : '') + (key === firstKey ? '' : ' is-new')}>
      {lead.kind === 'task' && <>
        <h2 className="home-next__title">{taskTitle(lead.task, words)}</h2>
        {meta(taskDetail(lead.task, household, words))}
        {lead.task.kind === 'renewal' ? <div className="home-next__pair">
          {action('Check price', () => onOpen(lead.task.target, lead.task))}
          <SamePrice task={lead.task} onSamePrice={onSamePrice}/>
        </div> : action(lead.task.kind === 'pay-bill' ? 'Pay it' : lead.task.action, () => onOpen(lead.task.target, lead.task))}
      </>}
      {lead.kind === 'joint' && <>
        <h2 className="home-next__title">Joint pot moves are ready</h2>
        {meta(lead.fact)}
        {action('Do the joint pot moves', () => onOpen(lead.task.target, lead.task))}
      </>}
      {lead.kind === 'pay' && <>
        <h2 className="home-next__title">Is your pay in?</h2>
        <p className="home-next__meta">{[lead.name, lead.date === words.today ? 'expected today' : `expected ${longDayDate(lead.date)}`, payPence ? pounds(payPence).replace(/\.00$/, '') : undefined].filter(Boolean).join(' · ')}</p>
        {action('Yes, it’s in', () => onPayIn(lead))}
        <button type="button" className="button button--quiet home-next__link home-next__link--under" onClick={() => onPayNotYet(lead)}>Not yet</button>
      </>}
      {lead.kind === 'short' && <>
        <h2 className="home-next__title">{lead.name} is {pounds(lead.pence).replace(/\.00$/, '')} short</h2>
        {meta(lead.fact)}
        {action(`Find ${pounds(lead.pence).replace(/\.00$/, '')}`, () => onFind(lead.potId))}
      </>}
      {lead.kind === 'moves' && lead.settled && <>
        {seal}
        <div>
          <h2 className="home-next__title" tabIndex={-1}>Your moves are done</h2>
          <p className="home-next__meta">{lead.settled}</p>
        </div>
      </>}
      {lead.kind === 'moves' && !lead.settled && <>
        <HomeMoves month={lead.month} moves={lead.moves} side={side} waiting={lead.waiting} onSent={onSent} onUndo={onUndo}/>
        <button type="button" className="button button--quiet home-next__link" onClick={() => onOpen({ view: 'payday', month: lead.month })}>Payday details<ChevronRight className="chevron" {...contentIcon}/></button>
      </>}
      {lead.kind === 'check' && <>
        <h2 className="home-next__title">Check the {lead.name} balance</h2>
        {meta(lead.fact)}
        {action('Check it', () => onCheck(lead.potId))}
      </>}
      {lead.kind === 'pot' && <>
        <h2 className="home-next__title">Look at {lead.name}</h2>
        {meta(lead.fact)}
        {action('See what was spent', () => onOpenPot(lead.potId))}
      </>}
      {lead.kind === 'fit' && <>
        <h2 className="home-next__title">Make {lead.month} fit</h2>
        {meta(`${pounds(lead.over).replace(/\.00$/, '')} more than your pay`)}
        {action('Change the plan', () => lead.task ? onOpen(lead.task.target, lead.task) : onPlan())}
      </>}
      {lead.kind === 'first' && <>
        <h2 className="home-next__title">Start your plan</h2>
        {meta('Add your income and costs to see your pots here.')}
        {action(`Plan ${lead.month}`, onPlan)}
      </>}
      {lead.kind === 'funded' && <>
        {seal}
        <h2 className="home-next__title">All moves ticked</h2>
        {meta(`${formatMonth(lead.month).split(' ')[0]} is funded`, lead.fact)}
        <button type="button" className="button button--quiet home-next__link" onClick={() => onOpen({ view: 'payday', month: lead.month })}>Open payday<ChevronRight className="chevron" {...contentIcon}/></button>
      </>}
    </div>}
    </>}
  </section>
}
