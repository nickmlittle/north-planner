import { useId } from 'react'
import { Circle, CircleCheck, CircleDashed } from 'lucide-react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { alreadyCovered, stepOpen } from '../domain/paydayFlow'
import type { PaydayStepLine } from '../domain/sectionsModel'
import { jointWaitWords, type TransfersEnd } from '../domain/transfersRun'
import { Seal, contentIcon } from '../components/ui'
import { movePence, moveTo } from './paydayText'
import { pounds } from './spendingFormat'

/** "Sent", "To send" or "Already sent"; a move inside your own account is moved, as Payday says it. */
function stateOf(step: PaydayStepLine) {
  const send = step.kind === 'send'
  if (alreadyCovered(step)) return send ? 'Already sent' : 'Already moved'
  if (stepOpen(step)) return send ? 'To send' : 'To move'
  return send ? 'Sent' : 'Moved'
}

/** Past your last move, with the month not at its end (MonthEnd): what you sent, what you skipped, and where the joint pot moves stand. */
export function YourMovesDone({ document, month, today, viewer, steps, end, onJoint, onHome }: {
  document: BudgetDocument
  month: string
  today: string
  viewer: string
  /** Yours, in the order they were shown. */
  steps: readonly PaydayStepLine[]
  end: TransfersEnd
  onJoint: () => void
  onHome: () => void
}) {
  const lineId = useId()
  const left = end.yoursToSend
  // Moving the joint money on before yours is in could empty the account, so the joint moves wait for yours too.
  const ready = end.joint === 'ready' && !left
  const waits = end.joint === 'waiting' ? jointWaitWords(document, month, end.waitingOn, viewer, today) : undefined
  const waitsFor = waits?.pay ?? (end.joint === 'ready' && left ? 'your moves' : undefined)
  // Joint moves already made, or not in the plan, have no row and no line.
  const line = left ? 'Skipped ones stay on Home.' : ready ? 'The joint pot moves are ready.' : waits ? `${waits.line}. They’ll be on Home as soon as it’s confirmed.` : undefined
  return <>
    <div className="funnel-done-head">
      {!left && <Seal className="funnel-seal"/>}
      <h1 tabIndex={-1} aria-describedby={line ? lineId : undefined}>{left ? `${left} of your moves ${left === 1 ? 'is' : 'are'} still to send` : 'Your moves are done'}</h1>
      {line && <p className="funnel-lede" id={lineId}>{line}</p>}
    </div>
    {(steps.length > 0 || ready || waitsFor) && <ul className="funnel-list funnel-list--done card">
      {steps.map(step => {
        const made = !stepOpen(step) || alreadyCovered(step)
        return <li key={step.id} className={made ? 'is-done' : undefined}>
          <span>{made ? <CircleCheck {...contentIcon}/> : <Circle {...contentIcon}/>}</span>
          <span><strong>{pounds(movePence(step))}</strong> to {moveTo(document, step)}</span>
          <span className="supporting">{stateOf(step)}</span>
        </li>
      })}
      {(ready || waitsFor) && <li className={waitsFor ? 'is-waiting' : undefined}>
        <span>{waitsFor ? <CircleDashed {...contentIcon}/> : <Circle {...contentIcon}/>}</span>
        <span><strong>Joint pot moves</strong></span>
        <span className="supporting">{waitsFor ? `Waiting for ${waitsFor}` : 'Ready'}</span>
      </li>}
    </ul>}
    <div className="funnel-actions">
      {ready ? <>
        <button type="button" className="button button--primary" onClick={onJoint}>Do the joint pot moves</button>
        <span className="row"><button type="button" className="button button--quiet" onClick={onHome}>Back to Home</button></span>
      </> : <button type="button" className="button button--primary" onClick={onHome}>Back to Home</button>}
    </div>
  </>
}
