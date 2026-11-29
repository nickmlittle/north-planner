import type { BudgetDocument } from '../domain/budgetDocument'
import { transactionsWaiting } from '../domain/cardSorting'
import type { ReviewFlow as Flow, ReviewStepId } from '../domain/reviewFlow'
import { dayOf, pounds, waitedFor, waitingReason } from './spendingFormat'

/** Each step's line on the rail: "Last Wed 25 Nov", "3 to check · 5 to sort", "£849.50 to move", "After Sort". */
export function stepStatus(document: BudgetDocument, flow: Flow, id: ReviewStepId, today: string): string {
  const parts = (check: number, sort: number) => [check && `${check} to check`, sort && `${sort} to sort`].filter(Boolean).join(' · ')
  if (id === 'bring-in') return flow.bringIn.importedToday ? `${flow.bringIn.last!.added} new · today` : flow.bringIn.upToDateToday ? 'Up to date · today' : flow.bringIn.last ? `Last ${dayOf(flow.bringIn.last.at)}` : 'Nothing yet'
  if (id === 'refunds') return parts(flow.refunds.toCheck.length + flow.refunds.toCancel.length, flow.refunds.toSort.length) || 'Nothing to check'
  if (id === 'sort') return parts(flow.sort.toCheck.length, flow.sort.toSort.length) || 'All sorted'
  if (id === 'waiting') {
    if (!flow.waiting.length) return 'None waiting'
    const groups = transactionsWaiting(document)
    return groups.length === 1 ? `${flow.waiting.length} · ${waitingReason(document, groups[0]!.on)}` : `${flow.waiting.length} · oldest ${waitedFor(flow.waiting.reduce((min, row) => row.waiting!.at < min ? row.waiting!.at : min, flow.waiting[0]!.waiting!.at), today)}`
  }
  if (id === 'set-aside') {
    if (!flow.setAside || flow.setAside.locked) return 'After Sort'
    const pence = flow.setAside.rows.reduce((sum, row) => sum + row.pence, 0)
    return flow.setAside.rows.length ? pence < 0 ? `${pounds(-pence)} back out` : `${pounds(pence)} to move` : 'Nothing to move'
  }
  return flow.checkPot?.done ? 'Matches' : flow.setAside && (flow.setAside.locked || flow.setAside.rows.length) ? 'After Set aside' : 'To check'
}

