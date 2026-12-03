import type { SortFlow } from '../domain/reviewFlow'
import { pounds } from './spendingFormat'

/** The task's sentence (sections plan §1.3): "Today's 15 from Amex · 11 to check · 4 to sort", or "All sorted · …". */
export function sortHeadline(flow: SortFlow): string {
  if (flow.allSorted) return ['All sorted', toMoveText(flow)].filter(Boolean).join(' · ')
  const counts = [flow.placed.length && `${flow.placed.length} to check`, flow.toSort.length && `${flow.toSort.length} to sort`].filter(Boolean)
  return [flow.added !== undefined ? `Today’s ${flow.added} from ${flow.card.name}` : flow.card.name, ...counts].join(' · ')
}
export const toMoveText = (flow: SortFlow) => flow.toMovePence && flow.toMovePence > 0 ? `${pounds(flow.toMovePence)} to move whenever it suits` : ''

