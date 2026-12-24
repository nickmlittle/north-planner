import { useId } from 'react'
import { Circle, CircleCheck, CircleDashed } from 'lucide-react'
import { bankName, movedApart } from '../domain/bankMakes'
import type { BudgetDocument } from '../domain/budgetDocument'
import { alreadyCovered, stepOpen } from '../domain/paydayFlow'
import type { PaydayStepLine } from '../domain/sectionsModel'
import { jointWaitWords, type TransfersEnd } from '../domain/transfersRun'
import { Seal, contentIcon } from '../components/ui'
import type { BankCheck } from '../state/useBankCheck'
import { awaited, ticksText } from './bankText'
import { movePence, moveTo } from './paydayText'
import { isNorths } from './moveListWords'
import { pounds } from './spendingFormat'
import type { NorthPayday } from './useNorthPayday'

/** "Sent", "To send" or "Already sent"; a move inside your own account is moved, as Payday says it. */
function stateOf(step: PaydayStepLine) {
  const send = step.kind === 'send'
  if (alreadyCovered(step)) return send ? 'Already sent' : 'Already moved'
  if (stepOpen(step)) return send ? 'To send' : 'To move'
  return send ? 'Sent' : 'Moved'
}

/** Past your last move, with the month not at its end (MonthEnd): what you sent, what you skipped, and where the joint pot moves stand. */
export function YourMovesDone({ document, month, today, viewer, steps, end, check, north, onJoint, onHome }: {
  document: BudgetDocument
  month: string
  today: string
  viewer: string
  /** Yours, in the order they were shown. */
  steps: readonly PaydayStepLine[]
  end: TransfersEnd
  check: BankCheck
  /** North can make some of them, or is doing. */
  north: NorthPayday
  onJoint: () => void
  onHome: () => void
}) {
  const lineId = useId()
  const left = end.yoursToSend
  // Those the bank ticks may have been made already: they're waiting to show there.
  const toShow = north.active ? [] : awaited(document, steps), bank = toShow[0] && bankName(document, toShow[0].to), onlyShow = toShow.length === left
  // Moving the joint money on before yours is in could empty the account, so the joint moves wait for yours too.
  const ready = end.joint === 'ready' && !left
  const waits = end.joint === 'waiting' ? jointWaitWords(document, month, end.waitingOn, viewer, today) : undefined
  const waitsFor = waits?.pay ?? (end.joint === 'ready' && left ? 'your moves' : undefined)
  // Joint moves already made, or not in the plan, have no row and no line.
  const line = left ? [onlyShow ? '' : 'Skipped ones stay on Home.', bank ? ticksText(bank, toShow.length) : ''].filter(Boolean).join(' ') : ready ? 'The joint pot moves are ready.' : waits ? `${waits.line}. They’ll be on Home as soon as it’s confirmed.` : undefined
  return <>
    <div className="funnel-done-head">
      {!left && <Seal className="funnel-seal"/>}
      <h1 tabIndex={-1} aria-describedby={line ? lineId : undefined}>{left ? `${left} of your moves ${bank && onlyShow ? `${left === 1 ? 'isn’t' : 'aren’t'} in ${bank} yet` : `${left === 1 ? 'is' : 'are'} still to ${north.active ? 'make' : 'send'}`}` : 'Your moves are done'}</h1>
      {line && <p className="funnel-lede" id={lineId}>{line}</p>}
    </div>
    {(steps.length > 0 || ready || waitsFor) && <ul className="funnel-list funnel-list--done card">
      {steps.map(step => {
        const made = !stepOpen(step) || alreadyCovered(step)
        return <li key={step.id} className={made ? 'is-done' : undefined}>
          <span>{made ? <CircleCheck {...contentIcon}/> : <Circle {...contentIcon}/>}</span>
          <span><strong>{pounds(movedApart(document, step, check.moved(month))?.pence ?? movePence(step))}</strong> to {moveTo(document, step)}</span>
          <span className="supporting">{isNorths(north.of(step.id)) && north.list.button?.kind === 'moving' ? 'Moving' : stateOf(step)}</span>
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
        <button type="button" className="button button--quiet" onClick={onHome}>Back to Home</button>
      </> : <button type="button" className="button button--primary" onClick={onHome}>Back to Home</button>}
    </div>
  </>
}
