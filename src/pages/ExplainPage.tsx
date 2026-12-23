import { useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { ChevronRight } from 'lucide-react'
import { contentIcon, EmptyState, PageHeader } from '../components/ui'
import { useToast } from '../components/ui/useToast'
import { answerKey } from '../domain/bankMoveAnswers'
import type { BudgetDocument } from '../domain/budgetDocument'
import { localDate } from '../domain/cardTracker'
import { moveWords } from '../domain/moveWords'
import { reviewFlow } from '../domain/reviewFlow'
import { longDayDate } from '../formatting/date'
import { useMovesToExplain } from '../state/explain'
import { useViewerPerson } from '../state/transferPerson'
import { MoveQuestion } from './MoveQuestion'
import { CHANGED_SINCE, madeUndo } from './placing'
import { spendingBasis } from './spendingFormat'
import './ExplainPage.css'

/** Moves to explain: every move the bank shows that North can't name and this person can say, each answered in "What was it?". */
export function ExplainPage({ document, setDocument, today = localDate() }: { document: BudgetDocument; setDocument: Dispatch<SetStateAction<BudgetDocument>>; today?: string }) {
  const moves = useMovesToExplain(document, today), viewer = useViewerPerson(document.household.adults.map(adult => adult.id))
  const [openKey, setOpenKey] = useState<string>()
  const { show, toast } = useToast(), list = useRef<HTMLElement>(null)
  const open = moves.find(move => answerKey(move) === openKey)
  return <div className="page-frame explain-page north-foundation">
    <PageHeader title="Moves to explain" titleText="Moves to explain" showTitle date={longDayDate(today)} basis={spendingBasis(reviewFlow(document, today)?.bringIn.through)}/>
    <section ref={list} tabIndex={-1} aria-label="Moves to explain">
      {moves.length ? <ul className="card">{moves.map(move => {
        const { what, place, date } = moveWords(document, move, viewer)
        return <li key={answerKey(move)} className="task"><button type="button" className="task-link" onClick={() => setOpenKey(answerKey(move))}>
          <span className="task-text"><span className="task-title">{what}</span><span className="task-meta supporting">{date} · {place}</span></span>
          <ChevronRight className="chevron" {...contentIcon}/>
        </button></li>
      })}</ul> : <EmptyState title="Nothing to explain">North asks here when it can’t tell what a move was.</EmptyState>}
    </section>
    {open && <MoveQuestion key={openKey} document={document} setDocument={setDocument} move={open} today={today} onClose={() => setOpenKey(undefined)}
      returnFocusTo={() => list.current?.querySelector('button') ?? list.current}
      onAnswered={(text, undo) => { setOpenKey(undefined); show(text, { label: 'Undo', onClick: () => { if (!madeUndo(setDocument, undo)) show(CHANGED_SINCE) } }) }}/>}
    {toast}
  </div>
}
