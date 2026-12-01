import { useMemo } from 'react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { transactionsToSort } from '../domain/cardSorting'
import { cardTracker, localDate } from '../domain/cardTracker'
import { homeBadge, householdState } from '../domain/householdState'

/**
 * The numbers beside the nav's destinations. Home: `homeBadge` (audit 9, D9), the tasks for this device's person and
 * Either of you that are undated or due within 3 days; a shared device (`both`, until PR 6) counts them all. Spending:
 * transactions to sort.
 */
export type NavCounts = { home?: number; spending?: number }

export function navCounts(document: BudgetDocument, today = localDate()): NavCounts {
  const toSort = transactionsToSort(cardTracker(document)).length
  const home = document.workflow.setupComplete ? homeBadge(householdState(document, today, 'both'), 'both', today) : 0
  return { ...home ? { home } : {}, ...toSort ? { spending: toSort } : {} }
}

export function useNavCounts(document: BudgetDocument): NavCounts {
  return useMemo(() => navCounts(document), [document])
}
