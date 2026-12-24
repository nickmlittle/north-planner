import { useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { bankMakesStep, isStaleStep, movedApart } from '../domain/bankMakes'
import { isFromBank } from '../domain/bankRecords'
import type { BudgetDocument } from '../domain/budgetDocument'
import { payState } from '../domain/payConfirmation'
import { alreadyCovered, copyPenceOf, stepGroups, stepOpen, stepState, toMake, type StepGroup } from '../domain/paydayFlow'
import type { PaydayPerson, PaydayStepLine } from '../domain/sectionsModel'
import { endingOf, leaveSteps, tickShown, transfersEnd, undoSteps } from '../domain/transfersRun'
import { setStepTick, type StepTick } from '../domain/transferTicks'
import { MoveStep, useStepCopy } from '../components/ui'
import { useToast } from '../components/ui/useToast'
import { list } from '../formatting/list'
import { timeWhen } from '../formatting/time'
import { usePaydayCheck } from '../state/useBankCheck'
import { useSharedEditing } from '../state/sharedEditing'
import { movedText, partMovedText, stepsLine } from './bankText'
import { shortAccountLabels } from './budgetLabels'
import { copyText } from './copyHint'
import { MonthEnd } from './MonthEnd'
import { focusStep, startAtTop, useHeldHeading, useOnePress, useParkedFocus, useScreenChange } from './onePress'
import { endFrame, movePence } from './paydayText'
import { CHANGED_SINCE } from './placing'
import { plural, pounds, sentAllLabel } from './spendingFormat'
import { TransfersFrame } from './TransfersFrame'
import { useHeldMonth } from './useHeldMoves'

/** One press: its stamp, the moves it recorded, and what each replaced. */
type Recorded = { at: string; ticked: string[]; before: Record<string, StepTick> }

/** "your £2,215.45 and £704.75, and Ben’s £1,552.27 and £784.48": the sends still waited for, each person named once. */
function waitsWords(people: readonly PaydayPerson[], waitingOn: ReadonlySet<string>, whose: (personId: string) => string) {
  const waits = people.map(({ person, steps }) => ({ person, amounts: steps.filter(step => waitingOn.has(step.id)).map(step => pounds(step.amount)) })).filter(row => row.amounts.length)
  const parts = waits.map(({ person, amounts }) => `${whose(person)} ${list(amounts)}`)
  // A comma keeps one person's amounts apart from the next's.
  const words = parts.length > 1 && waits.some(row => row.amounts.length > 1) ? `${parts.slice(0, -1).join(', ')}, and ${parts.at(-1)}` : list(parts)
  return `${words} ${waits.length === 1 && waits[0]!.amounts.length === 1 ? 'is' : 'are'} sent`
}

/** What the moves are ready after, or where the money goes and who can make them. */
function lineText(document: BudgetDocument, month: string, today: string, viewer: string, groups: readonly StepGroup[], people: readonly PaydayPerson[], label: (accountId: string) => string) {
  if (!groups.length) return undefined
  const { adults } = document.household
  const whose = (personId: string) => personId === viewer ? 'your' : `${adults.find(adult => adult.id === personId)?.name ?? 'Person'}’s`
  const left = groups.map(group => ({ ...group, steps: group.steps.filter(toMake) })).filter(group => group.steps.length)
  const waiting = left.filter(group => group.steps.some(step => step.waitingOn?.length))
  if (waiting.length) {
    const after = `ready once ${waitsWords(people, new Set(waiting.flatMap(group => group.steps.flatMap(step => step.waitingOn ?? []))), whose)}`
    // The others can be made now, so only those that wait are named.
    return waiting.length === left.length ? `R${after.slice(1)}` : `${list(waiting.map(group => label(group.accountId)))} ${waiting.length === 1 ? 'is' : 'are'} ${after}`
  }
  const where = `Out of ${groups.length > 1 ? 'your joint accounts' : label(groups[0]!.accountId)}, into each pot.`
  if (adults.length < 2) return where
  const two = adults.length === 2
  // Said only when it's true: someone may have no pay to confirm, or take theirs back while this is open.
  if (!adults.every(adult => payState(document, month, adult.id, today) === 'confirmed')) return left.length ? `${where} ${two ? 'Either' : 'Any'} of you can make these.` : where
  return `${where} ${list(adults.filter(adult => adult.id !== viewer).map(adult => whose(adult.id)))} pay and yours are ${two ? 'both' : 'all'} in${left.length ? `, so ${two ? 'either' : 'any'} of you can make these` : ''}.`
}

/**
 * The joint pot moves, as a list either of you can tick, perhaps both at once. A press records only what was on screen
 * when it was made, against the latest document, so it never replaces or removes a tick that has just arrived. Once
 * they're all made, how the month ends takes the list's place.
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
  const check = usePaydayCheck(document, today, { asks: true }), moved = check.moved(month)
  const { copy } = useStepCopy()
  const { show: showToast, hide: hideToast, toast } = useToast()
  // The day it opened decides what's in the list; words use `today`.
  const [opened] = useState(today)
  const { state, hold } = useHeldMonth(document, month, opened)
  const { people, joint: { steps } } = state
  hold(steps.map(step => step.id))
  // Beside its Copy until another, and only while that's still the amount to send.
  const [copied, setCopied] = useState<{ id: string; pence: number; worked: boolean }>()
  /** What this visit recorded, by move, so Undo puts back an earlier, smaller move. */
  const recorded = useRef(new Map<string, Recorded>())
  /** The moves the toast is about. */
  const toasted = useRef<string[]>([])
  const groups = stepGroups(steps)
  const { guard, record, own } = useOnePress(groups.flatMap(group => group.steps).map(step => ({ id: step.id, state: stepState(step) })))
  useParkedFocus()
  const end = transfersEnd(document, month, viewer, opened, state)
  const ending = endingOf(end)
  const settled = useScreenChange(ending ?? 'list')
  useHeldHeading(!ending)

  const labels = shortAccountLabels(document.budget.accounts, document.household.adults)
  const label = (accountId: string) => labels.get(accountId) ?? 'Account'
  const potName = (step: PaydayStepLine) => document.budget.pots.find(pot => pot.id === step.to)?.name ?? 'Pot'
  const byBank = (step: PaydayStepLine) => bankMakesStep(document, step), linked = steps.some(byBank)
  const isPlanOnly = (step: PaydayStepLine) => stepOpen(step) && isStaleStep(document, step, check.stale)
  // A lone one of yours to tick, among the bank's, has its own Sent it.
  const byHand = steps.filter(step => toMake(step) && !byBank(step)), toSend = linked && byHand.length < 2 ? [] : byHand
  const made = steps.filter(step => !stepOpen(step)).length
  const next = steps.findIndex(stepOpen)
  const last = ending && endFrame(ending, month, steps.length)
  const count = last?.count ?? `Joint pot moves · ${made} of ${steps.length}`
  // What the last press did. A change from elsewhere moves the count, and that's the news then.
  const [said, setSaid] = useState<{ text: string; count: string }>()
  if (said && said.count !== count) setSaid(undefined)
  const latest = useRef({ count, ending, steps })
  useLayoutEffect(() => { latest.current = { count, ending, steps } })
  const say = (text: string) => setSaid({ text, count: latest.current.count })
  /** What a move is called on its row and in what's said of it. One already part made asks for the rest. */
  const textOf = (step: PaydayStepLine) => isPlanOnly(step) ? `${pounds(step.amount)} to ${potName(step)}` : `${alreadyCovered(step) ? 'Already moved ' : ''}${pounds(movedApart(document, step, moved)?.pence ?? movePence(step))}${toMake(step) && step.changedFrom !== undefined ? ' more' : ''} to ${potName(step)}`

  /** Records these, and says which it did: none if someone else's tick got there first, or nothing could be saved. */
  const send = (shown: readonly PaydayStepLine[], tick = tickShown) => {
    const now = new Date()
    const press: Recorded = { at: now.toISOString(), ticked: [], before: {} }
    const row = record(() => setDocument(current => {
      const { document: ticked, ...made } = tick(current, month, shown, now, signedIn ?? viewer)
      Object.assign(press, made)
      return ticked
    }))
    for (const id of press.ticked) recorded.current.set(id, press)
    return { press, row }
  }
  // Sent it and Undo swap places, so focus follows to the one that's there now.
  const sendOne = (step: PaydayStepLine) => {
    const { press, row } = send([step])
    focusStep(row)
    if (!press.ticked.length) return
    // Its row can have gone, or asks for the rest when the plan changed while it was open: either way its Undo isn't there.
    if (!latest.current.ending && latest.current.steps.some(row => row.id === step.id && !stepOpen(row))) return say(`${textOf(step)}: done`)
    offerUndo(press, `${pounds(movePence(step))} ${alreadyCovered(step) ? 'already moved' : 'sent'}`)
  }
  /** Leaves a move at what the bank shows: the step is done at the plan's amount, and no money is recorded. */
  const leave = (step: PaydayStepLine) => {
    const { press, row } = send([step], leaveSteps)
    focusStep(row)
    if (press.ticked.length) offerUndo(press, `Left at ${pounds(step.changedFrom!)}`)
  }
  const undo = (step: PaydayStepLine) => {
    const at = step.ticked!.at, press = recorded.current.get(step.id)
    let undone = false
    focusStep(record(() => setDocument(current => {
      undone = current.ticks?.[month]?.[step.id]?.at === at
      return !undone ? current : press?.at === at ? undoSteps(current, month, [step.id], at, press.before) : setStepTick(current, month, step.id, null)
    })))
    if (undone) say(`${textOf(step)}: back to do. No money was moved.`)
    if (toasted.current.includes(step.id)) hideToast()
  }
  const undoAll = (press: Recorded) => {
    let undone = 0
    record(() => setDocument(current => {
      undone = press.ticked.filter(id => current.ticks?.[month]?.[id]?.at === press.at).length
      return undoSteps(current, month, press.ticked, press.at, press.before)
    }))
    if (undone) say(`${plural(undone, 'move')}: back to do. No money was moved.`)
    else showToast(CHANGED_SINCE)
    startAtTop()
  }
  const offerUndo = (press: Recorded, text: string) => {
    toasted.current = press.ticked
    showToast(text, { label: 'Undo', onClick: () => undoAll(press) })
    // The toast is read out, so the status line isn't.
    say('')
  }
  const sendAll = () => {
    const { press } = send(toSend)
    startAtTop()
    if (press.ticked.length) offerUndo(press, `${plural(press.ticked.length, 'move')} sent`)
  }
  const copyAmount = async (step: PaydayStepLine) => {
    const pence = copyPenceOf(step)
    const worked = await copy(pence, false)
    own(() => setCopied({ id: step.id, pence, worked }))
    say(worked ? `${pounds(pence)} copied` : `Couldn’t copy ${pounds(pence)}. Type ${copyText(pence)} in your banking app.`)
  }

  /** "Sent 09:41", or who made it when that wasn't you. */
  const stateText = (step: PaydayStepLine) => {
    const { ticked } = step, apart = movedApart(document, step, moved)
    if (!ticked) return undefined
    if (apart || isFromBank(ticked)) return movedText(timeWhen(apart?.at ?? ticked.at, today), step, apart)
    const other = ticked.by === viewer ? undefined : document.household.adults.find(adult => adult.id === ticked.by)?.name
    const when = timeWhen(ticked.at, today)
    return ticked.confirmedLater ? `Confirmed later · ${other ? `${other} · ` : ''}${when}` : other ? `Made by ${other}` : `Sent ${when}`
  }
  const row = (step: PaydayStepLine) => {
    const covered = alreadyCovered(step), pence = copyPenceOf(step), part = byBank(step) && toMake(step) && step.changedFrom !== undefined
    return <MoveStep key={step.id} stepId={step.id} text={textOf(step)}
      notes={[covered ? `${pounds(pence)} less is needed now` : part ? partMovedText(step) : step.changedFrom !== undefined ? `Changed, ${pounds(step.changedFrom)} already moved` : undefined]}
      copyPence={pence} done={!stepOpen(step)} state={stateText(step)} early={!covered && !!step.waitingOn?.length} covered={covered}
      copied={copied?.id === step.id && copied.pence === pence && (copied.worked || 'failed')} onCopy={() => void copyAmount(step)}
      planOnly={isPlanOnly(step)} onSent={byBank(step) && !covered ? undefined : () => sendOne(step)} onUndo={step.ticked && isFromBank(step.ticked) ? undefined : () => undo(step)}
      leave={part ? `Leave it at ${pounds(step.changedFrom!)}` : undefined} onLeave={() => leave(step)}/>
  }

  // The heading says how it ended, and has the focus, so the status line doesn't.
  if (ending && last) return <TransfersFrame {...last} ended onClose={onClose} guard={guard} said="" toast={toast}>
    <MonthEnd document={document} month={month} today={today} viewer={viewer} ending={ending} end={end} onHome={() => { if (settled()) onClose() }}/>
  </TransfersFrame>
  const lede = lineText(document, month, today, viewer, groups, people, label), ticks = stepsLine(document, steps, check)
  const line = lede && ticks ? `${lede}${lede.endsWith('.') ? '' : '.'} ${ticks}` : lede ?? ticks
  return <TransfersFrame count={count} segments={steps.map((step, index) => !stepOpen(step) ? 'done' : index === next ? 'now' : 'todo')} ended onClose={onClose} guard={guard} said={said?.text} toast={toast}>
    <div>
      <h1 tabIndex={-1}>Joint pot moves</h1>
      {line && <p className="funnel-lede">{line}</p>}
    </div>
    {groups.length > 1 ? <div className="funnel-list card">{groups.map(group => [
      <h2 key={group.key} className="pot-group" id={`joint-${group.key}`}>{label(group.accountId)}</h2>,
      <ul key={`${group.key}-moves`} aria-labelledby={`joint-${group.key}`}>{group.steps.map(row)}</ul>,
    ])}</div> : steps.length > 0 && <ul className="funnel-list card">{steps.map(row)}</ul>}
    <div className="funnel-actions">
      <button type="button" className="button button--primary" onClick={toSend.length ? sendAll : onClose}>{toSend.length ? sentAllLabel(toSend.length, linked ? toSend.length : made + toSend.length) : 'Back to Home'}</button>
    </div>
  </TransfersFrame>
}
