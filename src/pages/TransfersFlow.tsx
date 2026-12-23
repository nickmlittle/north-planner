import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { flushSync } from 'react-dom'
import type { BudgetDocument } from '../domain/budgetDocument'
import { jointWaitingOn } from '../domain/jointGate'
import { alreadyCovered, stepOpen, toMake } from '../domain/paydayFlow'
import { paydayMonth, type PaydayStepLine } from '../domain/sectionsModel'
import { canSend, endingOf, monthMoves, movesOf, resumeAt, tickSteps, transfersEnd, undoSteps } from '../domain/transfersRun'
import { setStepTick, type StepTick } from '../domain/transferTicks'
import { useToast } from '../components/ui/useToast'
import { useSharedEditing } from '../state/sharedEditing'
import { useBankCheck } from '../state/useBankCheck'
import { useViewerPerson } from '../state/transferPerson'
import { JointMoves } from './JointMoves'
import { MonthEnd } from './MonthEnd'
import { parkFocus, useParkedFocus, useScreenChange } from './onePress'
import { endFrame, movePence } from './paydayText'
import { pounds } from './spendingFormat'
import { TransferMove } from './TransferMove'
import { CHANGED_SINCE, madeUndo } from './placing'
import { TransfersFrame } from './TransfersFrame'
import { useHeldMonth } from './useHeldMoves'
import { YourMovesDone } from './YourMovesDone'

type Props = {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  month: string
  /** The joint pot moves, rather than yours. */
  joint: boolean
  today: string
  /** Back to Home, however it was opened. */
  onClose: () => void
  /** A device for both of you can't say whose moves these are, so Payday has them. */
  onPayday: () => void
  onJoint: () => void
  /** Back from the first move, for someone who said how much came in. */
  onPayIn?: () => void
}

/**
 * Do my transfers: your payday moves one at a time, or the joint pot moves as a list, full screen. Whether they can be
 * made is checked once, on opening, so an Undo on another device never takes the page away mid-move. A month already
 * funded has nothing to check: either link says so. With no joint moves to list, that's in your own run.
 */
export function TransfersFlow({ joint, onClose, onPayday, ...props }: Props) {
  const { document, month, today } = props
  const device = useViewerPerson(document.household.adults.map(adult => adult.id))
  // Whose run it is stays put too.
  const [viewer] = useState(device)
  const [opens] = useState<'moves' | 'joint' | 'home' | 'payday'>(() => {
    const { behind, funded } = transfersEnd(document, month, viewer, today)
    const jointSteps = paydayMonth(document, month, today).joint.steps.length
    return behind ? 'home' : viewer === 'both' ? 'payday'
      : funded ? joint && jointSteps ? 'joint' : 'moves'
      : joint ? !jointSteps || jointWaitingOn(document, month, today).length ? 'home' : 'joint'
        : canSend(document, month, viewer, today) ? 'moves' : 'home'
  })
  // Leaving goes back a page, so it happens once: not again for a second press or StrictMode's second effect.
  const left = useRef(false)
  const leave = (go: () => void) => { if (!left.current) { left.current = true; go() } }
  useEffect(() => { if (opens === 'home' || opens === 'payday') leave(opens === 'payday' ? onPayday : onClose) })
  const screen = { ...props, viewer, onClose: () => leave(onClose) }
  return opens === 'moves' ? <YourMoves {...screen}/> : opens === 'joint' ? <JointMoves {...screen}/> : null
}

