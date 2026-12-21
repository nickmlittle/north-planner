import { useEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { payState } from '../domain/payConfirmation'
import { stepOpen } from '../domain/paydayFlow'
import { paydayMonth, type PaydayStepLine } from '../domain/sectionsModel'
import { alreadyCovered, monthMoves, resumeAt, tickSteps, transfersEnd, transfersRun, undoSteps } from '../domain/transfersRun'
import { setStepTick, type StepTick } from '../domain/transferTicks'
import { useToast } from '../components/ui/useToast'
import { useSharedEditing } from '../state/sharedEditing'
import { useViewerPerson } from '../state/transferPerson'
import { movePence } from './paydayText'
import { pounds } from './spendingFormat'
import { TransferMove } from './TransferMove'
import { YourMovesDone } from './YourMovesDone'
import './TransfersFlow.css'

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
}

/**
 * Do my transfers: your payday moves one at a time, full screen. Whether they can be made is checked once, on opening,
 * so an Undo on another device never takes the page away mid-move.
 */
export function TransfersFlow({ joint, onClose, onPayday, ...props }: Props) {
  const { document, month, today } = props
  const device = useViewerPerson(document.household.adults.map(adult => adult.id))
  // Whose run it is stays put too.
  const [viewer] = useState(device)
  const [opens] = useState<'here' | 'home' | 'payday'>(() =>
    transfersEnd(document, month, viewer, today).behind ? 'home' : viewer === 'both' ? 'payday'
      : joint || payState(document, month, viewer, today) !== 'confirmed' ? 'home' : 'here')
  // Leaving goes back a page, so it happens once: not again for a second press or StrictMode's second effect.
  const left = useRef(false)
  const leave = (go: () => void) => { if (!left.current) { left.current = true; go() } }
  useEffect(() => { if (opens !== 'here') leave(opens === 'payday' ? onPayday : onClose) })
  return opens === 'here' ? <YourMoves {...props} viewer={viewer} onClose={() => leave(onClose)}/> : null
}

/** The page every screen sits in: Close and the count, a segment for each move, then the screen itself. */
function TransfersFrame({ count, segments, ended = false, onClose, children, toast }: { count: string; /** Past your last move. */ ended?: boolean; segments: readonly ('done' | 'now' | 'todo')[]; onClose: () => void; children: ReactNode; toast: ReactNode }) {
  return <div className={`north-foundation funnel-page${ended ? ' funnel-page--end' : ''}`}>
    <header className="funnel-top">
      <button type="button" className="button button--quiet" onClick={onClose}>Close</button>
      <p className="count">{count}</p>
    </header>
    <div className="funnel-progress" aria-hidden="true">{segments.map((segment, index) => <span key={index} className={segment === 'todo' ? undefined : `is-${segment}`}/>)}</div>
    <div className="funnel-body">{children}</div>
    <p className="visually-hidden" role="status">{count}</p>
    {toast}
  </div>
}

/** How soon after a screen appears a press on one of its buttons is the tail of a double tap on the one before. */
const DOUBLE_TAP_MS = 500

/**
 * A new screen, each time `shown` changes: focus goes to its heading and the page to its top, but not on opening. Its
 * buttons can sit where the last screen's did (a sent move has no Copy, so Undo moves up under Sent it), so each asks
 * `settled` first: false while a press can only be a double tap.
 */
function useScreenChange(shown: string): () => boolean {
  const last = useRef<string>(undefined)
  const since = useRef(0)
  useEffect(() => {
    if (last.current === shown) return
    const opening = last.current === undefined
    last.current = shown
    since.current = performance.now()
    if (opening) return
    window.document.querySelector<HTMLElement>('.funnel-body h1')?.focus({ preventScroll: true })
    // The document scrolls on a phone, and the page itself from 768px.
    for (const scroller of [window.document.documentElement, window.document.querySelector('.funnel-page')]) if (scroller) scroller.scrollTop = 0
  }, [shown])
  return () => performance.now() - since.current >= DOUBLE_TAP_MS
}

