import { useRef, useState, type Dispatch, type SetStateAction } from 'react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { payState } from '../domain/payConfirmation'
import { copyPenceOf, stepGroups, stepOpen } from '../domain/paydayFlow'
import { paydayMonth, type PaydayPerson, type PaydayStepLine } from '../domain/sectionsModel'
import { alreadyCovered, tickShown, undoSteps } from '../domain/transfersRun'
import { setStepTick, type StepTick } from '../domain/transferTicks'
import { MoveStep, useStepCopy } from '../components/ui'
import { useToast } from '../components/ui/useToast'
import { list } from '../formatting/list'
import { useSharedEditing } from '../state/sharedEditing'
import { shortAccountLabels } from './budgetLabels'
import { copyText } from './copyHint'
import { startAtTop, useOnePress, useParkedFocus } from './onePress'
import { movePence, waitsText, whenOf } from './paydayText'
import { plural, pounds, sentAllLabel } from './spendingFormat'
import { TransfersFrame } from './TransfersFrame'

/** One press: its stamp, the moves it recorded, and what each replaced. */
type Recorded = { at: string; ticked: string[]; before: Record<string, StepTick> }

/** What the moves are ready after, or where the money goes and who can make them. */
function lineText(document: BudgetDocument, month: string, today: string, viewer: string, toSend: readonly PaydayStepLine[], people: readonly PaydayPerson[], accounts: number) {
  const { adults } = document.household
  const waitingOn = [...new Set(toSend.flatMap(step => step.waitingOn ?? []))]
  const waits = waitsText({ waitingOn }, people, personId => personId === viewer ? 'your' : `${adults.find(adult => adult.id === personId)?.name ?? 'Person'}’s`)
  if (waits.length) return `Ready once ${list(waits)} ${waits.length === 1 ? 'is' : 'are'} sent`
  const where = `Out of ${accounts > 1 ? 'your joint accounts' : 'Joint'}, into each pot.`
  if (adults.length < 2) return where
  const others = adults.filter(adult => adult.id !== viewer)
  const either = adults.length === 2 ? 'either' : 'any'
  // Said only when it's true: someone may have no pay to confirm, or take theirs back while this is open.
  return adults.every(adult => payState(document, month, adult.id, today) === 'confirmed')
    ? `${where} ${others.map(adult => `${adult.name}’s`).join(', ')} pay and yours are ${adults.length === 2 ? 'both' : 'all'} in, so ${either} of you can make these.`
    : `${where} ${either === 'either' ? 'Either' : 'Any'} of you can make these.`
}

/**
 * The joint pot moves, as a list either of you can tick, perhaps both at once. A press records only what was on screen
 * when it was made, against the latest document, so it never replaces or removes a tick that has just arrived.
 */