/** Your moves, in the order they had on opening, then how they ended. */
function YourMoves({ document, setDocument, month, today, viewer, onClose, onJoint, onPayIn }: Omit<Props, 'joint' | 'onPayday'> & { viewer: string }) {
  const signedIn = useSharedEditing()?.adultId
  const { show: showToast, hide: hideToast, toast } = useToast()
  const check = useBankCheck(document, today, { asks: true })
  useParkedFocus()
  // The day it opened decides which moves are in the run: left open as the month turns, none of them goes. Words use `today`.
  const [opened] = useState(today)
  // The whole month's, so none on screen or listed goes when a tick elsewhere puts the month behind.
  const { state, hold } = useHeldMonth(document, month, opened)
  const { yours, joint } = movesOf(state, viewer)
  const [order, setOrder] = useState(() => yours.map(step => step.id))
  /** The move on screen; none once past the last. */
  const [at, setAt] = useState(() => resumeAt(yours))
  /** What this visit recorded, so Undo puts back what was there before (an earlier, smaller send). */
  const recorded = useRef(new Map<string, { at: string; before?: StepTick }>())
  /** The move the toast is about. */
  const toasted = useRef<string>(undefined)
  /** Those passed by with Skip. */
  const skipped = useRef(new Set<string>())
  /** Past the last move, so a move gone back to for its Got it doesn't lead through the rest again. */
  const ended = useRef(false)

  // The plan can change while this is open. A new move joins the end, and one that goes keeps its place in the order, so
  // the screen passes to the move after it.
  const added = yours.filter(step => !order.includes(step.id)).map(step => step.id)
  if (added.length) setOrder([...order, ...added])
  const steps = order.flatMap(id => yours.find(step => step.id === id) ?? [])
  // With no joint pot moves, nothing at the end says the month still waits for a move already covered, so that leads to it.
  const step = (at === undefined ? undefined : steps.find(row => order.indexOf(row.id) >= order.indexOf(at)))
    ?? (!joint.length && !steps.some(toMake) ? steps.find(alreadyCovered) : undefined)
  hold(step ? [step.id] : [])
  const index = step ? steps.indexOf(step) : -1
  /** The end, unless a move there was no reason to stop at has become covered since: it needs its Got it first. */
  const finish = (sent?: string) => {
    ended.current = true
    setAt(steps.find(row => row.id !== sent && stepOpen(row) && alreadyCovered(row) && !skipped.current.has(row.id))?.id)
  }
  const go = (to: number, sent?: string) => {
    if (to >= steps.length) return finish(sent)
    ended.current = false
    setAt(steps[to]!.id)
  }
  const end = transfersEnd(document, month, viewer, opened, state)
  // Any of yours left to send are listed instead.
  const ending = end.funded || !end.yoursToSend ? endingOf(end) : undefined
  // The end's main button changes when the joint pot moves open, or yours are all sent: that counts as a new screen too.
  const settled = useScreenChange(step ? [step.id, stepOpen(step), step.amount, step.changedFrom].join(':') : ending ?? `end:${end.joint}:${!end.yoursToSend}`)

  /** Takes this visit's press back, unless the tick has changed since. */
  const takeBack = (current: BudgetDocument, id: string, press: { at: string; before?: StepTick }) => undoSteps(current, month, [id], press.at, press.before ? { [id]: press.before } : {})
  const undo = (id: string) => {
    const press = recorded.current.get(id)
    setDocument(current => press && current.ticks?.[month]?.[id]?.at === press.at ? takeBack(current, id, press) : setStepTick(current, month, id, null))
    if (toasted.current === id) hideToast()
  }
  /** `left`: keeps it at what the bank shows, with the step done at the plan's amount. */
  const send = (row: PaydayStepLine, left = false) => {
    const now = new Date()
    const press: { at: string; before?: StepTick } = { at: now.toISOString() }
    recorded.current.set(row.id, press)
    let latest = document
    // On screen at once, for what it leads to.
    flushSync(() => setDocument(current => {
      // Read here, not from the screen: a tick can arrive in the same moment. Running twice reads the same one.
      press.before = current.ticks?.[month]?.[row.id]
      return latest = tickSteps(current, month, [row], now, signedIn ?? viewer).document
    }))
    const sent = monthMoves(latest, month, viewer, opened).yours.find(step => step.id === row.id)
    // The plan dropped it in the same moment, so nothing was recorded and the next move is already on screen.
    if (!sent) return
    skipped.current.delete(row.id)
    const wasEnded = ended.current
    const covered = alreadyCovered(row), made = row.kind === 'send' ? 'sent' : 'moved'
    toasted.current = row.id
    // Undo is Sent it in reverse: the tick goes, and the move is back on screen.
    showToast(left ? `Left at ${pounds(row.changedFrom!)}` : `${pounds(movePence(row))} ${covered ? `already ${made}` : made}`, { label: 'Undo', onClick: () => {
      if (!madeUndo(setDocument, current => takeBack(current, row.id, press))) showToast(CHANGED_SINCE)
      ended.current = wasEnded
      setAt(row.id)
    } })
    // The plan changed while it was open, so this one isn't done: it now asks for the rest, or for its Got it.
    if (stepOpen(sent)) return setAt(row.id)
    // With none of yours open, the rest are only moves already sent.
    if (wasEnded || !steps.some(other => other.id !== row.id && stepOpen(other))) finish(row.id)
    else go(index + 1, row.id)
  }

  // The joint pot moves are the last part, so the month's end counts those. Its heading has the focus, so the
  // status line doesn't say it too.
  const last = !step && ending ? endFrame(ending, month, joint.length || steps.length) : undefined
  return <TransfersFrame count={step ? `Your moves · ${index + 1} of ${steps.length}` : last?.count ?? 'Your moves'} segments={last?.segments ?? steps.map((row, place) => !stepOpen(row) ? 'done' : place === index ? 'now' : 'todo')} ended={!step} onClose={onClose} said={last && ''} toast={toast}>
    {step ? <TransferMove key={`${step.id}:${step.amount}:${step.changedFrom}`} document={document} month={month} today={today} step={step} people={state.people} last={index === steps.length - 1} check={check} onLeave={() => { if (settled()) send(step, true) }}
      onSent={() => { if (settled()) send(step) }} onUndo={() => { if (settled()) undo(step.id) }} onNext={() => { if (settled()) go(index + 1) }} onSkip={() => { if (settled()) { skipped.current.add(step.id); go(index + 1) } }} onBack={index ? () => { if (settled()) go(index - 1) } : onPayIn && (() => { if (settled()) { parkFocus(); onPayIn() } })}/>
      : ending ? <MonthEnd document={document} month={month} today={today} viewer={viewer} ending={ending} end={end} onHome={() => { if (settled()) onClose() }}/>
      : <YourMovesDone document={document} month={month} today={today} viewer={viewer} steps={steps} end={end} check={check}
        onJoint={() => { if (settled()) { parkFocus(); onJoint() } }} onHome={() => { if (settled()) onClose() }}/>}
  </TransfersFrame>
}
