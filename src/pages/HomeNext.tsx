import { useEffect, useId, useRef, useState, type Ref } from 'react'
import { ChevronRight } from 'lucide-react'
import { Seal, contentIcon } from '../components/ui'
import { motionAllowed } from '../components/ui/motion'
import type { HomeLead } from '../domain/homeFocus'
import type { HomeTarget, HouseholdTask } from '../domain/householdState'
import { movesLeftText } from '../domain/paydayFlow'
import { longDayDate } from '../formatting/date'
import { formatMonth } from '../formatting/month'
import { SamePrice } from './HomeTasks'
import { taskDetail, taskTitle, type TaskWords } from './homeTaskText'
import { pounds } from './spendingFormat'

type Props = TaskWords & {
  lead: HomeLead
  /**
   * The card's Find has been finished: it says so instead of the lead. With `onCleared` nothing else is left to do, so
   * the card clears itself away and then calls it.
   */
  done?: { name: string; fact: string; onUndo?: () => void; onCleared?: () => void }
  /** Under "Nothing needs you today", in place of `next`: what was just done ("Bills is covered"). */
  doneNote?: string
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
  onQuickAnswer: (task: HouseholdTask) => void
  /** Opens Do my transfers for a month. */
  onTransfers: (month: string) => void
  /** What "Is your pay in?" is for: the pay in pence the plan expects. */
  payPence?: number
  onPayIn: (lead: Extract<HomeLead, { kind: 'pay' }>) => void
  onPayNotYet: (lead: Extract<HomeLead, { kind: 'pay' }>) => void
  /** Where focus lands when what you pressed has gone. */
  focusRef?: Ref<HTMLElement>
}

/** Your moves are all made: nothing is left to send, or to check. */
const made = ({ left }: Extract<HomeLead, { kind: 'moves' }>) => !left.count && !left.check

/** How long the done card shows its tick before it folds, and how long the fold may take if the browser never says it ended. */
const HOLD_MS = 2000, FOLD_MS = 600

/** Folds the done card away once its tick has been seen, while `onCleared` is given. `clearing`: it's folding now. */
function useClearing(onCleared: (() => void) | undefined) {
  const card = useRef<HTMLDivElement>(null)
  const cleared = useRef(onCleared)
  useEffect(() => { cleared.current = onCleared })
  const [clearing, setClearing] = useState(false)
  const clears = !!onCleared
  useEffect(() => {
    const node = card.current
    if (!clears || !node) return
    const finish = () => cleared.current?.()
    const ended = (event: TransitionEvent) => { if (event.target === node && event.propertyName === 'max-height') finish() }
    let timer = setTimeout(() => {
      if (!motionAllowed()) return finish()
      // The fold needs a height to start from.
      node.style.maxHeight = `${node.offsetHeight}px`
      node.getBoundingClientRect()
      node.addEventListener('transitionend', ended)
      setClearing(true)
      timer = setTimeout(finish, FOLD_MS)
    }, HOLD_MS)
    return () => {
      clearTimeout(timer)
      node.removeEventListener('transitionend', ended)
      node.style.maxHeight = ''
      setClearing(false)
    }
  }, [clears])
  return { card, clearing }
}

