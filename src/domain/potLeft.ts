import { isClosed } from './bankMakes'
import { isFromBank } from './bankRecords'
import type { BudgetDocument } from './budgetDocument'
import { monthSpending, type DestinationSpending } from './cardSpending'
import { monthOf } from './cardTracker'
import { checkedOf, potBalance } from './potBalances'
import { potGroup } from './potKinds'

/**
 * What a spending pot has left, never more than it holds. The budget's figure misses money that left the pot without the
 * card, so when the bank gives the pot's balance, that balance less what's still to move to the Amex pot is the limit.
 * Screens show this figure. What counts as over, what carries over and any sum stay with `monthSpending`'s.
 */

type Doc = Pick<BudgetDocument, 'budget' | 'card' | 'household' | 'ticks'>

export type PotLeft = {
  /** What to show. The limit never takes it below zero, so below zero is over budget. */
  leftPence: number
  /** The budget's own figure, when the pot holds less than that. */
  budgetLeft?: number
  /** How much more the pot owes the Amex pot than it holds. */
  shortPence?: number
}

/** A pot whose budget has money over that it doesn't hold: some of it, all of it, or more than all of it. Over budget is over, whatever it holds. */
export function lowPot({ leftPence, budgetLeft, shortPence }: PotLeft): 'lowered' | 'empty' | 'short' | undefined {
  if (leftPence < 0) return undefined
  return shortPence ? 'short' : budgetLeft === undefined ? undefined : leftPence ? 'lowered' : 'empty'
}

/** Limits a budget's Left to what the pot holds: this month only, and only for a pot whose balance is the bank's reading. One closed there holds nothing, and is short of nothing. */
export function limitLeft(document: Omit<Doc, 'household'>, potId: string, leftPence: number, month: string, today: string): PotLeft {
  const checked = checkedOf(document, potId)
  if (!checked || !isFromBank(checked) || month !== monthOf(today) || potGroup(document, potId) !== 'tracked') return { leftPence }
  const { balancePence, waitingPence } = potBalance(document, potId, today)
  const holds = balancePence! - waitingPence
  return {
    ...leftPence > 0 && holds < leftPence ? { leftPence: Math.max(0, holds), budgetLeft: leftPence } : { leftPence },
    ...holds < 0 && !isClosed(document, potId) ? { shortPence: -holds } : {},
  }
}

/** A month's row with its Left limited to what the pot holds. An account's row is unchanged. */
export const withPotLeft = (document: Omit<Doc, 'household'>, row: DestinationSpending, month: string, today: string): DestinationSpending & PotLeft =>
  row.destination.kind === 'pot' ? { ...row, ...limitLeft(document, row.destination.potId, row.leftPence, month, today) } : row

/** The pots that hold nothing to spend in a month, and how short any is. */
export function emptyPots(document: Doc, month: string, today: string): Map<string, { shortPence?: number }> {
  if (month !== monthOf(today) || !document.budget.pots.some(pot => { const checked = checkedOf(document, pot.id); return checked && isFromBank(checked) })) return new Map()
  return new Map(monthSpending(document, month, today).rows.flatMap(row => {
    if (row.destination.kind !== 'pot') return []
    const left = withPotLeft(document, row, month, today), low = lowPot(left)
    return low === 'short' ? [[row.destination.potId, { shortPence: left.shortPence! }] as const] : low === 'empty' ? [[row.destination.potId, {}] as const] : []
  }))
}

/** One pot's Left for a month. */
export function potLeft(document: Doc, potId: string, month: string, today: string): PotLeft {
  return limitLeft(document, potId, monthSpending(document, month, today).rows.find(row => row.key === `pot:${potId}`)?.leftPence ?? 0, month, today)
}
