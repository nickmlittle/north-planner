import { useId } from 'react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { fundedWords, madeWords, type Ending, type TransfersEnd } from '../domain/transfersRun'
import { Seal } from '../components/ui'
import { monthName } from '../formatting/month'

/** The last screen of Do my transfers: the month is funded, or the joint pot moves are made and someone's own aren't all sent. */
export function MonthEnd({ document, month, today, viewer, ending, end, onHome }: {
  document: BudgetDocument
  month: string
  today: string
  viewer: string
  ending: Ending
  end: TransfersEnd
  onHome: () => void
}) {
  const lineId = useId()
  const funded = ending === 'funded'
  // The same words as Home's funded card.
  const { shares, nextPay } = fundedWords(document, month, viewer, today)
  const made = end.joint === 'made'
  const facts = [shares ? `${shares}${made ? ', and the joint pot moves are made' : ''}.` : made ? 'The joint pot moves are made.' : '', nextPay ? `Next payday is ${nextPay}.` : ''].filter(Boolean).join(' ')
  const line = funded ? facts : `${monthName(month)} is funded ${madeWords(document, end)}.`
  return <>
    {/* Only on a funded month: a big tick on any other would read as funded. */}
    <div className="funnel-done-head">
      {funded && <Seal className="funnel-seal"/>}
      <h1 tabIndex={-1} aria-describedby={line ? lineId : undefined}>{funded ? `${monthName(month)} is funded` : 'Joint pot moves are made'}</h1>
      {line && <p className="funnel-lede" id={lineId}>{line}</p>}
    </div>
    <div className="funnel-actions">
      <button type="button" className="button button--primary" onClick={onHome}>Back to Home</button>
    </div>
  </>
}
