import { useState, type Dispatch, type SetStateAction } from 'react'
import { ChevronRight } from 'lucide-react'
import { dayDate } from '../formatting/date'
import { PageHeader } from '../components/ui'
import { useToast } from '../components/ui/useToast'
import type { BudgetDocument } from '../domain/budgetDocument'
import { localDate } from '../domain/cardTracker'
import { transactionsWaiting, waitingKey } from '../domain/cardSorting'
import { startGoThrough, type GoThrough } from '../domain/goThrough'
import { monthFunded, homeBadge, householdState, type HomeTarget, type HouseholdTask } from '../domain/householdState'
import { fromHomeTarget, sectionTarget } from '../domain/sectionsModel'
import type { AppTarget } from '../state/targets'
import { resolveBudget } from '../domain/monthlyBudget'
import { answerRenewal, undoRenewalAnswer } from '../domain/recurringBills'
import { formatMonth } from '../formatting/month'
import { shortAccountLabels } from './budgetLabels'
import { destinationNamer } from './cardLabels'
import { GoThroughSheet } from './GoThroughSheet'
import { RenewalSheet } from './RenewalSheet'
import { pounds } from './spendingFormat'
import { devicePerson, useStoredTransferPerson } from '../state/transferPerson'
import { monthPaydayPlans } from '../domain/monthStages'
import { nextStep, paydaySteps, restoreStepTick, setStepTick, stepStatus } from '../domain/transferTicks'
import { useStepCopy } from '../components/ui'
import { HomeSpending } from './HomeSpending'
import { HomeStatus } from './HomeStatus'
import './Home.css'

type Props = {
  document: BudgetDocument
  /** Answering a renewal (Same price, Save new price) edits the document. */
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  /** The app's selected month. Home shows the now month instead, so it's only here for the app's links. */
  month?: string
  /** Every row and figure opens somewhere: Plan, Spending (a pot, a statement, To sort), Payday or Settings. */
  onOpen: (target: AppTarget) => void
  /** Today; tests pass a fixed one. */
  today?: string
}

const monthName = (month: string) => formatMonth(month).split(' ')[0]!
/** "Wednesday 11 November". */
const longDate = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })

/**
 * Home: the household's tasks (or "We’re up to date" and Next), then the Pots, all from `householdState`. Desktop puts
 * them in two columns from 1,180px wide.
 */
