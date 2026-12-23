import { useMemo } from 'react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { cardLoop } from '../domain/cardLoop'
import { transactionsToSort } from '../domain/cardSorting'
import { cardTracker, localDate } from '../domain/cardTracker'
import { homeBadge, householdState } from '../domain/householdState'
import { movesAreStale } from '../domain/moves'
import type { NamedMove } from '../domain/bankMoveNames'
import { useMovesToExplain } from './explain'
import { useBankCheck } from './useBankCheck'
import { useViewerPerson } from './transferPerson'

/**
 * The numbers beside the nav's destinations. Home: `homeBadge`, the tasks for the viewer (the
 * signed-in adult, else this device's choice, `north.transferPerson`) and those with no owner that are undated or due
 * within 3 days; a shared device (`both`) counts them all. Spending: transactions to sort.
 */
export type NavCounts = { home?: number; spending?: number }

export function navCounts(document: BudgetDocument, today = localDate(), person = 'both', stalePots?: ReadonlySet<string>, explain?: readonly NamedMove[]): NavCounts {
  const toSort = transactionsToSort(cardTracker(document)).length
  const home = document.workflow.setupComplete ? homeBadge(householdState(document, today, person, { stalePots, explain }), person, today) : 0
  return { ...home ? { home } : {}, ...toSort ? { spending: toSort } : {} }
}

export function useNavCounts(document: BudgetDocument): NavCounts {
  const person = useViewerPerson(document.household.adults.map(adult => adult.id))
  const { stale } = useBankCheck(document, localDate())
  const explain = useMovesToExplain(document, localDate())
  return useMemo(() => navCounts(document, localDate(), person, stale, explain), [document, person, stale, explain])
}

/** The card's loop (`cardLoop`), worked out once per document, with nothing to move while that rests on a bank that can't be asked. */
export function useCardLoop(document: BudgetDocument, today = localDate()) {
  const { stale } = useBankCheck(document, today)
  return useMemo(() => {
    const loop = cardLoop(document, today)
    return loop && movesAreStale(document, today, stale) ? { ...loop, toMovePence: 0 } : loop
  }, [document, today, stale])
}
