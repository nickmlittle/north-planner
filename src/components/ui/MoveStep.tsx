import { useId, type ReactNode } from 'react'
import { Check, Circle, CircleCheck, CircleDashed } from 'lucide-react'
import { formatGBP } from '../../formatting/money'
import { contentIcon } from './contentIcon'
import { useAmountCopy } from './useStepCopy'

/**
 * One money move in a `.steps` list, as Payday, Moves and a top-up show it: what to send, Copy and Sent it until it's
 * made, then when it was and Undo. `early` is a move whose money hasn't arrived: dashed, and still tickable. `covered` is
 * one that already went for more than is needed now: nothing to copy or send, only Got it. With no `onSent` it's ticked for
 * them, so there's only Copy, and `leave` to keep what has moved so far. `planOnly` is an amount that can't be asked for
 * now: nothing to press.
 */
export function MoveStep({ stepId, text, notes = [], why, tick, copyPence, done, state, early = false, covered = false, planOnly = false, copied, onCopy, onSent, onUndo, undo, leave, onLeave }: {
  /** Marks its row for a list the other person can tick at the same time (`useOthersChanges`). */
  stepId?: string
  /** "Send £1,400.00 to Monzo Joint". It names the buttons. */
  text: string
  notes?: readonly (string | undefined)[]
  /** Why it's the person's to make, on a list where North makes the rest. */
  why?: ReactNode
  /** A box in place of the circle, for one the person ticks and unticks there. */
  tick?: ReactNode
  copyPence: number
  done: boolean
  /** Once done: "Sent 09:41". */
  state?: string
  early?: boolean
  covered?: boolean
  planOnly?: boolean
  /** With onCopy, the page copies and says which step's amount is copied, or couldn't be; without, the step copies its own. */
  copied?: boolean | 'failed'
  onCopy?: () => void
  onSent?: () => void
  onUndo?: () => void
  /** "Undo £965.58", while there's more to make. */
  undo?: string
  /** "Leave it at £630.00". */
  leave?: string
  onLeave?: () => void
}) {
  const id = useId(), amount = formatGBP(copyPence / 100)
  const own = useAmountCopy(copyPence)
  const waits = early || planOnly
  const result = !onCopy ? own.result : copied === 'failed' ? 'Couldn’t copy' : copied ? 'Copied' : ''
  return <li data-step={stepId} className={`step step--${done ? 'done' : 'todo'}${waits && !done ? ' step--early' : ''}`}>
    {tick ?? <span className="step__marker">{done ? <CircleCheck {...contentIcon}/> : waits ? <CircleDashed {...contentIcon}/> : <Circle {...contentIcon}/>}</span>}
    <span className="step__line"><span className="step__text" id={id}>{text}</span>{notes.filter(Boolean).map(note => <span key={note} className="step__note supporting">{note}</span>)}{done && state && <span className="step__state supporting">{state}</span>}{why}</span>
    {done ? onUndo && <button type="button" className="button button--quiet step__undo" aria-describedby={id} onClick={onUndo}>Undo</button> : !planOnly && <>
      {!covered && <span className="step__actions">
        <button type="button" className="button button--quiet" onClick={onCopy ?? (() => void own.copyAmount())}>Copy {amount}</button>
        <span className="step__copy-state" role={onCopy ? undefined : 'status'}>{result && <>{result === 'Copied' && <Check {...contentIcon}/>}{result}</>}</span>
        {leave && <button type="button" className="button button--quiet" aria-describedby={id} onClick={onLeave}>{leave}</button>}
        {undo && <button type="button" className="button button--quiet" aria-describedby={id} onClick={onUndo}>{undo}</button>}
      </span>}
      {onSent && <button type="button" className="button button--outline button--small step__sent" aria-describedby={id} onClick={onSent}>{covered ? 'Got it' : 'Sent it'}</button>}
    </>}
  </li>
}
