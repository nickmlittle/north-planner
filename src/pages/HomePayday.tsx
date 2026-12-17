import { Check, ChevronRight, Circle } from 'lucide-react'
import { contentIcon } from '../components/ui'
import type { HomeTarget, HouseholdTask } from '../domain/householdState'
import { dueDay } from '../formatting/date'
import { formatMonth } from '../formatting/month'
import { pounds } from './spendingFormat'

type Props = {
  /** The month the pay funds (YYYY-MM): "Payday for December". */
  month: string
  /** Its sends and joint moves; empty once the month is funded, when the card is a receipt. */
  tasks: HouseholdTask[]
  person: string
  today: string
  nameOf: (personId: string) => string
  onOpen: (target: HomeTarget, task?: HouseholdTask) => void
  /** What Copy puts on the clipboard: the step's amount, or the difference if it changed since it was ticked. */
  copyPence: (task: HouseholdTask) => number
  onCopy: (task: HouseholdTask) => void
  onSent: (task: HouseholdTask) => void
}

/**
 * Home's payday card: one pay row per person, yours first with your next step, then the joint pot moves. Someone else's
 * row opens their Payday; the heading opens the whole flow.
 */
export function HomePayday({ month, tasks, person, today, nameOf, onOpen, copyPence, onCopy, onSent }: Props) {
  const name = formatMonth(month).split(' ')[0]!
  const isOwn = (task: HouseholdTask) => task.owner.kind === 'person' && task.owner.personId === person
  const rows = [...tasks].sort((a, b) => Number(isOwn(b)) - Number(isOwn(a)))
  return <section className="section" aria-label={`Payday for ${name}`}>
    <div className="section-head"><h2 className="section-title"><button type="button" onClick={() => onOpen({ view: 'payday', month })}>Payday for {name}<ChevronRight className="chevron" {...contentIcon}/></button></h2></div>
    <ul className="payday-card card">
      {!rows.length && <li><div className="pay-row figure-row">
        <p className="pay-row__name status"><Check {...contentIcon}/>{name} is funded</p>
        <p className="pay-row__meta supporting">All moves ticked</p>
      </div></li>}
      {rows.map(task => {
        const due = task.owner.kind === 'person' && task.due ? `Due ${dueDay(task.due, today)}` : ''
        const title = task.owner.kind === 'either' ? 'Joint pot moves' : isOwn(task) ? 'Your pay' : `${nameOf(task.owner.personId)}’s pay`
        const id = `home-pay-${task.key.replace(/[^\w-]/g, '-')}`
        // Your own next step, done from here; the rest of your steps are in the Payday flow.
        if (isOwn(task) && task.step) return <li key={task.key}><div className="pay-row figure-row" role="group" aria-labelledby={id}>
          <p className="pay-row__name" id={id}>{title}</p>
          {due && <p className="pay-row__figure">{due}</p>}
          <p className="pay-row__meta supporting">{task.meta.split(' · then ')[0]}</p>
          <div className="pay-row__body"><ol className="steps" aria-label="Your next payday step"><li className="step step--todo">
            <span className="step__marker"><Circle {...contentIcon}/></span>
            <span className="step__line"><span className="step__text" id={`${id}-step`}>{task.title}</span></span>
            <span className="step__actions"><button type="button" className="button button--quiet" onClick={() => onCopy(task)}>Copy {pounds(copyPence(task))}</button></span>
            <button type="button" className="button button--outline button--small step__sent" aria-describedby={`${id}-step`} onClick={() => onSent(task)}>Sent it</button>
          </li></ol></div>
        </div></li>
        return <li key={task.key}><button type="button" className="pay-row pay-row--other figure-row" aria-label={`Open payday: ${[title, due, task.meta].filter(Boolean).join(', ')}`} onClick={() => onOpen(task.target, task)}>
          <span className="pay-row__name">{title}</span>
          {due && <span className="pay-row__figure">{due}</span>}
          <span className="pay-row__meta supporting">{task.meta}</span>
        </button></li>
      })}
    </ul>
  </section>
}
