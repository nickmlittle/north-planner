import { useMemo } from 'react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { cardLoop } from '../domain/cardLoop'
import { transactionsToSort } from '../domain/cardSorting'
import { cardTracker, localDate } from '../domain/cardTracker'
import { homeBadge, householdState } from '../domain/householdState'
import { useSharedEditing } from './sharedEditing'
import { useStoredTransferPerson, viewerPerson } from './transferPerson'

/**
 * The numbers beside the nav's destinations. Home: `homeBadge`, the tasks for the viewer (the
 * signed-in adult, else this device's choice, `north.transferPerson`) and those with no owner that are undated or due
 * within 3 days; a shared device (`both`) counts them all. Spending: transactions to sort.
 */
export type NavCounts = { home?: number; spending?: number }

export function navCounts(document: BudgetDocument, today = localDate(), person = 'both'): NavCounts {
  const toSort = transactionsToSort(cardTracker(document)).length
  const home = document.workflow.setupComplete ? homeBadge(householdState(document, today, person), person, today) : 0
  return { ...home ? { home } : {}, ...toSort ? { spending: toSort } : {} }
}

export function useNavCounts(document: BudgetDocument): NavCounts {
  const person = viewerPerson(useSharedEditing()?.adultId, useStoredTransferPerson(), document.household.adults.map(adult => adult.id))
  return useMemo(() => navCounts(document, localDate(), person), [document, person])
}

/** The card's loop for the sidebar line (`cardLoop`), worked out once per document. */
export function useCardLoop(document: BudgetDocument) {
  return useMemo(() => cardLoop(document, localDate()), [document])
}
