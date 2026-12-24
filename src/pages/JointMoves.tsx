import { useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { bankMakesStep, isStaleStep } from '../domain/bankMakes'
import type { BudgetDocument } from '../domain/budgetDocument'
import { jointWaitingOn, whosePay } from '../domain/jointGate'
import { payState } from '../domain/payConfirmation'
import { alreadyCovered, copyPenceOf, stepGroups, stepOpen, stepState, toMake, type StepGroup } from '../domain/paydayFlow'
import { canBeNorths, waitsForSends } from '../domain/paydayMoves'
import { HOUSEHOLD } from '../domain/personTransfers'
import type { PaydayPerson, PaydayStepLine } from '../domain/sectionsModel'
import { endingOf, leaveSteps, tickLinked, tickShown, transfersEnd, undoSteps } from '../domain/transfersRun'
import { setStepTick, type StepTick } from '../domain/transferTicks'
import { useStepCopy } from '../components/ui'
import { useToast } from '../components/ui/useToast'
import { list } from '../formatting/list'
import { useBankCheck } from '../state/useBankCheck'
import { useSharedEditing } from '../state/sharedEditing'
import { stepsLine } from './bankText'
import { shortAccountLabels } from './budgetLabels'
import { copyText } from './copyHint'
import { MonthEnd } from './MonthEnd'
import { focusTick, spokenText, TICK_DONE, useListFocus, useListSettled } from './moveListWords'
import { PaydayByHand, PaydayExtraRows, PaydayPotRow, PaydayPress } from './NorthPaydayParts'
import { focusStep, startAtTop, useHeldHeading, useOnePress, useParkedFocus, useScreenChange } from './onePress'
import { endFrame, movePence, potMoveText, readyText, sendsText, yoursTitle } from './paydayText'
import { CHANGED_SINCE } from './placing'
import { plural, pounds, sentAllLabel } from './spendingFormat'
import { TransfersFrame } from './TransfersFrame'
import { useHeldMonth } from './useHeldMoves'
import { paydayMove, useMarksTicks, useMovesMoney, useNorthPayday } from './useNorthPayday'

/** One press: its stamp, the moves it recorded, and what each replaced. */
type Recorded = { at: string; ticked: string[]; before: Record<string, StepTick> }

/** "your £2,215.45 and £704.75, and Ben’s £1,552.27 and £784.48 are sent": the sends still waited for. */
function waitsWords(people: readonly PaydayPerson[], waitingOn: ReadonlySet<string>, whose: (personId: string) => string) {
  const waits = people.flatMap(({ person, steps }) => steps.filter(step => waitingOn.has(step.id)).map(step => ({ personId: person, pence: step.amount })))
  return `${sendsText(waits, whose)} ${waits.length === 1 ? 'is' : 'are'} sent`
}

/** What the moves are ready after, or where the money goes and who can make them. `north`: it makes them for the viewer. */
function lineText(document: BudgetDocument, month: string, today: string, viewer: string, groups: readonly StepGroup[], people: readonly PaydayPerson[], label: (accountId: string) => string, north: boolean) {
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
  const two = adults.length === 2, can = north ? 'North can move these for you' : `${two ? 'either' : 'any'} of you can make these`
  // Said only when it's true: someone may have no pay to confirm, or take theirs back while this is open.
  if (!adults.every(adult => payState(document, month, adult.id, today) === 'confirmed')) return left.length ? `${where} ${can.charAt(0).toUpperCase()}${can.slice(1)}.` : where
  return `${where} ${list(adults.filter(adult => adult.id !== viewer).map(adult => whose(adult.id)))} pay and yours are ${two ? 'both' : 'all'} in${left.length ? `, so ${can}` : ''}.`
}

/**
 * The joint pot moves, as a list either of you can tick, perhaps both at once. A press records only what was on screen
 * when it was made, against the latest document, so it never replaces or removes a tick that has just arrived. Once
 * they're all made, how the month ends takes the list's place. With moving money on, North makes the ones into linked pots
 * (`useNorthPayday`), and the rest follow in a part of their own.
 */
export function JointMoves({ document, setDocument, month, today, viewer, onClose, onSettings }: {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  month: string
  today: string
  viewer: string
  onClose: () => void
  /** Settings, where moving money is turned on. */
  onSettings?: () => void
}) {
  const signedIn = useSharedEditing()?.adultId
  const check = useBankCheck(document, today, { asks: true })
  const { copy } = useStepCopy()
  const { show: showToast, hide: hideToast, toast } = useToast()
  // The day it opened decides what's in the list; words use `today`.
  const [opened] = useState(today)
  const on = useMovesMoney(), marks = useMarksTicks(), { state, hold } = useHeldMonth(document, month, opened, step => on && canBeNorths(document, step))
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
  const byBank = (step: PaydayStepLine) => bankMakesStep(document, step), linked = steps.some(byBank)
  const isPlanOnly = (step: PaydayStepLine) => stepOpen(step) && isStaleStep(document, step, check.stale)
  // North's: every share has to be in, by the same rule that opens these.
  const norths = steps.filter(step => canBeNorths(document, step)), unpaid = jointWaitingOn(document, month, opened), waits = norths.filter(toMake).flatMap(step => waitsForSends(state, step))
  const north = useNorthPayday(document, month, today, check, HOUSEHOLD, norths.map(step => paydayMove(document, step, check, unpaid.length + waits.length > 0)))
  const pressSettled = useListSettled(north.list, north.byHand?.moves ?? []), listRef = useRef<HTMLDivElement>(null)
  useListFocus(listRef)
  // A lone one of yours to tick, among the bank's, has its own Sent it.
  const byHand = steps.filter(step => toMake(step) && !byBank(step)), toSend = linked && byHand.length < 2 ? [] : byHand
  const made = steps.filter(step => !stepOpen(step)).length
  const next = steps.findIndex(stepOpen)
  const last = ending && endFrame(ending, month, steps.length)
  const count = last?.count ?? `Joint pot moves · ${made} of ${steps.length}${north.active ? ' done' : ''}`
  // What the last press did. A change from elsewhere moves the count, and that's the news then.
  const [said, setSaid] = useState<{ text: string; count: string }>()
  if (said && said.count !== count) setSaid(undefined)
  const latest = useRef({ count, ending, steps })
  useLayoutEffect(() => { latest.current = { count, ending, steps } })
  const say = (text: string) => setSaid({ text, count: latest.current.count })
  /** What a move is called on its row and in what's said of it. One already part made asks for the rest. */
  const textOf = (step: PaydayStepLine, pence?: number) => potMoveText(document, step, check, month, pence)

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
    const { press, row } = send([step], marks ? tickLinked : leaveSteps)
    if (!focusTick(step.id)) focusStep(row)
    if (press.ticked.length) offerUndo(press, `Left at ${pounds(step.changedFrom!)}`)
  }
  /** Says one of North's is already done. The last one leaves nothing to ask about. */
  const tickDone = (step: PaydayStepLine) => {
    const isLast = north.isLastAsked(step.id), { press } = send([step], tickLinked)
    if (press.ticked.length && isLast) setDocument(north.answer)
    if (press.ticked.length) say(`${textOf(step)}: already done`)
  }
  const undo = (step: PaydayStepLine) => {
    const at = step.ticked!.at, press = recorded.current.get(step.id)
    let undone = false
    const row = record(() => setDocument(current => {
      undone = current.ticks?.[month]?.[step.id]?.at === at
      return !undone ? current : press?.at === at ? undoSteps(current, month, [step.id], at, press.before) : setStepTick(current, month, step.id, null)
    }))
    if (!focusTick(step.id)) focusStep(row)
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

  const row = (step: PaydayStepLine) => <PaydayPotRow key={step.id} stepId={step.id} {...{ document, north, step, month, today, viewer, check }} settled={pressSettled} early={!!step.waitingOn?.length}
    note={isYours(step) && groups.length > 1 ? `From ${label(step.from)}` : undefined} copied={copied?.id === step.id && copied.pence === copyPenceOf(step) && (copied.worked || 'failed')} onCopy={() => void copyAmount(step)}
    onDone={() => tickDone(step)} onSent={() => sendOne(step)} onUndo={() => undo(step)} onLeave={() => leave(step)}/>

  // The heading says how it ended, and has the focus, so the status line doesn't.
  if (ending && last) return <TransfersFrame {...last} ended onClose={onClose} guard={guard} said="" toast={toast}>
    <MonthEnd document={document} month={month} today={today} viewer={viewer} ending={ending} end={end} onHome={() => { if (settled()) onClose() }}/>
  </TransfersFrame>
  // With North's in one list, those that stay with the person have a part of their own.
  const isYours = (step: PaydayStepLine) => north.active && (!byBank(step) || north.isTheirs(step.id)), yours = steps.filter(isYours)
  const inList = groups.map(group => ({ ...group, steps: group.steps.filter(step => !isYours(step)) })).filter(group => group.steps.length), shownGroups = inList.length ? inList : groups
  const lede = north.isAsking ? TICK_DONE : unpaid.length + waits.length && steps.some(step => north.isEarly(step.id)) ? waits.length ? readyText(document, waits, viewer) : `Ready once ${whosePay(document, unpaid, viewer)} is confirmed.`
    : !north.active || north.canMove ? lineText(document, month, today, viewer, shownGroups, people, label, north.canMove > 0) : `Out of ${shownGroups.length > 1 ? 'your joint accounts' : label(shownGroups[0]?.accountId ?? '')}, into each pot.`
  // What North makes needs nobody to tick it. The bank out of reach, or a closed pot, is still said.
  const ticks = stepsLine(document, north.active ? steps.filter(isPlanOnly) : steps, check)
  const line = lede && ticks ? `${lede}${lede.endsWith('.') ? '' : '.'} ${ticks}` : lede ?? ticks
  const spoken = spokenText(north.list, move => { const step = steps.find(row => row.id === move.key); return step ? textOf(step, move.pence) : pounds(move.pence) })
  const extra = north.active && north.list.extra.length > 0 && <PaydayExtraRows {...{ document, north }} settled={pressSettled}/>
  const answer = () => { setDocument(north.answer); say('North can move the rest now.') }
  const moves = <>
    {inList.length > 1 ? <div className="funnel-list card">{inList.map((group, index) => [
      <h2 key={group.key} className="pot-group" id={`joint-${group.key}`}>{label(group.accountId)}</h2>,
      <ul key={`${group.key}-moves`} aria-labelledby={`joint-${group.key}`}>{group.steps.map(row)}{index === inList.length - 1 && extra}</ul>,
    ])}</div> : (inList.length > 0 || extra) && <ul className="funnel-list card">{inList[0]?.steps.map(row)}{extra}</ul>}
    <div className="funnel-actions">
      {north.active && <PaydayPress {...{ document, north }} potId={norths[0]?.to ?? ''} done={norths.some(step => !stepOpen(step))} settled={() => settled() && pressSettled()} onAnswer={answer} {...onSettings ? { onSettings } : {}}/>}
      {!north.hasPress && <button type="button" className="button button--primary" onClick={() => { if (!north.active || pressSettled()) (toSend.length ? sendAll : onClose)() }}>{toSend.length ? sentAllLabel(toSend.length, linked ? toSend.length : made + toSend.length) : 'Back to Home'}</button>}
    </div>
  </>
  return <TransfersFrame count={count} segments={steps.map((step, index) => !stepOpen(step) ? 'done' : index === next ? 'now' : 'todo')} ended onClose={onClose} guard={guard} said={said?.text ?? (spoken || undefined)} toast={toast}>
    <div>
      <h1 tabIndex={-1}>Joint pot moves</h1>
      {line && <p className="funnel-lede">{line}</p>}
    </div>
    <PaydayByHand {...{ document, north }}/>
    {north.active ? <div className="funnel-moves" ref={listRef} tabIndex={-1}>{moves}</div> : moves}
    {yours.length > 0 && <section className="funnel-yours" aria-labelledby="joint-yours">
      <h2 className="pot-group" id="joint-yours">{yoursTitle(document, yours)}</h2>
      <ul className="funnel-list card" aria-labelledby="joint-yours">{yours.map(row)}</ul>
    </section>}
  </TransfersFrame>
}
