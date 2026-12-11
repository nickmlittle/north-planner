import { useState, type Dispatch, type SetStateAction } from 'react'
import { EmptyState, PageHeader } from '../components/ui'
import type { BudgetDocument } from '../domain/budgetDocument'
import { cardLoop } from '../domain/cardLoop'
import { transactionsWaiting } from '../domain/cardSorting'
import { cardTracker, localDate } from '../domain/cardTracker'
import { goThroughCounts, goThroughStep, handleRow, startGoThrough, type GoThrough } from '../domain/goThrough'
import { devicePerson, useStoredTransferPerson } from '../state/transferPerson'
import { AnswerQuestion } from './AnswerSheet'
import { SplitEditor } from './SplitEditor'
import { pounds } from './spendingFormat'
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
 * £X to move" and Make the moves, as Sort does.
 */
export function QuestionsPage({ document, setDocument, person, today = localDate(), onMoves, now = () => new Date() }: Props) {
  const device = devicePerson(useStoredTransferPerson(), document.household.adults.map(adult => adult.id))
  const [going, setGoing] = useState<GoThrough | null>(() => {
    const groups = transactionsWaiting(document).filter(group => group.on.kind === 'person')
    const wanted = person ?? (device === 'both' ? undefined : device)
    const group = groups.find(row => row.on.kind === 'person' && row.on.personId === wanted) ?? (wanted ? undefined : groups[0])
    return group ? startGoThrough(group) : null
  })
  const [splitting, setSplitting] = useState<string | null>(null)
  const step = going && goThroughStep(document, going)
  const personId = going?.scope.on.kind === 'person' ? going.scope.on.personId : ''
  const goOn = (id: string) => setGoing(state => state && handleRow(state, id))
  const title = step ? `Your questions · ${step.position} of ${going!.ids.length}` : 'Your questions'
  const splittingRow = splitting ? cardTracker(document).transactions.find(row => row.id === splitting) : undefined

  const end = () => {
    const counts = goThroughCounts(document, going!)
    const toMove = cardLoop(document, today)?.toMovePence ?? 0
    const lead = counts.waiting ? `${counts.waiting} still to answer` : 'All answered'
    return <div className="questions-end">
      <p>{toMove > 0 ? `${lead} · ${pounds(toMove)} to move` : lead}</p>
      {toMove > 0 && <button type="button" className="primary-button" onClick={onMoves}>Make the moves</button>}
    </div>
  }

  return <div className="page-frame page-frame--reading questions-page">
    <PageHeader title={title} titleText={title}/>
    {!going ? <EmptyState title="Nothing to answer">No questions for you.</EmptyState>
      : step ? <AnswerQuestion key={step.current.id} document={document} setDocument={setDocument} transaction={step.current} personId={personId} now={now}
        onAnswered={() => goOn(step.current.id)} onSkip={() => goOn(step.current.id)} onSplit={() => setSplitting(step.current.id)}/>
      : end()}
    {splittingRow && <SplitEditor document={document} setDocument={setDocument} transaction={splittingRow} now={now} onClose={() => setSplitting(null)}
      onSaved={() => { setSplitting(null); goOn(splittingRow.id) }}/>}
  </div>
}
