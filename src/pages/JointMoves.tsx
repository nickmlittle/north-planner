import { useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { bankMakesStep, isStaleStep, movedApart } from '../domain/bankMakes'
import { isFromBank } from '../domain/bankRecords'
import type { BudgetDocument } from '../domain/budgetDocument'
import { jointWaitingOn, whosePay } from '../domain/jointGate'
import { payState } from '../domain/payConfirmation'
import { alreadyCovered, copyPenceOf, stepGroups, stepOpen, stepState, toMake, type StepGroup } from '../domain/paydayFlow'
import { canBeNorths, isTicked, waitsForSends } from '../domain/paydayMoves'
import { HOUSEHOLD } from '../domain/personTransfers'
import type { PaydayPerson, PaydayStepLine } from '../domain/sectionsModel'
import { endingOf, tickLinked, tickShown, transfersEnd, undoSteps } from '../domain/transfersRun'
import { setStepTick, type StepTick } from '../domain/transferTicks'
import { MoveStep, useStepCopy } from '../components/ui'
import { useToast } from '../components/ui/useToast'
import { list } from '../formatting/list'
import { timeWhen } from '../formatting/time'
import { useBankCheck } from '../state/useBankCheck'
import { useSharedEditing } from '../state/sharedEditing'
import { movedText, partMovedText, stepsLine } from './bankText'
import { shortAccountLabels } from './budgetLabels'
import { copyText } from './copyHint'
import { MonthEnd } from './MonthEnd'
import { DoneTick } from './MoveListParts'
import { isNorths, spokenText, TICK_DONE, useListFocus, useListSettled } from './moveListWords'
import { PaydayByHand, PaydayExtraRows, PaydayNorthRow, PaydayPress, PaydayWhy } from './NorthPaydayParts'
import { focusStep, startAtTop, useHeldHeading, useOnePress, useParkedFocus, useScreenChange } from './onePress'
import { endFrame, movePence, potMoveText, readyText, sendsText, tickedText, yoursTitle } from './paydayText'
import { CHANGED_SINCE } from './placing'
import { plural, pounds, sentAllLabel } from './spendingFormat'
import { TransfersFrame } from './TransfersFrame'
import { useHeldMonth } from './useHeldMoves'
import { useLeave, useMovesMoney, useNorthPayday, type PaydayMove } from './useNorthPayday'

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
  const check = useBankCheck(document, today, { asks: true }), moved = check.moved(month)
  const { copy } = useStepCopy()
  const { show: showToast, hide: hideToast, toast } = useToast()
  // The day it opened decides what's in the list; words use `today`.
  const [opened] = useState(today)
  const on = useMovesMoney(), leaveTick = useLeave(), { state, hold } = useHeldMonth(document, month, opened, step => on && canBeNorths(document, step))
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
  const north = useNorthPayday(document, month, today, check, HOUSEHOLD, norths.map((step): PaydayMove => ({ key: step.id, pence: copyPenceOf(step), accountId: step.from, potId: step.to,
    is: isTicked(step.ticked) ? 'ticked' : !toMake(step) ? 'made' : unpaid.length || waits.length || isPlanOnly(step) ? 'early' : 'todo' })))
  const pressSettled = useListSettled(north.list, north.byHand?.moves ?? []), listRef = useRef<HTMLDivElement>(null), isBusy = north.list.button?.kind === 'moving'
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
    const { press, row } = send([step], leaveTick)
    focusStep(row)
    if (press.ticked.length) offerUndo(press, `Left at ${pounds(step.changedFrom!)}`)
  }
  /** Says one of North's is already done. The last one leaves nothing to ask about. */
  const tickDone = (step: PaydayStepLine) => {
    if (!pressSettled()) return
    const isLast = north.isLastAsked(step.id), { press } = send([step], tickLinked)
    if (press.ticked.length && isLast) setDocument(north.answer)
    if (press.ticked.length) say(`${textOf(step)}: already done`)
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

  /** One of North's that someone says is done, with a box to untick. */
  const hasTick = (step: PaydayStepLine) => north.active && north.list.on && canBeNorths(document, step) && isTicked(step.ticked)
  const isEarly = (step: PaydayStepLine) => north.active && toMake(step) && canBeNorths(document, step) && !north.of(step.id) && !isTicked(step.ticked) && (unpaid.length > 0 || waits.length > 0)
  /** "Sent 09:41", or who made it when that wasn't you. */
  const stateText = (step: PaydayStepLine) => {
    const { ticked } = step, apart = movedApart(document, step, moved)
    if (!ticked) return undefined
    if (apart || isFromBank(ticked)) {
      const at = apart?.at ?? ticked.at, by = document.household.adults.find(adult => adult.id === north.movedBy({ accountId: step.from, potId: step.to }, at))?.name
      return movedText(`${by ? `by ${by} ` : ''}${timeWhen(at, today)}`, step, apart)
    }
    const other = ticked.by === viewer ? undefined : document.household.adults.find(adult => adult.id === ticked.by)?.name
    const when = timeWhen(ticked.at, today)
    return ticked.confirmedLater ? `Confirmed later · ${other ? `${other} · ` : ''}${when}` : other ? `Made by ${other}` : hasTick(step) ? 'Already done' : `Sent ${when}`
  }
  const row = (step: PaydayStepLine) => {
    const covered = alreadyCovered(step), pence = copyPenceOf(step), part = byBank(step) && toMake(step) && step.changedFrom !== undefined
    const listed = north.of(step.id), isRest = hasTick(step) && toMake(step), leaveText = `Leave it at ${pounds(step.changedFrom ?? 0)}`
    if (isNorths(listed)) return <PaydayNorthRow key={step.id} {...{ document, north }} move={listed} text={textOf(step, listed.pence)} settled={pressSettled} onDone={() => tickDone(step)} note={part ? partMovedText(step) : undefined}>
      {part && <button type="button" className="button button--quiet" disabled={isBusy} onClick={() => { if (pressSettled()) leave(step) }}>{leaveText}</button>}
    </PaydayNorthRow>
    return <MoveStep key={step.id} stepId={step.id} text={textOf(step)}
      notes={[isYours(step) && groups.length > 1 ? `From ${label(step.from)}` : undefined, covered ? `${pounds(pence)} less is needed now` : isRest ? undefined : part ? partMovedText(step) : step.changedFrom !== undefined ? `Changed, ${pounds(step.changedFrom)} already moved` : undefined]}
      why={isRest ? <span className="step__why">{tickedText(step)}</span> : listed?.is === 'yours' ? <PaydayWhy {...{ document, north }} move={listed}/> : isYours(step) && !byBank(step) && stepOpen(step) ? <span className="step__why">This pot isn’t linked, so North can’t move money into it.</span> : undefined}
      tick={hasTick(step) && !stepOpen(step) ? <DoneTick text={textOf(step)} done disabled={isBusy} onChange={() => { if (pressSettled()) undo(step) }}/> : undefined}
      copyPence={pence} done={!stepOpen(step)} state={stateText(step)} early={!covered && (isEarly(step) || !!step.waitingOn?.length)} covered={covered}
      copied={copied?.id === step.id && copied.pence === pence && (copied.worked || 'failed')} onCopy={() => void copyAmount(step)}
      planOnly={isPlanOnly(step) || byBank(step) && !!north.list.unread || isEarly(step) && !part} onSent={byBank(step) && !covered ? undefined : () => sendOne(step)}
      onUndo={step.ticked && isFromBank(step.ticked) || hasTick(step) && !toMake(step) ? undefined : () => undo(step)} undo={isRest ? `Undo ${pounds(step.changedFrom!)}` : undefined}
      leave={part ? leaveText : undefined} onLeave={() => leave(step)}/>
  }

  // The heading says how it ended, and has the focus, so the status line doesn't.
  if (ending && last) return <TransfersFrame {...last} ended onClose={onClose} guard={guard} said="" toast={toast}>
    <MonthEnd document={document} month={month} today={today} viewer={viewer} ending={ending} end={end} onHome={() => { if (settled()) onClose() }}/>
  </TransfersFrame>
  // With North's in one list, those that stay with the person have a part of their own.
  const isYours = (step: PaydayStepLine) => north.active && (!byBank(step) || north.of(step.id)?.is === 'yours' || hasTick(step) && toMake(step)), yours = steps.filter(isYours)
  const inList = groups.map(group => ({ ...group, steps: group.steps.filter(step => !isYours(step)) })).filter(group => group.steps.length), shownGroups = inList.length ? inList : groups
  const all = [...north.list.moves, ...north.list.extra], isStuck = all.some(move => !['todo', 'plain', 'yours'].includes(move.is)), canMove = !isStuck && !north.list.notice && all.some(move => move.is === 'todo')
  const lede = north.isAsking ? TICK_DONE : steps.some(isEarly) ? waits.length ? readyText(document, waits, viewer) : `Ready once ${whosePay(document, unpaid, viewer)} is confirmed.`
    : !north.active || canMove ? lineText(document, month, today, viewer, shownGroups, people, label, canMove) : `Out of ${shownGroups.length > 1 ? 'your joint accounts' : label(shownGroups[0]?.accountId ?? '')}, into each pot.`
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
