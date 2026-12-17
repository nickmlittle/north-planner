import type { DestinationSpending } from '../domain/cardSpending'
import type { SpendingPot } from '../domain/householdState'
import type { PotLine } from '../domain/sectionsModel'
import { formatMonth } from '../formatting/month'
import type { PotBar } from './PotTracker'
import { pounds } from './spendingFormat'

const monthName = (month: string) => formatMonth(month).split(' ')[0]!

/** A pot's line in words: what's left or over, spare, the balance, or moved in, read from `householdState`'s pots. */
export function potLineText(line: PotLine, month: string): string {
  const { answer } = line
  if (line.kind === 'tracked') {
    const left = answer.left ?? 0
    if (left < 0) return `${pounds(-left)} over`
    return line.tone === 'not-started' ? `${pounds(left)} left · nothing spent yet` : `${pounds(left)} left`
  }
  if (line.kind === 'carry') {
    const due = answer.billsDue ?? 0
    if (answer.spare === undefined) return due ? `${pounds(due)} due before payday · not checked yet` : 'Not checked yet'
    if (answer.spare < 0) return `${pounds(-answer.spare)} short of ${pounds(due)} due before payday`
    return due ? `${pounds(answer.spare)} spare after ${pounds(due)} due before payday` : `${pounds(answer.spare)} spare`
  }
  if (line.kind === 'saveup') {
    const parts = [answer.balance !== undefined ? pounds(answer.balance) : '', answer.inThisMonth ? `+${pounds(answer.inThisMonth)} in ${monthName(month)}` : '']
    return parts.filter(Boolean).join(' · ') || `Nothing in ${monthName(month)}`
  }
  return [`${pounds(answer.inThisMonth ?? 0)} in`, answer.onCard ? `${pounds(answer.onCard)} on the Amex` : ''].filter(Boolean).join(' · ')
}

/** How a tracked pot ended another month, from that month's figures, never today's balances: "£24.10 over", "£474.10 of £450.00 spent". */
export function endedPot(row: Pick<DestinationSpending, 'spentPence' | 'takenPence' | 'plannedPence' | 'leftPence'> | undefined): { figure: string; meta: string; over: boolean; bar?: PotBar } {
  if (!row) return { figure: 'Nothing spent', meta: 'Nothing planned', over: false }
  const { leftPence: left, plannedPence: planned } = row
  return {
    figure: left < 0 ? `${pounds(-left)} over` : `${pounds(left)} left`, meta: `${pounds(row.spentPence + row.takenPence)} of ${pounds(planned)} spent`, over: left < 0,
    ...planned > 0 ? { bar: { left: Math.max(0, left) / planned } } : {},
  }
}

/** Home's pot figure: "£109.60 left", "£12.83 over", or on the overlap the new month's plan, "£420.00". */
export const figureText = (pot: Pick<SpendingPot, 'figure'>) => pot.figure.kind === 'over' ? `${pounds(pot.figure.pence)} over` : pot.figure.kind === 'overlap' ? pounds(pot.figure.pence) : `${pounds(pot.figure.pence)} left`
