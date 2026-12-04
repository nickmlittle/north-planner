import type { BudgetDocument } from '../domain/budgetDocument'
import { shiftMonth } from '../domain/cardTracker'
import type { ClosePlan } from '../domain/monthStages'
import type { MonthSummary } from '../domain/monthSummary'
import { formatMonth } from '../formatting/month'
import { destinationNamer } from './cardLabels'
import { dayOf, pounds } from './spendingFormat'

const monthName = (month: string) => formatMonth(month).split(' ')[0]!

/** "+£18.20 in Groceries": what changed since the close, one destination at a time (K5). */
export function changedText(document: BudgetDocument, plan: Pick<ClosePlan, 'changedSinceClosed'>): string {
  const destination = destinationNamer(document)
  const named = (row: ClosePlan['changedSinceClosed'][number]) => row.destination.kind === 'pot' ? document.budget.pots.find(pot => pot.id === (row.destination as { potId: string }).potId)?.name ?? destination(row.destination) : destination(row.destination)
  return plan.changedSinceClosed.map(row => { const diff = row.nowPence - row.closedPence; return `${diff < 0 ? '−' : '+'}${pounds(Math.abs(diff))} in ${named(row)}` }).join(' · ')
}

/**
 * "How November went" in words (sections plan §1.4): each pot that went over and what covered it, each with money left
 * and where it stayed, then who closed it. "Groceries £24.10 over, covered from Monzo Joint. Going out £41.20 left,
 * stayed in Going out. Closed Mon 4 Jan by Ada."
 */
export function wentText(document: BudgetDocument, summary: MonthSummary): string {
  const destination = destinationNamer(document)
  const nextName = monthName(shiftMonth(summary.month, 1))
  const over = summary.covers.map(row => `${row.name} ${pounds(row.pence)} over, covered from ${row.source.kind === 'next-month' ? `${nextName}’s ${row.name}` : destination(row.source)}`)
  const left = summary.leftovers.map(row => `${row.name} ${pounds(row.leftPence)} left, stayed in ${row.name}`)
  const by = summary.closedBy && document.household.adults.find(adult => adult.id === summary.closedBy)?.name
  return [...over, ...left, `Closed ${dayOf(summary.closedAt)}${by ? ` by ${by}` : ''}`].map(sentence => `${sentence}.`).join(' ')
}
