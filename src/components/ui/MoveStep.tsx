import { useId, useState } from 'react'
import { Check, Circle, CircleCheck, CircleDashed } from 'lucide-react'
import { formatGBP } from '../../formatting/money'
import { contentIcon } from './contentIcon'
import { lastCopy, useLastCopy, useStepCopy } from './useStepCopy'

/**
 * One money move in a `.steps` list, as Payday, Moves and a top-up show it: what to send, Copy and Sent it until it's
 * made, then when it was and Undo. `early` is a move whose money hasn't arrived: dashed, and still tickable. `covered` is
 * one that already went for more than is needed now: nothing to copy or send, only Got it.
 */
export function MoveStep({ stepId, text, notes = [], copyPence, done, state, early = false, covered = false, copied, onCopy, onSent, onUndo }: {
  /** Marks its row for a list the other person can tick at the same time (`useOthersChanges`). */
  stepId?: string
  /** "Send £1,400.00 to Monzo Joint". It names the buttons. */
  text: string
  notes?: readonly (string | undefined)[]
  copyPence: number
  done: boolean
  /** Once done: "Sent 09:41". */
  state?: string
  early?: boolean
  covered?: boolean
  /** With onCopy, the page copies and says which step's amount is copied, or couldn't be; without, the step copies its own. */
  copied?: boolean | 'failed'
  onCopy?: () => void
  onSent: () => void
  onUndo?: () => void
}) {
  const id = useId(), amount = formatGBP(copyPence / 100)
  const { copy } = useStepCopy()
  // Said of this amount, until anything else is copied.
  const [own, setOwn] = useState<{ copy: number; pence: number; worked: boolean }>()
  const latest = useLastCopy()
  const said = onCopy ? copied : own?.copy === latest && own.pence === copyPence && (own.worked || 'failed')
  const result = said === 'failed' ? 'Couldn’t copy' : said ? 'Copied' : ''
  const copyOwn = async () => {
    const copying = copy(copyPence, false), asked = lastCopy()
    const worked = await copying
    setOwn({ copy: asked, pence: copyPence, worked })
  }
  return <li data-step={stepId} className={`step step--${done ? 'done' : 'todo'}${early && !done ? ' step--early' : ''}`}>
    <span className="step__marker">{done ? <CircleCheck {...contentIcon}/> : early ? <CircleDashed {...contentIcon}/> : <Circle {...contentIcon}/>}</span>
    <span className="step__line"><span className="step__text" id={id}>{text}</span>{notes.filter(Boolean).map(note => <span key={note} className="step__note supporting">{note}</span>)}{done && state && <span className="step__state supporting">{state}</span>}</span>
    {done ? onUndo && <button type="button" className="button button--quiet step__undo" aria-describedby={id} onClick={onUndo}>Undo</button> : <>
      {!covered && <span className="step__actions">
        <button type="button" className="button button--quiet" onClick={onCopy ?? (() => void copyOwn())}>Copy {amount}</button>
        <span className="step__copy-state" role={onCopy ? undefined : 'status'}>{result && <>{result === 'Copied' && <Check {...contentIcon}/>}{result}</>}</span>
      </span>}
      <button type="button" className="button button--outline button--small step__sent" aria-describedby={id} onClick={onSent}>{covered ? 'Got it' : 'Sent it'}</button>
    </>}
  </li>
}
