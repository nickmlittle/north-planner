import { useEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { payState } from '../domain/payConfirmation'
import { copyPenceOf, needsLess, stepOpen } from '../domain/paydayFlow'
import { paydayMonth, type PaydayStepLine } from '../domain/sectionsModel'
import { resumeAt, tickSteps, transfersEnd, transfersRun, undoSteps } from '../domain/transfersRun'
import { setStepTick, type StepTick } from '../domain/transferTicks'
import { useToast } from '../components/ui/useToast'
import { useSharedEditing } from '../state/sharedEditing'
import { useViewerPerson } from '../state/transferPerson'
import { pounds } from './spendingFormat'
import { TransferMove } from './TransferMove'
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
function TransfersFrame({ count, segments, onClose, children, toast }: { count: string; segments: readonly ('done' | 'now' | 'todo')[]; onClose: () => void; children: ReactNode; toast: ReactNode }) {
  return <div className="north-foundation funnel-page">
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

/** Moves the focus to the screen's heading each time `shown` changes, never on opening. */
function useHeadingFocus(shown: string) {
  const last = useRef(shown)
  useEffect(() => {
    if (last.current === shown) return
    last.current = shown
    window.document.querySelector<HTMLElement>('.funnel-body h1')?.focus({ preventScroll: true })
    window.document.querySelector('.funnel-page')?.scrollTo?.({ top: 0 })
  }, [shown])
}

/** Your moves, in the order they had on opening, then how they ended. */
function YourMoves({ document, setDocument, month, today, viewer, onClose }: Omit<Props, 'joint' | 'onPayday'> & { viewer: string }) {
  const signedIn = useSharedEditing()?.adultId
  const { show: showToast, toast } = useToast()
  const { yours } = transfersRun(document, month, viewer, today)
  const [order] = useState(() => yours.map(step => step.id))
  /** The move on screen; none once past the last. */
  const [at, setAt] = useState(() => resumeAt(yours))
  /** What this visit recorded, so Undo puts back what was there before (an earlier, smaller send). */
  const recorded = useRef(new Map<string, { at: string; before?: StepTick }>())

  // The plan can change while this is open: a move that's gone is passed over, and a new one comes at the end.
  const steps = [...order.flatMap(id => yours.find(step => step.id === id) ?? []), ...yours.filter(step => !order.includes(step.id))]
  const from = at === undefined ? -1 : order.indexOf(at)
  const step = at === undefined ? undefined : steps.find(row => row.id === at) ?? steps.find(row => order.indexOf(row.id) > from)
  const index = step ? steps.indexOf(step) : -1
  const go = (to: number) => setAt(steps[to]?.id)
  useHeadingFocus(step ? `${step.id}:${stepOpen(step)}` : 'end')

  const undo = (id: string) => {
    const press = recorded.current.get(id)
    setDocument(current => press && current.ticks?.[month]?.[id]?.at === press.at
      ? undoSteps(current, month, [id], press.at, press.before ? { [id]: press.before } : {})
      : setStepTick(current, month, id, null))
  }
  const send = (row: PaydayStepLine) => {
    const now = new Date(), before = document.ticks?.[month]?.[row.id]
    recorded.current.set(row.id, { at: now.toISOString(), before })
    setDocument(current => tickSteps(current, month, [row], now, signedIn ?? viewer).document)
    // What went: the difference on a move that grew, and all of the earlier send on one that shrank.
    const sent = needsLess(row) ? row.changedFrom! : copyPenceOf(row)
    // Undo is Sent it in reverse: the tick goes, and the move is back on screen. Only this press's tick, never one made since.
    showToast(`${pounds(sent)} sent`, { label: 'Undo', onClick: () => { setDocument(current => undoSteps(current, month, [row.id], now.toISOString(), before ? { [row.id]: before } : {})); setAt(row.id) } })
    go(index + 1)
  }

  return <TransfersFrame count={step ? `Your moves · ${index + 1} of ${steps.length}` : 'Your moves'} segments={steps.map((row, place) => !stepOpen(row) ? 'done' : place === index ? 'now' : 'todo')} onClose={onClose} toast={toast}>
    {step ? <TransferMove key={`${step.id}:${step.amount}:${step.changedFrom}`} document={document} month={month} today={today} step={step} people={paydayMonth(document, month, today).people} last={index === steps.length - 1}
      onSent={() => send(step)} onUndo={() => undo(step.id)} onNext={() => go(index + 1)} onBack={index ? () => go(index - 1) : undefined}/>
      : <YourMovesDone left={transfersEnd(document, month, viewer, today).yoursLeft} onHome={onClose}/>}
  </TransfersFrame>
}

/** Past your last move. */
function YourMovesDone({ left, onHome }: { left: number; onHome: () => void }) {
  return <>
    <h1 tabIndex={-1}>{left ? `${left} of your moves ${left === 1 ? 'is' : 'are'} still to send` : 'Your moves are done'}</h1>
    <div className="funnel-actions"><button type="button" className="button button--primary" onClick={onHome}>Back to Home</button></div>
  </>
}