export function JointMoves({ document, setDocument, month, today, viewer, onClose }: {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  month: string
  today: string
  viewer: string
  onClose: () => void
}) {
  const signedIn = useSharedEditing()?.adultId
  const { copy } = useStepCopy()
  const { show: showToast, hide: hideToast, toast } = useToast()
  // The day it opened decides what's in the list; words use `today`.
  const [opened] = useState(today)
  const { people, joint: { steps } } = paydayMonth(document, month, opened)
  // Beside its Copy until another, and only while that's still the amount to send.
  const [copied, setCopied] = useState<{ id: string; pence: number; worked: boolean }>()
  /** What this visit recorded, by move, so Undo puts back an earlier, smaller move. */
  const recorded = useRef(new Map<string, Recorded>())
  /** The moves the toast is about. */
  const toasted = useRef<string[]>([])
  const { onClickCapture, record } = useOnePress(steps.map(step => [step.id, stepOpen(step), step.amount, step.changedFrom].join(':')).join())
  useParkedFocus()

  const groups = stepGroups(steps)
  const labels = shortAccountLabels(document.budget.accounts, document.household.adults)
  const potName = (step: PaydayStepLine) => document.budget.pots.find(pot => pot.id === step.to)?.name ?? 'Pot'
  const toSend = steps.filter(step => stepOpen(step) && !alreadyCovered(step))
  const next = steps.findIndex(stepOpen)
  const count = `Joint pot moves · ${steps.filter(step => !stepOpen(step)).length} of ${steps.length}`

  /** Records these, and says which it did: none if someone else's tick got there first, or nothing could be saved. */
  const send = (shown: readonly PaydayStepLine[]) => {
    const now = new Date()
    const press: Recorded = { at: now.toISOString(), ticked: [], before: {} }
    const row = record(() => setDocument(current => {
      const { document: ticked, ...made } = tickShown(current, month, shown, now, signedIn ?? viewer)
      Object.assign(press, made)
      return ticked
    }))
    for (const id of press.ticked) recorded.current.set(id, press)
    return { press, row }
  }
  // Sent it and Undo swap places, so focus follows to the one that's there now.
  const focusRow = (row: Element | undefined) => row?.querySelector<HTMLElement>('.step__sent, .step__undo')?.focus({ preventScroll: true })
  const undo = (step: PaydayStepLine) => {
    const at = step.ticked!.at, press = recorded.current.get(step.id)
    focusRow(record(() => setDocument(current => current.ticks?.[month]?.[step.id]?.at !== at ? current
      : press?.at === at ? undoSteps(current, month, [step.id], at, press.before) : setStepTick(current, month, step.id, null))))
    if (toasted.current.includes(step.id)) hideToast()
  }
  const sendAll = () => {
    const { press } = send(toSend)
    startAtTop()
    if (!press.ticked.length) return
    toasted.current = press.ticked
    showToast(`${plural(press.ticked.length, 'move')} sent`, { label: 'Undo', onClick: () => { record(() => setDocument(current => undoSteps(current, month, press.ticked, press.at, press.before))); startAtTop() } })
  }
  const copyAmount = async (step: PaydayStepLine) => {
    const pence = copyPenceOf(step)
    setCopied({ id: step.id, pence, worked: await copy(pence, false) })
  }

  /** "Sent 09:41", or who made it when that wasn't you. */
  const stateText = ({ ticked }: PaydayStepLine) => {
    if (!ticked) return undefined
    const other = ticked.by === viewer ? undefined : document.household.adults.find(adult => adult.id === ticked.by)?.name
    const when = whenOf(ticked.at, today)
    return ticked.confirmedLater ? `Confirmed later · ${other ? `${other} · ` : ''}${when}` : other ? `Made by ${other}` : `Sent ${when}`
  }
  const row = (step: PaydayStepLine) => {
    const covered = alreadyCovered(step), pence = copyPenceOf(step)
    return <MoveStep key={step.id} text={`${covered ? 'Already moved ' : ''}${pounds(movePence(step))} to ${potName(step)}`}
      notes={[covered ? `${pounds(pence)} less is needed now` : step.changedFrom !== undefined ? `Changed, ${pounds(step.changedFrom)} already moved` : undefined]}
      copyPence={pence} done={!stepOpen(step)} state={stateText(step)} early={!covered && !!step.waitingOn?.length} covered={covered}
      copied={copied?.id === step.id && copied.pence === pence && (copied.worked || 'failed')} onCopy={() => void copyAmount(step)}
      onSent={() => focusRow(send([step]).row)} onUndo={() => undo(step)}/>
  }

  return <TransfersFrame count={count} segments={steps.map((step, index) => !stepOpen(step) ? 'done' : index === next ? 'now' : 'todo')} ended onClose={onClose} onClickCapture={onClickCapture} toast={toast}>
    <div>
      <h1 tabIndex={-1}>Joint pot moves</h1>
      <p className="funnel-lede">{lineText(document, month, today, viewer, toSend, people, groups.length)}</p>
    </div>
    <p className="visually-hidden" role="status">{copied && (copied.worked ? `${pounds(copied.pence)} copied` : `Couldn’t copy ${pounds(copied.pence)}. Type ${copyText(copied.pence)} in your banking app.`)}</p>
    {groups.length > 1 ? <div className="funnel-list card">{groups.map(group => [
      <h2 key={group.key} className="pot-group" id={`joint-${group.key}`}>{labels.get(group.accountId) ?? 'Account'}</h2>,
      <ul key={`${group.key}-moves`} aria-labelledby={`joint-${group.key}`}>{group.steps.map(row)}</ul>,
    ])}</div> : steps.length > 0 && <ul className="funnel-list card">{steps.map(row)}</ul>}
    <div className="funnel-actions">
      <button type="button" className="button button--primary" onClick={toSend.length ? sendAll : onClose}>{toSend.length ? sentAllLabel(toSend.length, steps.length) : 'Back to Home'}</button>
    </div>
  </TransfersFrame>
}
