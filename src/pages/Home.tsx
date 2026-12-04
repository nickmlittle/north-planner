import { ChevronRight } from 'lucide-react'
import { useState, type Dispatch, type SetStateAction } from 'react'
import { EmptyState, ListRow, PageHeader, useMobilePresentation } from '../components/ui'
import { Sheet } from '../components/ui/Sheet'
import { useToast } from '../components/ui/useToast'
import type { BudgetDocument } from '../domain/budgetDocument'
import { localDate } from '../domain/cardTracker'
import { transactionsWaiting, waitingKey } from '../domain/cardSorting'
import { startGoThrough, type GoThrough } from '../domain/goThrough'
import { comingUp as comingUpRows, type Upcoming } from '../domain/comingUp'
import { householdState, type HomeTarget, type HouseholdTask } from '../domain/householdState'
import { fromHomeTarget, sectionTarget } from '../domain/sectionsModel'
import type { AppTarget } from '../state/targets'
import { resolveBudget } from '../domain/monthlyBudget'
import { answerRenewal, undoRenewalAnswer } from '../domain/recurringBills'
import { weekday } from '../formatting/date'
import { formatMonth } from '../formatting/month'
import { shortAccountLabels } from './budgetLabels'
import { destinationNamer } from './cardLabels'
import { GoThroughSheet } from './GoThroughSheet'
import { RenewalSheet } from './RenewalSheet'
import { HomeRows } from './HomeRows'
import { pounds } from './spendingFormat'
import { devicePerson, useStoredTransferPerson } from '../state/transferPerson'
import { monthPaydayPlans } from '../domain/monthStages'
import { confirmStepsLater, nextStep, paydaySteps, restoreStepTick, restoreStepTicks, setStepTick, stepStatus } from '../domain/transferTicks'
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
  /** Every row and figure opens somewhere: Plan, Month (a pot, Close), Spending (a statement, To sort) or Settings. */
  onOpen: (target: AppTarget) => void
  /** Today; tests pass a fixed one. */
  today?: string
}

const monthName = (month: string) => formatMonth(month).split(' ')[0]!
/** "Wednesday 11 November". */
const longDate = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })

/** Coming up (audit 9, D8): its own sheet from the header. The next 45 days by date. */
function ComingUpSheet({ comingUp, onOpen, onClose }: { comingUp: Upcoming[]; onOpen: (target: HomeTarget) => void; onClose: () => void }) {
  return <Sheet title="Coming up" size="lg" onClose={onClose} dismissOnScrim>
    <div className="home-sheet">
      {comingUp.length ? <ul className="home-list home-coming" aria-label="Coming up">{comingUp.map(row => <li key={row.key}>
        <ListRow icon={<span className="home-date"><span>{weekday(row.date)}</span> {Number(row.date.slice(8))}</span>} title={row.title} meta={row.meta} chevron={!!row.target} {...row.target ? { onOpen: () => onOpen(row.target!) } : {}}/>
      </li>)}</ul> : <EmptyState title="Nothing in the next 45 days"/>}
    </div>
  </Sheet>
}

/**
 * Home (audit 9): the household's status and its tasks, then Spending, then the Plan, Payday and Amex rows, all from
 * `householdState`. Coming up is its own sheet from the header.
 */
