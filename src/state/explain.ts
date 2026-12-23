import { useMemo } from 'react'
import type { NamedMove } from '../domain/bankMoveNames'
import type { BudgetDocument } from '../domain/budgetDocument'
import { movesToExplain } from '../domain/moveQuestions'
import { useBank } from './bank'
import { useViewerPerson } from './transferPerson'

const NONE: readonly NamedMove[] = []

/** The bank's moves this person is asked about, oldest first. None without a bank. */
export function useMovesToExplain(document: BudgetDocument, today: string): readonly NamedMove[] {
  const data = useBank()?.data, viewer = useViewerPerson(document.household.adults.map(adult => adult.id))
  return useMemo(() => data ? movesToExplain(document, data, today, viewer) : NONE, [document, data, today, viewer])
}