/** Your moves, in the order they had on opening, then how they ended. */
function YourMoves({ document, setDocument, month, today, viewer, onClose, onJoint }: Omit<Props, 'joint' | 'onPayday'> & { viewer: string }) {
  const signedIn = useSharedEditing()?.adultId
  const { show: showToast, hide: hideToast, toast } = useToast()
  // The day it opened decides which moves are in the run: left open as the month turns, none of them goes. Words use `today`.
  const [opened] = useState(today)
  const { yours: all } = monthMoves(document, month, viewer, opened)
  // Behind us is decided on opening too: a tick elsewhere can put the month behind, and no move on screen or listed goes.
  const [behind] = useState(() => {
    const run = new Set(transfersRun(document, month, viewer, opened).yours.map(step => step.id))
    return new Set(all.filter(step => !run.has(step.id)).map(step => step.id))
  })
  const yours = all.filter(step => !behind.has(step.id))
  const [order, setOrder] = useState(() => yours.map(step => step.id))
  /** The move on screen; none once past the last. */
  const [at, setAt] = useState(() => resumeAt(yours))
  /** What this visit recorded, so Undo puts back what was there before (an earlier, smaller send). */
  const recorded = useRef(new Map<string, { at: string; before?: StepTick }>())
  /** The move the toast is about. */
  const toasted = useRef<string>(undefined)

  // The plan can change while this is open. A new move joins the end, and one that goes keeps its place in the order, so
  // the screen passes to the move after it.
  const added = yours.filter(step => !order.includes(step.id)).map(step => step.id)
  if (added.length) setOrder([...order, ...added])
  const steps = order.flatMap(id => yours.find(step => step.id === id) ?? [])
  const step = at === undefined ? undefined : steps.find(row => order.indexOf(row.id) >= order.indexOf(at))
  const index = step ? steps.indexOf(step) : -1
  const go = (to: number) => setAt(steps[to]?.id)
  const end = transfersEnd(document, month, viewer, opened)
  // The end's main button changes when the joint pot moves open, or yours are all sent: that counts as a new screen too.
  const settled = useScreenChange(step ? [step.id, stepOpen(step), step.amount, step.changedFrom].join(':') : `end:${end.joint}:${!end.yoursToSend}`)

  /** Takes this visit's press back, unless the tick has changed since. */
  const takeBack = (current: BudgetDocument, id: string, press: { at: string; before?: StepTick }) => undoSteps(current, month, [id], press.at, press.before ? { [id]: press.before } : {})
  const undo = (id: string) => {
    const press = recorded.current.get(id)
    setDocument(current => press && current.ticks?.[month]?.[id]?.at === press.at ? takeBack(current, id, press) : setStepTick(current, month, id, null))
    if (toasted.current === id) hideToast()
  }
  const send = (row: PaydayStepLine) => {
    const now = new Date()
    const press: { at: string; before?: StepTick } = { at: now.toISOString() }
    recorded.current.set(row.id, press)
    setDocument(current => {
      // Read here, not from the screen: a tick can arrive in the same moment. Running twice reads the same one.
      press.before = current.ticks?.[month]?.[row.id]
      return tickSteps(current, month, [row], now, signedIn ?? viewer).document
    })
    const covered = alreadyCovered(row), made = row.kind === 'send' ? 'sent' : 'moved'
    toasted.current = row.id
    // Undo is Sent it in reverse: the tick goes, and the move is back on screen.
    showToast(`${pounds(movePence(row))} ${covered ? `already ${made}` : made}`, { label: 'Undo', onClick: () => { setDocument(current => takeBack(current, row.id, press)); setAt(row.id) } })
    go(index + 1)
  }

  return <TransfersFrame count={step ? `Your moves · ${index + 1} of ${steps.length}` : 'Your moves'} segments={steps.map((row, place) => !stepOpen(row) ? 'done' : place === index ? 'now' : 'todo')} ended={!step} onClose={onClose} toast={toast}>
    {step ? <TransferMove key={`${step.id}:${step.amount}:${step.changedFrom}`} document={document} month={month} today={today} step={step} people={paydayMonth(document, month, opened).people} last={index === steps.length - 1}
      onSent={() => { if (settled()) send(step) }} onUndo={() => { if (settled()) undo(step.id) }} onNext={() => { if (settled()) go(index + 1) }} onSkip={() => { if (settled()) go(index + 1) }} onBack={index ? () => { if (settled()) go(index - 1) } : undefined}/>
      : <YourMovesDone document={document} month={month} today={today} viewer={viewer} steps={steps} end={end}
        onJoint={() => { if (settled()) onJoint() }} onHome={() => { if (settled()) onClose() }}/>}
  </TransfersFrame>
}
