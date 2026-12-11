import type { Dispatch, SetStateAction } from 'react'
import { EmptyState, PageHeader } from '../components/ui'
import type { BudgetDocument } from '../domain/budgetDocument'
import { localDate } from '../domain/cardTracker'
import { movesModel } from '../domain/moves'
import { pounds } from './spendingFormat'

type Props = {
  document: BudgetDocument
  setDocument: Dispatch<SetStateAction<BudgetDocument>>
  /** Back to whatever opened Moves. */
  onDone: () => void
  today?: string
}

/** Moves (docs/card-tracker-rules.md, "Moves"): the money to move into the Amex pot, grouped by account. */
export function MovesPage({ document, today = localDate() }: Props) {
  const model = movesModel(document, today)
  const title = model.totalPence > 0 ? `Move ${pounds(model.totalPence)} into the Amex pot` : 'Moves'
  return <div className="page-frame page-frame--reading moves-page">
    <PageHeader title={title} titleText="Moves"/>
    {!model.accounts.length && !model.backTo.length && <EmptyState title="Nothing to move">Everything sorted is already in the Amex pot.</EmptyState>}
  </div>
}
