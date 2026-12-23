import { useState, type Dispatch, type SetStateAction } from 'react'
import { EmptyState, PageHeader } from '../components/ui'
import type { BudgetDocument } from '../domain/budgetDocument'
import { transactionsWaiting } from '../domain/cardSorting'
import { cardTracker, localDate } from '../domain/cardTracker'
import { goThroughStep, goThroughWithout, handleRow, startGoThrough, type GoThrough } from '../domain/goThrough'
import { reviewFlow } from '../domain/reviewFlow'
import { longDayDate } from '../formatting/date'
import { useSurprises } from '../state/surprises'
import { useCardLoop } from '../state/navCounts'
import { useViewerPerson } from '../state/transferPerson'
import { AnswerQuestion } from './AnswerQuestion'
import { SplitEditor } from './SplitEditor'
import { pounds, spendingBasis } from './spendingFormat'
import './QuestionsPage.css'

type Props = {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  /** Whose questions: the link's person, else this device's person, else the first person asked. */
  person?: string | null
  today?: string
  /** Make the moves: the Moves page, as Sort opens it. */
  onMoves: () => void
  now?: () => Date
}

/**
 * Your questions: the cardholder's own go-through, on their device, as a page ("Your questions · 1 of 2"). The queue
 * is fixed when the page opens, so the count never shifts. Once every row is gone through it ends with "All answered ·
 * £X to move" and Make the moves, as Sort does. A purchase the other adult is keeping a surprise is never a question, and
 * one that becomes a surprise while the page is open stops being one.
 */
export function QuestionsPage({ document, setDocument, person, today = localDate(), onMoves, now = () => new Date() }: Props) {
  const device = useViewerPerson(document.household.adults.map(adult => adult.id))
  const hidden = useSurprises()?.hidden
  const [queue, setGoing] = useState<GoThrough | null>(() => {
    const groups = transactionsWaiting(document).filter(group => group.on.kind === 'person')
    const wanted = person ?? (device === 'both' ? undefined : device)
    const group = groups.find(row => row.on.kind === 'person' && row.on.personId === wanted) ?? (wanted ? undefined : groups[0])
    if (!group) return null
    const queue = hidden ? goThroughWithout(document, startGoThrough(group), hidden) : startGoThrough(group)
    return queue.ids.length ? queue : null
  })
  // A question that becomes a surprise while the page is open leaves the queue too.
  const asked = queue && hidden?.size ? goThroughWithout(document, queue, hidden) : queue
  const going = asked?.ids.length ? asked : null
  const [splitting, setSplitting] = useState<string | null>(null)
  const loop = useCardLoop(document, today)
  const step = going && goThroughStep(document, going)
  const personId = going?.scope.on.kind === 'person' ? going.scope.on.personId : ''
  const goOn = (id: string) => setGoing(state => state && handleRow(state, id))
  const title = step ? `Your questions · ${step.position} of ${going!.ids.length}` : 'Your questions'
  const splittingRow = splitting ? cardTracker(document).transactions.find(row => row.id === splitting) : undefined

  const end = () => {
    // Still to answer: rows skipped, still asking this person. Talk it through waits too, but it's answered.
    const passed = cardTracker(document).transactions.filter(row => going!.ids.includes(row.id) && row.waiting)
    const still = passed.filter(row => row.waiting!.on.kind === 'person').length
    const talk = passed.filter(row => row.waiting!.on.kind === 'discuss').length
    const total = loop?.toMovePence ?? 0
    const lead = [still ? `${still} still to answer` : 'All answered', talk ? `${talk} to talk through` : ''].filter(Boolean).join(' · ')
    // As Sort's Moves step: the moves once nothing is left to sort, either way into or out of the Amex pot.
    const amount = total >= 0 ? `${pounds(total)} to move` : `${pounds(-total)} to move back out of the Amex pot`
    const toSort = loop?.toSort ?? 0
    return <div className="questions-end section">
      <p>{!total ? lead : toSort ? `${lead} · ${amount} so far. Sort the last ${toSort}, then make the moves.` : `${lead} · ${amount}`}</p>
      {!!total && !toSort && <button type="button" className="button button--primary" onClick={onMoves}>Make the moves</button>}
    </div>
  }

  return <div className="page-frame page-frame--reading questions-page north-foundation">
    <PageHeader title={title} titleText={title} showTitle date={longDayDate(today)} basis={spendingBasis(reviewFlow(document, today)?.bringIn.through)}/>
    {!going ? <EmptyState title="Nothing to answer">No questions for you.</EmptyState>
      : step ? <AnswerQuestion key={step.current.id} document={document} setDocument={setDocument} transaction={step.current} personId={personId} now={now}
        onAnswered={() => goOn(step.current.id)} onSkip={() => goOn(step.current.id)} onSplit={() => setSplitting(step.current.id)}/>
      : end()}
    {splittingRow && <SplitEditor document={document} setDocument={setDocument} transaction={splittingRow} now={now} onClose={() => setSplitting(null)}
      onSaved={() => { setSplitting(null); goOn(splittingRow.id) }}/>}
  </div>
}
