import { useState, type Dispatch, type SetStateAction } from 'react'
import { PageHeader } from '../components/ui'
import { useToast } from '../components/ui/useToast'
import type { BudgetDocument } from '../domain/budgetDocument'
import { localDate } from '../domain/cardTracker'
import { transactionsWaiting, waitingKey } from '../domain/cardSorting'
import { startGoThrough, type GoThrough } from '../domain/goThrough'
import { householdState, type HomeTarget, type HouseholdTask } from '../domain/householdState'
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
  /** The app's selected month. Home shows the now month instead (audit 9, §2.2), so it's only here for the app's links. */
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
  // Go through them (W12): a waiting group's rows over Home, so it ends back here.
  const [going, setGoing] = useState<GoThrough | null>(null)
  const { show: showToast, toast } = useToast()
  const onOpen = (target: HomeTarget, task?: HouseholdTask) => {
    if (target.view === 'renewal') setRenewal({ itemId: target.itemId, date: target.date })
    // Your own questions open the Your questions page; anyone else's go through over Home.
    else if (target.view === 'go-through' && task?.kind === 'questions' && target.on.kind === 'person' && target.on.personId === person) onOpenElsewhere(sectionTarget(task, state.month) as AppTarget)
    else if (target.view === 'go-through') { const group = transactionsWaiting(document).find(row => row.key === waitingKey(target.on)); if (group) setGoing(startGoThrough(group)) }
    // A task lands on the step it names (sections plan §2.6, K12); a row on its own place.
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
  /** On your own device, your next payday step (§1.3): what to copy (the difference, if it changed since ticked). */
  const stepPence = (month: string, key: string, amountPence: number, ticks = document.ticks?.[month]) => {
    const status = stepStatus(ticks, key, amountPence)
    return status.state === 'changed' ? status.differencePence : amountPence
  }
  const copyStep = (task: HouseholdTask) => {
    if (!task.step) return
    const pence = stepPence(task.step.month, task.step.key, task.step.amountPence)
    void copy(pence, false)
    showToast(`${pounds(pence)} copied`)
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
    void copy(nextPence, false)
    const nextName = next.kind === 'fund' ? `Send to ${naming.nameAccount(next.accountId)}` : `Move to your ${naming.nameDestination({ kind: 'pot', potId: next.potId! }).split(' · ')[0]}`
    showToast(`${done}: ticked. ${pounds(nextPence)} copied for ${nextName}`, undo)
  }
  const names = shortAccountLabels(document.budget.accounts, document.household.adults)
  const naming = { nameDestination: destinationNamer(document), nameAccount: (id: string) => names.get(id) ?? 'Account' }
  // Whose Home this is (D3): this device's person, from Payday's switch or Settings › On this device; unset is Both.
  const person = devicePerson(useStoredTransferPerson(), document.household.adults.map(adult => adult.id))
  const state = householdState(document, today, person, naming)
  // The now month (§2.2): the next month once its payday is all ticked, so "December" shows on 30 Nov once funded.
  const name = monthName(state.month)
  const nameOf = (personId: string) => document.household.adults.find(adult => adult.id === personId)?.name ?? 'Someone'
  return <div className="page-frame page-frame--reading home-page">
    <PageHeader titleText="Home" titlePrefix="Home, " title={name} context={longDate(today)}/>
    <HomeStatus state={state} person={person} nameOf={nameOf} onOpen={onOpen} onSamePrice={samePrice} onCopyStep={copyStep} onSentStep={sentStep}
      onNext={() => { const next = state.upcoming[0]; if (next) onOpen(next.target, next) }}/>
    {state.spending && <HomeSpending spending={state.spending} onOpenPot={potId => onOpen({ view: 'month', month: state.spending!.month, potId })}
      onUpload={() => onOpen({ view: 'spending', section: 'sort', bringIn: true })} onSetOwner={() => onOpen({ view: 'settings', section: 'accounts' })}/>}
    {toast}
    {going && <GoThroughSheet document={document} setDocument={setDocument} start={going} today={today} onEnd={text => { setGoing(null); if (text) showToast(text) }}/>}
    {renewal && <RenewalSheet document={document} setDocument={setDocument} itemId={renewal.itemId} date={renewal.date} today={today} onClose={() => setRenewal(undefined)}
      onAnswered={(text, undo) => { setRenewal(undefined); answered(text, undo) }}
      onEditItem={(itemId, itemMonth) => { setRenewal(undefined); onOpenElsewhere({ view: 'plan', editItemId: itemId, month: itemMonth ?? state.month }) }}/>}
  </div>
}