export function Home({ document, setDocument, onOpen: onOpenElsewhere, today = localDate() }: Props) {
  const [renewal, setRenewal] = useState<{ itemId: string; date: string }>()
  // Go through them: a waiting group's rows over Home, so it ends back here.
  const [going, setGoing] = useState<GoThrough | null>(null)
  const { show: showToast, toast } = useToast()
  const onOpen = (target: HomeTarget, task?: HouseholdTask) => {
    if (target.view === 'renewal') setRenewal({ itemId: target.itemId, date: target.date })
    // Your own questions open the Your questions page; anyone else's go through over Home.
    else if (target.view === 'go-through' && task?.kind === 'questions' && target.on.kind === 'person' && target.on.personId === person) onOpenElsewhere(sectionTarget(task, state.month) as AppTarget)
    else if (target.view === 'go-through') { const group = transactionsWaiting(document).find(row => row.key === waitingKey(target.on)); if (group) setGoing(startGoThrough(group)) }
    // A task lands on the step it names; a row on its own place.
    else onOpenElsewhere((task ? sectionTarget(task, state.month) : fromHomeTarget(target, state.month)) as AppTarget)
  }
  const answered = (text: string, undo: (current: BudgetDocument) => BudgetDocument) => showToast(text, { label: 'Undo', onClick: () => setDocument(undo) })
  /** A renewal's Same price, in place: answers it without opening the sheet, with Undo. */
  const samePrice = (task: HouseholdTask) => {
    if (task.target.view !== 'renewal') return
    const { itemId, date } = task.target
    setDocument(current => answerRenewal(current, itemId, date))
    answered(`${resolveBudget(document.budget, date.slice(0, 7)).items.find(item => item.id === itemId)?.name ?? 'Renewal'}: same price`, undoRenewalAnswer(document, itemId, date))
  }
  const { copy } = useStepCopy()
  /** On your own device, your next payday step: what to copy (the difference, if it changed since ticked). */
  const stepPence = (month: string, key: string, amountPence: number, ticks = document.ticks?.[month]) => {
    const status = stepStatus(ticks, key, amountPence)
    return status.state === 'changed' ? status.differencePence : amountPence
  }
  const copyStep = async (task: HouseholdTask) => {
    if (!task.step) return
    const pence = stepPence(task.step.month, task.step.key, task.step.amountPence)
    const copied = await copy(pence, false)
    showToast(copied ? `${pounds(pence)} copied` : `Couldn’t copy ${pounds(pence)}. Type it in your banking app.`)
  }
  /** Sent it: ticks the step and copies the next one in your run, with Undo (the same functions as Payday). */
  const sentStep = (task: HouseholdTask) => {
    if (!task.step) return
    const { month: stepMonth, key, amountPence, personId } = task.step
    const before = document.ticks?.[stepMonth]?.[key]
    setDocument(current => setStepTick(current, stepMonth, key, amountPence, new Date(), personId))
    const undo = { label: 'Undo', onClick: () => setDocument(current => restoreStepTick(current, stepMonth, key, before)) }
    const after = { ...document.ticks?.[stepMonth], [key]: { amountPence, at: '' } }
    const next = nextStep(paydaySteps(monthPaydayPlans(document, stepMonth).plans), after, { after: key, personId })
    const done = task.title.split(' · ')[0]
    if (!next) { showToast(`${done}: ticked`, undo); return }
    const nextPence = stepPence(stepMonth, next.key, next.amountPence, after)
    const nextName = next.kind === 'fund' ? `Send to ${naming.nameAccount(next.accountId)}` : `Move to your ${naming.nameDestination({ kind: 'pot', potId: next.potId! }).split(' · ')[0]}`
    void copy(nextPence, false).then(copied => showToast(copied ? `${done}: ticked. ${pounds(nextPence)} copied for ${nextName}` : `${done}: ticked. Couldn’t copy ${pounds(nextPence)} for ${nextName}; type it in your banking app.`, undo))
  }
  const names = shortAccountLabels(document.budget.accounts, document.household.adults)
  const naming = { nameDestination: destinationNamer(document), nameAccount: (id: string) => names.get(id) ?? 'Account' }
  // Whose Home this is: this device's person, from Payday's switch or Settings › On this device; unset is Both.
  const person = devicePerson(useStoredTransferPerson(), document.household.adults.map(adult => adult.id))
  const state = householdState(document, today, person, naming)
  // The now month: the next month once its payday is all ticked, so "December" shows on 30 Nov once funded.
  const name = monthName(state.month)
  const nameOf = (personId: string) => document.household.adults.find(adult => adult.id === personId)?.name ?? 'Someone'
  const paydayTasks = state.tasks.filter(task => task.kind === 'send' || task.kind === 'joint-moves')
  const routine = state.tasks.filter(task => !paydayTasks.includes(task))
  const paydayMonths = [...new Set(paydayTasks.flatMap(task => task.target.view === 'payday' ? [task.target.month] : []))]
  const plan = state.rows.plan
  const planShortfall = plan.state === 'warn' && plan.short.includes('more than')
  const receipt = !paydayMonths.includes(state.month) && monthFunded(document, state.month)
    && Object.values(document.ticks?.[state.month] ?? {}).some(tick => localDate(new Date(tick.at)) === today)
  return <div className="page-frame page-frame--reading home-page north-foundation">
    <PageHeader titleText="Home" titlePrefix="Home, " title={name} context={longDate(today)}/>
    <div className="home-pictures">
      {<section className="section home-plan-warning" aria-label={planShortfall ? "Plan needs attention" : "Plan summary"}>
        <p>{plan.short}</p>
        <button className="text-button home-upload" onClick={() => onOpen(plan.target)}>{planShortfall ? "Make the plan fit" : "Open plan"}<ChevronRight size={16}/></button>
      </section>}
      {paydayMonths.map(payMonth => <section className="section" key={payMonth} aria-label={'Payday for ' + monthName(payMonth)}>
        <h2 className="section-title"><button className="home-section-link" onClick={() => onOpen({ view: 'payday', month: payMonth })}>Payday for {monthName(payMonth)}<ChevronRight size={16}/></button></h2>
        <ul className="home-payday card">{paydayTasks.filter(task => task.target.view === 'payday' && task.target.month === payMonth).map(task => {
          const own = task.step && task.owner.kind === 'person' && task.owner.personId === person
          return <li key={task.key}>
            <div className="home-task-title">{task.owner.kind === 'person' && <span className={'owner-chip' + (own ? ' is-you' : '')}>{own ? 'You' : nameOf(task.owner.personId)}</span>}<strong>{task.title}</strong></div>
            <span className="supporting">{task.owner.kind === 'person' && task.due && <>Pay due {dayDate(task.due)} · </>}{own ? task.meta.split(' · then ')[0] : task.meta}</span>
            {own && task.step ? <div className="home-payday-actions">
              <button className="button button--quiet" onClick={() => copyStep(task)}>Copy {pounds(stepPence(payMonth, task.step.key, task.step.amountPence))}</button>
              <button className="button button--outline" onClick={() => sentStep(task)} aria-label={'Sent it: ' + task.title}>Sent it</button>
            </div> : <button className="text-button home-upload" aria-label={`Open payday: ${task.owner.kind === 'person' ? nameOf(task.owner.personId) : 'Joint'} · ${task.title}`} onClick={() => onOpen(task.target, task)}>Open payday<ChevronRight size={16}/></button>}
          </li>
        })}</ul>
      </section>)}
      {receipt && <section className="section"><h2 className="section-title"><button className="home-section-link" onClick={() => onOpen({ view: 'payday', month: state.month })}>Payday for {name}<ChevronRight size={16}/></button></h2>
        <p className="card home-receipt">{name} is funded · All moves ticked</p></section>}
      <HomeSpending state={state} document={document} person={person} onOpen={onOpen}/>
    </div>
    {(routine.length > 0 || state.status.upToDate) && <HomeStatus state={{ tasks: routine, status: { ...state.status, urgency: paydayTasks.length ? undefined : state.status.urgency } }} person={person} nameOf={nameOf} onOpen={onOpen} onSamePrice={samePrice} badgeCount={homeBadge(state, person, today)}
      onNext={() => { const next = state.upcoming[0]; if (next) onOpen(next.target, next) }}/>}
    {toast}
    {going && <GoThroughSheet document={document} setDocument={setDocument} start={going} today={today} onEnd={text => { setGoing(null); if (text) showToast(text) }}/>}
    {renewal && <RenewalSheet document={document} setDocument={setDocument} itemId={renewal.itemId} date={renewal.date} today={today} onClose={() => setRenewal(undefined)}
      onAnswered={(text, undo) => { setRenewal(undefined); answered(text, undo) }}
      onEditItem={(itemId, itemMonth) => { setRenewal(undefined); onOpenElsewhere({ view: 'plan', editItemId: itemId, month: itemMonth ?? state.month }) }}/>}
  </div>
}
