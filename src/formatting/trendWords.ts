import type { PotTrend } from '../domain/spendingTrend'
import { formatGBP, formatGBPWhole } from './money'
import { monthName } from './month'

/** Whole pounds, for an estimate or a gap: "about £226". */
const whole = (pence: number) => formatGBPWhole(Math.round(pence / 100))

/**
 * A pot's sentence in its panel: where it is heading (or how it stands against an even pace), then what usually
 * happens or how many days are left. Empty before anything is recorded in the month.
 */
export function potSentence(trend: PotTrend): string {
  const { runningPence, comparisonPence, comparison, estimatePence, plannedPence, spentPence, heavy, close, overPence, ended, daysLeft } = trend
  if (runningPence.length < 2) return ''
  if (ended) {
    return plannedPence > 0 && Math.round(overPence / 100) > 0 ? `Ended ${whole(overPence)} over.` : `Ended at ${formatGBP(spentPence / 100)}${plannedPence > 0 ? ` of the ${whole(plannedPence)} plan` : ''}.`
  }
  // With no plan there is neither an estimate nor an even pace to speak of.
  if (plannedPence <= 0) return ''
  let lead: string
  if (estimatePence !== undefined) lead = `Heading for about ${whole(estimatePence)}${heavy ? `, ${whole(overPence)} over` : close ? ', close to plan' : ''}`
  else {
    const gap = Math.round(Math.abs(overPence) / 100)
    lead = gap < 1 ? 'On an even pace' : `${formatGBPWhole(gap)} ${overPence > 0 ? 'faster' : 'slower'} than an even pace`
  }
  if (comparison.kind === 'usual' && comparison.months.length) {
    const from = comparison.months.at(-1)!, to = comparison.months[0]!
    return `${lead}. Usually about ${whole(comparisonPence.at(-1) ?? 0)}, from ${monthName(from)} to ${monthName(to)}.`
  }
  return `${lead}${daysLeft > 0 ? `, with ${daysLeft} ${daysLeft === 1 ? 'day' : 'days'} left` : ''}.`
}
