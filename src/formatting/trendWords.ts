import type { PotTrend, SideTrend } from '../domain/spendingTrend'
import { formatGBP, formatGBPWhole } from './money'
import { monthName } from './month'

/** Whole pounds, for an estimate or a gap: "about £226". */
const whole = (pence: number) => formatGBPWhole(Math.round(pence / 100))

/** Exact pounds, without the pence when there are none: "£1,470", "£59.50". */
const pounds = (pence: number) => formatGBP(pence / 100).replace(/\.00$/, '')

/** Where a pot is heading, or how it stands against an even pace. Empty with nothing recorded, or no plan to judge by. */
function lead({ runningPence, estimatePence, plannedPence, heavy, close, overPence }: PotTrend): string {
  if (runningPence.length < 2 || plannedPence <= 0) return ''
  if (estimatePence !== undefined) return `Heading for about ${whole(estimatePence)}${heavy ? `, ${whole(overPence)} over` : close ? ', close to plan' : ''}`
  const gap = Math.round(Math.abs(overPence) / 100)
  return gap < 1 ? 'On an even pace' : `${formatGBPWhole(gap)} ${overPence > 0 ? 'faster' : 'slower'} than an even pace`
}

/** A pot's line under its name: where it is heading, how it ended, or its pace. Empty when there is nothing to say. */
export function potLine(trend: PotTrend): string {
  if (trend.runningPence.length < 2 || trend.plannedPence <= 0) return ''
  if (trend.ended) {
    const gap = Math.round(Math.abs(trend.overPence) / 100)
    return gap < 1 ? 'Ended on plan' : `Ended ${formatGBPWhole(gap)} ${trend.overPence > 0 ? 'over' : 'under'}`
  }
  return lead(trend)
}

/**
 * A pot's sentence in its panel: where it is heading (or how it stands against an even pace), then what usually
 * happens or how many days are left. Empty before anything is recorded in the month.
 */
export function potSentence(trend: PotTrend): string {
  const { runningPence, comparisonPence, comparison, plannedPence, spentPence, overPence, ended, daysLeft } = trend
  if (runningPence.length < 2) return ''
  if (ended) {
    return plannedPence > 0 && Math.round(overPence / 100) > 0 ? `Ended ${whole(overPence)} over.` : `Ended at ${pounds(spentPence)}${plannedPence > 0 ? ` of the ${whole(plannedPence)} plan` : ''}.`
  }
  // With no plan there is neither an estimate nor an even pace to speak of.
  const head = lead(trend)
  if (!head) return ''
  if (comparison.kind === 'usual' && comparison.months.length) {
    const from = comparison.months.at(-1)!, to = comparison.months[0]!
    return `${head}. Usually about ${whole(comparisonPence.at(-1) ?? 0)}, from ${monthName(from)} to ${monthName(to)}.`
  }
  return `${head}${daysLeft > 0 ? `, with ${daysLeft} ${daysLeft === 1 ? 'day' : 'days'} left` : ''}.`
}

type SectionWords = {
  /** The month's name: "December". */
  month: string
  /** The last recorded day, in full ("19 December"), for a month with nothing recorded yet. */
  recorded?: string
  /** Whose money it is: "Household", "Yours" or a name. */
  name: string
  /** The first pot running heavy, when one is named. */
  heavyPot?: { name: string; trend: PotTrend }
  /** The card's name, for what is missing while the upload is behind: "Amex". */
  card?: string
  /** The side's pots with spending and no plan, named as a list: "Gifts", "Gifts and Taxis". */
  unplanned?: string
}

/**
 * A section's sentence: what its status rests on. Recorded figures are exact; an estimate is rounded and says "about".
 * It covers a month with nothing recorded, one that has ended, and the current month with or without an estimate.
 */