/** Home's one thing to do, on the dark card; on a quiet day, a line of words. */
export function HomeNext({ lead, done, doneNote, side, household, next, onNext, onOpen, onOpenPot, onCheck, onPlan, onFind, onQuickAnswer, onTransfers, payPence, onPayIn, onPayNotYet, focusRef, ...words }: Props) {
  const action = (label: string, run: () => void) => <button type="button" className="button home-next__action" onClick={run}>{label}</button>
  const lineId = useId()
  const meta = (part: string | undefined, note?: string, mixed?: boolean) => <p className="home-next__meta" id={lineId}>{mixed ? part && part.charAt(0).toUpperCase() + part.slice(1) : [side, part].filter(Boolean).join(' · ')}{note && <><br/>{note}</>}</p>
  const key = lead.kind === 'task' || lead.kind === 'joint' ? lead.task.key : lead.kind === 'short' || lead.kind === 'check' || lead.kind === 'pot' ? lead.potId : lead.kind
  // Only a card that arrives while you're here slides in.
  const [firstKey] = useState(key)
  const { card, clearing } = useClearing(done?.onCleared)

  return <section className="home-todo" aria-label="Next" ref={focusRef} tabIndex={-1}>
    {done && <div ref={card} className={'home-next home-next--done is-new' + (clearing ? ' is-clearing' : '')}>
      <Seal className="home-seal"/>
      <div>
        <h2 className="home-next__title">{done.name} is covered</h2>
        <p className="home-next__meta">{done.fact}</p>
      </div>
      {done.onUndo && action('Undo', done.onUndo)}
    </div>}
    {/* The calm line is already there under a card that's folding, so the page settles on its height. */}
    {lead.kind === 'quiet' && (!done || clearing) && <>
      <p className="home-calm">Nothing needs you today</p>
      {doneNote ? <p className="supporting">{doneNote}</p> : next && (onNext ? <button type="button" className="button button--quiet home-upcoming" onClick={onNext}>{next}<ChevronRight className="chevron" {...contentIcon}/></button> : <p className="supporting">{next}</p>)}
    </>}
    {!done && lead.kind !== 'quiet' && <div key={key} className={'home-next' + (lead.kind === 'funded' || lead.kind === 'moves' && made(lead) ? ' home-next--done' : '') + (key === firstKey ? '' : ' is-new')}>
      {lead.kind === 'task' && <>
        <h2 className="home-next__title">{lead.task.lead?.title ?? taskTitle(lead.task, words)}</h2>
        {meta(taskDetail(lead.task, household, words, true), lead.task.note, lead.task.mixed)}
        {lead.task.kind === 'renewal' || lead.task.kind === 'price-rise' ? <div className="home-next__pair">
          {action(lead.task.kind === 'renewal' ? 'Check price' : 'Decide', () => onOpen(lead.task.target, lead.task))}
          <SamePrice task={lead.task} onQuickAnswer={onQuickAnswer}/>
        </div> : action(lead.task.kind === 'pay-bill' ? 'Pay it' : lead.task.action, () => onOpen(lead.task.target, lead.task))}
      </>}
      {lead.kind === 'joint' && <>
        <h2 className="home-next__title" tabIndex={-1} aria-describedby={lineId}>Joint pot moves are ready</h2>
        {meta(lead.fact)}
        {action('Do the joint pot moves', () => onOpen(lead.task.target, lead.task))}
      </>}
      {lead.kind === 'pay' && <>
        <h2 className="home-next__title">Is your pay in?</h2>
        <p className="home-next__meta">{[lead.name, lead.date === words.today ? 'expected today' : `expected ${longDayDate(lead.date)}`, payPence ? pounds(payPence).replace(/\.00$/, '') : undefined].filter(Boolean).join(' · ')}</p>
        {action('Yes, it’s in', () => onPayIn(lead))}
        <button type="button" className="button button--quiet home-next__link" onClick={() => onPayNotYet(lead)}>Not yet</button>
      </>}
      {lead.kind === 'short' && <>
        <h2 className="home-next__title">{lead.name} is {pounds(lead.pence).replace(/\.00$/, '')} short</h2>
        {meta(lead.fact)}
        {action(`Find ${pounds(lead.pence).replace(/\.00$/, '')}`, () => onFind(lead.potId))}
      </>}
      {lead.kind === 'moves' && made(lead) && <>
        <Seal className="home-seal"/>
        <div>
          <h2 className="home-next__title" tabIndex={-1} aria-describedby={lead.settled && lineId}>Your moves are done</h2>
          {lead.settled && <p className="home-next__meta" id={lineId}>{lead.settled}</p>}
        </div>
      </>}
      {lead.kind === 'moves' && !made(lead) && <>
        <h2 className="home-next__title" tabIndex={-1} aria-describedby={lineId}>Your pay is in</h2>
        <p className="home-next__meta" id={lineId}>{[movesLeftText(lead.left, { yours: true }), lead.joint].filter(Boolean).join(' · ')}</p>
        {action('Do my transfers', () => onTransfers(lead.month))}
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
        <Seal className="home-seal"/>
        <div>
          <h2 className="home-next__title" tabIndex={-1} aria-describedby={lead.fact ? lineId : undefined}>{formatMonth(lead.month).split(' ')[0]} is funded</h2>
          {lead.fact && <p className="home-next__meta" id={lineId}>{lead.fact}</p>}
        </div>
      </>}
    </div>}
  </section>
}
