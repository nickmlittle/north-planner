import { useState, type Dispatch, type SetStateAction } from 'react'
import { longDayDate } from '../formatting/date'
import { PageHeader } from '../components/ui'
import { useToast } from '../components/ui/useToast'
import type { BudgetDocument } from '../domain/budgetDocument'
import { localDate } from '../domain/cardTracker'
import { transactionsWaiting, waitingKey } from '../domain/cardSorting'
import { startGoThrough, type GoThrough } from '../domain/goThrough'
import { monthFunded, householdState, type HomeTarget, type HouseholdTask } from '../domain/householdState'
import { fromHomeTarget, sectionTarget } from '../domain/sectionsModel'
import type { AppTarget } from '../state/targets'
import { resolveBudget } from '../domain/monthlyBudget'
import { answerRenewal, undoRenewalAnswer } from '../domain/recurringBills'
import { formatMonth } from '../formatting/month'
import { shortAccountLabels } from './budgetLabels'
import { destinationNamer } from './cardLabels'
import { GoThroughSheet } from './GoThroughSheet'
import { RenewalSheet } from './RenewalSheet'
import { pounds, spendingBasis } from './spendingFormat'
import { devicePerson, useStoredTransferPerson } from '../state/transferPerson'
import { monthPaydayPlans } from '../domain/monthStages'
import { nextStep, paydaySteps, restoreStepTick, setStepTick, stepStatus } from '../domain/transferTicks'
import { useStepCopy } from '../components/ui'
import { PANEL_SLOT_ID } from '../components/ui/Sheet'
import { useSidePanel } from '../components/ui/useSidePanel'
import { HomePayday } from './HomePayday'
import { HomeSpending } from './HomeSpending'
import { HomeStatus } from './HomeStatus'
import { potDetail } from '../domain/potDetail'
import { PotSheet } from './PotSheet'
import './Home.css'
import { useSharedEditing } from '../state/sharedEditing'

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
  /** The pot opened over Home, when the app keeps it in the link. Without it Home keeps it itself. */
  potId?: string | null
  onPotChange?: (potId: string | null) => void
}

const monthName = (month: string) => formatMonth(month).split(' ')[0]!

/**
 * Home: payday while it has steps, the household and personal pictures, then Things to do, all from `householdState`.
 * From 1,180px wide Things to do is a side panel.
 */
export function Home({ document, setDocument, onOpen: onOpenElsewhere, today = localDate(), potId: linkedPot, onPotChange }: Props) {
  const [ownPot, setOwnPot] = useState<string | null>(null)
  const openPotId = onPotChange ? linkedPot ?? null : ownPot
  const setPot = onPotChange ?? setOwnPot
  const panel = useSidePanel()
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
  const signedIn = useSharedEditing()?.adultId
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
    setDocument(current => setStepTick(current, stepMonth, key, amountPence, new Date(), signedIn ?? personId))
    const undo = { label: 'Undo', onClick: () => setDocument(current => restoreStepTick(current, stepMonth, key, before)) }
    const after = { ...document.ticks?.[stepMonth], [key]: { amountPence, at: '' } }
    const next = nextStep(paydaySteps(monthPaydayPlans(document, stepMonth).plans), after, { after: key, personId })
    // The toast names the step without its amount: "Send to Monzo Joint: ticked".
    const done = task.title.replace(` ${pounds(amountPence)}`, '')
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
  // A link can name a pot that's gone or has no card (the Amex pot): it opens nothing.
  const shownPot = !!openPotId && !!potDetail(document, openPotId, today, state.month)
  // The now month: the next month once its payday is all ticked, so "December" shows on 30 Nov once funded.
  const name = monthName(state.month)
  const nameOf = (personId: string) => document.household.adults.find(adult => adult.id === personId)?.name ?? 'Someone'
  const isPayday = (task: HouseholdTask) => task.kind === 'send' || task.kind === 'joint-moves'
  const paydayTasks = state.tasks.filter(isPayday)
  const paydayMonths = [...new Set(paydayTasks.flatMap(task => task.target.view === 'payday' ? [task.target.month] : []))]
  const paydayFor = (month: string) => paydayTasks.filter(task => task.target.view === 'payday' && task.target.month === month)
  // A plan that doesn't fit is said once, in the Household plan, so its task isn't repeated here.
  const saidAbove = (task: HouseholdTask) => task.kind === 'make-fit' && !state.plan.fits && task.target.view === 'plan' && task.target.month === state.plan.month
  // While spending is missing, the upload that brings it in comes first.
  const routine = state.tasks.filter(task => !isPayday(task) && !saidAbove(task)).sort((a, b) => Number(b.kind === 'upload') - Number(a.kind === 'upload'))
  const receipt = !paydayMonths.includes(state.month) && monthFunded(document, state.month)
    && Object.values(document.ticks?.[state.month] ?? {}).some(tick => localDate(new Date(tick.at)) === today)
  const fresh = state.spending?.fresh
  const basis = fresh && spendingBasis(fresh.through)
  return <div className="page-frame page-frame--reading home-page north-foundation">
    <PageHeader titleText="Home" titlePrefix="Home, " title={name} date={longDayDate(today)} basis={basis}/>
    <div className="home-grid">
      <div className="pictures">
        {[...paydayMonths, ...receipt ? [state.month] : []].map(payMonth => <HomePayday key={payMonth} month={payMonth} tasks={paydayFor(payMonth)} person={person} today={today} nameOf={nameOf} onOpen={onOpen}
          copyPence={task => task.step ? stepPence(task.step.month, task.step.key, task.step.amountPence) : 0} onCopy={task => void copyStep(task)} onSent={sentStep}/>)}
        <HomeSpending state={state} document={document} person={person} today={today} onOpen={onOpen} onOpenPot={setPot}/>
      </div>
      {/* From 1,180px an open pot takes the panel column, and the page beside it stays usable. */}
      {shownPot && panel ? <aside id={PANEL_SLOT_ID} className="tasks" aria-label="Pot"/> : (routine.length > 0 || state.status.upToDate) && <HomeStatus state={{ tasks: routine, status: state.status }} person={person} today={today} nameOf={nameOf} onOpen={onOpen} onSamePrice={samePrice}
        onNext={() => { const next = state.upcoming[0]; if (next) onOpen(next.target, next) }}/>}
    </div>
    {toast}
    {shownPot && openPotId && <PotSheet key={openPotId} document={document} setDocument={setDocument} potId={openPotId} month={state.month} today={today}
      staleThrough={state.spending?.fresh.stale ? state.spending.fresh.through : undefined} onClose={() => setPot(null)}
      onTransactions={() => onOpen({ view: 'month', month: state.month, potId: openPotId })} onCheck={() => onOpenElsewhere({ flow: 'check', pot: openPotId })}
      onToast={(text, undo) => showToast(text, { label: 'Undo', onClick: undo })}/>}
    {going && <GoThroughSheet document={document} setDocument={setDocument} start={going} today={today} onEnd={text => { setGoing(null); if (text) showToast(text) }}/>}
    {renewal && <RenewalSheet document={document} setDocument={setDocument} itemId={renewal.itemId} date={renewal.date} today={today} onClose={() => setRenewal(undefined)}
      onAnswered={(text, undo) => { setRenewal(undefined); answered(text, undo) }}
      onEditItem={(itemId, itemMonth) => { setRenewal(undefined); onOpenElsewhere({ view: 'plan', editItemId: itemId, month: itemMonth ?? state.month }) }}/>}
  </div>
}