export function Home({ document, setDocument, onOpen: onOpenElsewhere, today = localDate() }: Props) {
  const [renewal, setRenewal] = useState<{ itemId: string; date: string }>()
  // Go through them (W12): a waiting group's rows over Home, so it ends back here.
  const [going, setGoing] = useState<GoThrough | null>(null)
  const { show: showToast, toast } = useToast()
  const onOpen = (target: HomeTarget, task?: HouseholdTask) => {
    if (target.view === 'renewal') setRenewal({ itemId: target.itemId, date: target.date })
    else if (target.view === 'go-through') { const group = transactionsWaiting(document).find(row => row.key === waitingKey(target.on)); if (group) setGoing(startGoThrough(group)) }
    // A task lands on the step it names (sections plan §2.6, K12); a row or Coming up's line on its own place.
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
  const [comingUpOpen, setComingUpOpen] = useState(false)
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
  /** "Did these go?" (C10): Both went ticks every open step as confirmed later, by this device's person (or the owner). */
  const confirmWent = (task: HouseholdTask) => {
    if (!task.went) return
    const { month: wentMonth, steps } = task.went
    const before = document.ticks?.[wentMonth]
    const by = person !== 'both' ? person : task.owner.kind === 'person' ? task.owner.personId : undefined
    setDocument(current => confirmStepsLater(current, wentMonth, steps, by))
    showToast(`${steps.length === 1 ? '1 step' : `${steps.length} steps`} confirmed for ${monthName(wentMonth)}`, { label: 'Undo', onClick: () => setDocument(current => restoreStepTicks(current, wentMonth, before, steps.map(step => step.key))) })
  }
  const names = shortAccountLabels(document.budget.accounts, document.household.adults)
  const naming = { nameDestination: destinationNamer(document), nameAccount: (id: string) => names.get(id) ?? 'Account' }
  // Whose Home this is (D3): this device's person, from Payday's switch or Settings › On this device; unset is Both.
  const person = devicePerson(useStoredTransferPerson(), document.household.adults.map(adult => adult.id))
  const state = householdState(document, today, person, naming)
  const comingUp = comingUpRows(document, today, naming.nameDestination)
  // The now month (§2.2): the next month once its payday is all ticked, so "December" shows on 30 Nov once funded.
  const name = monthName(state.month)
  const mobile = useMobilePresentation()
  const comingUpButton = <button type="button" className="text-button home-coming-up" onClick={() => setComingUpOpen(true)}>Coming up<ChevronRight aria-hidden="true"/></button>
  const nameOf = (personId: string) => document.household.adults.find(adult => adult.id === personId)?.name ?? 'Someone'
  return <div className="page-frame home-page">
    {/* Coming up: at the right on desktop; on phones under the date, clear of the header's search and account. */}
    <PageHeader titleText="Home" titlePrefix="Home, " title={name} context={mobile ? <><span>{longDate(today)}</span>{comingUpButton}</> : longDate(today)} {...mobile ? {} : { actions: comingUpButton }}/>
    <HomeStatus state={state} person={person} nameOf={nameOf} onOpen={onOpen} onSamePrice={samePrice} onCopyStep={copyStep} onSentStep={sentStep} onConfirmWent={confirmWent}/>
    {state.spending && <HomeSpending spending={state.spending} onOpenPot={potId => onOpen({ view: 'month', month: state.spending!.month, potId })} onOpenWent={went => onOpen({ view: 'month', month: went, summary: true })}/>}
    <HomeRows rows={state.rows} onOpen={onOpen}/>
    {toast}
    {comingUpOpen && <ComingUpSheet comingUp={comingUp} onClose={() => setComingUpOpen(false)} onOpen={target => { setComingUpOpen(false); onOpen(target) }}/>}
    {going && <GoThroughSheet document={document} setDocument={setDocument} start={going} today={today} onEnd={text => { setGoing(null); if (text) showToast(text) }}
      answering={going.scope.kind === 'group' && going.scope.on.kind === 'person' && going.scope.on.personId === person}/>}
    {renewal && <RenewalSheet document={document} setDocument={setDocument} itemId={renewal.itemId} date={renewal.date} today={today} onClose={() => setRenewal(undefined)}
      onAnswered={(text, undo) => { setRenewal(undefined); answered(text, undo) }}
      onEditItem={(itemId, itemMonth) => { setRenewal(undefined); onOpenElsewhere({ view: 'plan', editItemId: itemId, month: itemMonth ?? state.month }) }}/>}
  </div>
}
