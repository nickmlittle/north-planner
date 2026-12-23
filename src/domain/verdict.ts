import type { BudgetDocument } from './budgetDocument'
import { monthSpending } from './cardSpending'
import type { BudgetDestination } from './monthlyBudget'
import { withPotLeft } from './potLeft'
import { aheadText, overText } from '../formatting/paceLabels'
import { formatGBP } from '../formatting/money'
import { formatMonth } from '../formatting/month'

/**
 * The month in one line, from its Tracked pots: the pots over first (worst first), then those ahead of pace, then
 * the rest together as on track: "Groceries £12.83 over. Going out and Dining on track." The Upload result shows this after an import. On an overlap day (`named`) it opens with
 * the month and gives each remaining pot's Left. A future month, or no Tracked pot with anything planned or spent: none.
 */
export function verdict(document: Pick<BudgetDocument, 'budget' | 'card' | 'household'>, month: string, today: string, nameDestination: (destination: BudgetDestination) => string, named = false): string | undefined {
  const figures = monthSpending(document, month, today)
  if (figures.when === 'future') return undefined
  const shortName = (destination: BudgetDestination) => nameDestination(destination).split(' · ')[0]!
  const tracked = figures.rows.filter(row => row.kind === 'tracked' && row.destination.kind === 'pot' && ['over', 'ahead', 'on-track', 'left'].includes(row.status))
  const care = tracked.filter(row => row.needsCare).sort((a, b) => a.status === b.status ? (a.status === 'over' ? a.leftPence - b.leftPence : (b.aheadPence ?? 0) - (a.aheadPence ?? 0)) : a.status === 'over' ? -1 : 1)
  const fine = tracked.filter(row => !row.needsCare)
  const joinNames = (names: string[]) => names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]!
  const sentences = [
    ...care.map(row => `${shortName(row.destination)} ${row.status === 'over' ? overText(-row.leftPence) : row.paceBasis === 'estimate' ? aheadText(row.aheadPence ?? 0, 'estimate') : `${aheadText(row.aheadPence ?? 0)} of pace`}`),
    ...!fine.length ? [] : named ? fine.map(row => `${shortName(row.destination)} ${formatGBP(withPotLeft(document, row, month, today).leftPence / 100)} left`) : [`${joinNames(fine.map(row => shortName(row.destination)))} on track`],
  ]
  return sentences.length ? `${named ? `${formatMonth(month).split(' ')[0]}: ` : ''}${sentences.join('. ')}.` : undefined
}
