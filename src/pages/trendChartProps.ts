import type { ComponentProps } from 'react'
import type { TrendChart } from '../components/ui'
import type { PotTrend, SideTrend } from '../domain/spendingTrend'
import { formatGBP, formatGBPWhole } from '../formatting/money'
import { formatMonth, monthName } from '../formatting/month'

/**
 * What a month's chart draws, from a pot's or a side's trend: the line to the recorded day, where it is heading, how you
 * usually do and the plan. A pot with nothing in it (`empty`) isn't heading anywhere. A month that has ended has neither estimate nor recorded-day label. Pence throughout.
 */
export function trendChartProps(trend: PotTrend | SideTrend, name: string, month: string, empty = false): Omit<ComponentProps<typeof TrendChart>, 'size'> {
  const { runningPence, comparisonPence, comparison, estimatePence, plannedPence, spentPence, ended } = trend
  const name_ = monthName(month)
  const heading = !ended && !empty && estimatePence !== undefined && runningPence.length > 1 ? estimatePence : undefined
  const figures = [
    runningPence.length < 2 ? 'nothing recorded yet' : ended ? `ended at ${formatGBP(spentPence / 100)}` : `${formatGBP(spentPence / 100)} so far`,
    ...heading !== undefined ? [`heading for about ${formatGBPWhole(Math.round(heading / 100))}`] : [],
    `plan ${formatGBP(plannedPence / 100)}`,
  ]
  return {
    running: runningPence, comparison: comparisonPence, plan: plannedPence, length: comparisonPence.length - 1, month: name_,
    ...heading !== undefined ? { estimate: heading } : {},
    ...!ended && runningPence.length > 1 ? { recordedLabel: `${runningPence.length - 1} ${name_}` } : {},
    ...comparison.kind === 'usual' ? { comparisonLabel: 'usually' } : comparison.kind === 'month' ? { comparisonLabel: monthName(comparison.months[0]!) } : {},
    label: `${name}, ${formatMonth(month)}: ${figures.join(', ')}`,
  }
}