export function sectionSentence(side: SideTrend, { month, recorded, name, heavyPot, card, unplanned }: SectionWords): string {
  const { runningPence, comparisonPence, comparison, estimatePence, plannedPence, spentPence, heavy, close, overPence, ended, toSortPence, missingDays } = side
  if (runningPence.length === 0) return `Nothing recorded for ${month} yet${recorded ? ` · spending recorded to ${recorded}` : ''}`
  const so = formatGBP(spentPence / 100)
  if (ended) {
    const exact = pounds(spentPence)
    if (plannedPence <= 0) return `Ended at ${exact}.`
    return Math.round(overPence / 100) > 0 ? `Ended at ${exact}: ${whole(overPence)} over the ${whole(plannedPence)} plan.` : `Ended at ${exact} of the ${whole(plannedPence)} plan.`
  }
  const parts: string[] = []
  const plan = `the ${whole(plannedPence)} plan`
  if (plannedPence <= 0) parts.push(`${so} so far.`)
  else if (estimatePence !== undefined) parts.push(`${so} so far, heading for about ${whole(estimatePence)}${heavy ? `: ${whole(overPence)} over ${plan}` : close ? `, close to ${plan}` : ` of ${plan}`}.`)
  else {
    const gap = Math.round(Math.abs(overPence) / 100)
    parts.push(`${so} so far, ${gap < 1 ? 'on an even pace' : `${formatGBPWhole(gap)} ${overPence > 0 ? 'faster' : 'slower'} than an even pace`}.`)
  }
  // Over plan with money in pots that have none: say where it is, as Home does.
  if (heavy && unplanned && side.unplanned.pence > 0) parts.push(unplannedWords(unplanned, side.unplanned.potIds.length, side.unplanned.pence))
  if (!heavy && heavyPot) parts.push(estimatePence !== undefined ? `${heavyPot.name} could go over by about ${whole(heavyPot.trend.overPence)}.` : `${heavyPot.name} is ${potLine(heavyPot.trend)}.`)
  if (side.sortTips) parts.push(`The ${formatGBP(toSortPence / 100)} still to sort could take ${name === 'Yours' ? 'you' : name} over.`)
  if (estimatePence !== undefined && comparison.kind === 'usual' && comparison.months.length) {
    const from = monthName(comparison.months.at(-1)!), to = monthName(comparison.months[0]!)
    const difference = Math.round(estimatePence / 100) - Math.round((comparisonPence.at(-1) ?? 0) / 100)
    parts.push(Math.abs(difference) < 10 ? `About what you usually spend, from ${from} to ${to}.` : `About ${formatGBPWhole(Math.abs(difference))} ${difference < 0 ? 'less' : 'more'} than usual, from ${from} to ${to}.`)
  }
  // What the Not up to date status rests on (a section with its own status keeps it), without repeating the date the page header gives.
  if (card && side.status === 'stale' && missingDays > 0) parts.push(`${missingDays} ${missingDays === 1 ? 'day' : 'days'} of ${card} spending ${missingDays === 1 ? 'isn’t' : 'aren’t'} in yet.`)
  return parts.join(' ')
}

/** A linked pot with nothing to spend, in place of where it's heading: "£30.00 short". */
export const emptyLine = (shortPence?: number) => shortPence ? `${formatGBP(shortPence / 100)} short` : 'Nothing left to spend'
/** The same in a section's sentence: "Spending is £30.00 short." */
export const shortWords = (name: string, shortPence: number) => `${name} is ${emptyLine(shortPence)}.`

/** Money in pots with no plan, which a section's figures count: "£90.00 went on Gifts, which has no plan." */
export const unplannedWords = (names: string, count: number, pence: number) => `${formatGBP(pence / 100)} went on ${names}, which ${count === 1 ? 'has' : 'have'} no plan.`

/** A side heading over its plan when none of its pots is on its own: "Spending is heading about £27 over plan." */
export const sideOverWords = ({ estimatePence, overPence }: Pick<SideTrend, 'estimatePence' | 'overPence'>) =>
  estimatePence !== undefined ? `Spending is heading about ${whole(overPence)} over plan.` : `Spending is ${whole(overPence)} faster than an even pace.`

/** A side's bills in one quiet line: "Fixed costs £1,470 of £1,640 paid · 2 to come", or "Fixed costs £59 paid" once all are. Empty with none. */
export function fixedCostsLine({ paidPence, allPence, toCome }: SideTrend['fixedCosts']): string {
  if (allPence <= 0) return ''
  return toCome > 0 ? `Fixed costs ${pounds(paidPence)} of ${pounds(allPence)} paid · ${toCome} to come` : `Fixed costs ${pounds(allPence)} paid`
}

/** What was spent from a savings pot: "Spent from Holidays · £640". */
export const savingsLine = (name: string, pence: number) => `Spent from ${name} · ${pounds(pence)}`

/** The sort task's line: what of this month is still out of its figures. */
export const stillToSort = (month: string, pence: number) => `${formatGBP(pence / 100)} isn’t in ${monthName(month)}’s figures yet`
