import type { BudgetDocument } from '../domain/budgetDocument'
import { destinationKey, sameDestination } from '../domain/cardTracker'
import type { BudgetDestination } from '../domain/monthlyBudget'
import { holdsEnough, type TopUpSource } from '../domain/topUp'

/** Where money for a short pot is to come from, so far. `pick` is a source's key, `choosing` the select in place of the usual cover, and `split` the picker, where the amount can be lowered, once it's in use: until then the source's balance decides. */
export type CoverChoice = { pick?: string; choosing?: boolean; split?: boolean }

/**
 * What to show for a choice: the usual cover as one line, one select, or the picker. The picker takes over when North
 * knows the source holds too little, unless the amount is `held`, as someone may be at their bank with it.
 */
export function coverView({ sources, usual, pence, choice, held }: { sources: readonly TopUpSource[]; usual?: BudgetDestination; pence: number; choice: CoverChoice; held?: boolean }) {
  const usually = sources.find(row => sameDestination(row.source, usual))
  const key = choice.pick ?? (usually && destinationKey(usually.source))
  const selected = sources.find(row => destinationKey(row.source) === key)
  const split = choice.split ?? (!held && !!selected && !holdsEnough(selected, pence))
  return { usually, selected, split, suggested: !split && !choice.choosing && !!usually && selected === usually }
}

/** Whose money a source is, when it's on another side from the short pot. */
export function moneyOf({ household }: Pick<BudgetDocument, 'household'>, row: TopUpSource, own: TopUpSource['side'], person: string | undefined): string {
  return row.side === own ? '' : row.side === 'household' ? 'household money' : row.side === person ? 'your money' : `${household.adults.find(adult => adult.id === row.side)?.name ?? 'Someone'}’s money`
}
