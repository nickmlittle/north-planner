import type { BudgetDocument } from '../domain/budgetDocument'
import { splitLabel } from '../domain/cardSplits'
import type { CardTransaction } from '../domain/cardTracker'
import type { Placed, PlacedWhy } from '../domain/reviewFlow'
import type { SortPot } from '../domain/sortPreview'
import { shortDate } from '../formatting/date'
import { formatMonth } from '../formatting/month'
import type { SortNames } from './sortDestinations'
import { cardLabel, pounds } from './spendingFormat'

export const monthName = (month: string) => formatMonth(month).split(' ')[0]!

/** "£591.37 to move into the Amex pot", or back out of it when refunds outweigh the spending. */
export const direction = (pence: number) => pence < 0 ? 'back out of the Amex pot' : 'into the Amex pot'

/** "£74.40 left", "£9.00 over". With spending missing, what's left is a ceiling and what's over is a floor. */
export function potFigure(pot: SortPot, stale: boolean): string {
  if (pot.kind === 'unplanned') return 'Nothing planned'
  if (pot.kind === 'held') return pot.sparePence === undefined ? 'Not checked' : pot.sparePence < 0 ? `${pounds(-pot.sparePence)} short` : `${pounds(pot.sparePence)} spare`
  if (pot.shortPence) return `${stale ? 'At least ' : ''}${pounds(pot.shortPence)} short`
  return pot.leftPence < 0 ? `${stale ? 'At least ' : ''}${pounds(-pot.leftPence)} over` : `${stale ? 'Up to ' : ''}${pounds(pot.leftPence)} left`
}

/** What one placement does to its pot, in a line: "Treats · Yours: £25.00 left of £120.00 after this". */
export function potEffect(pot: SortPot, name: string, stale: boolean): string {
  const figure = potFigure(pot, stale)
  const month = pot.gone === undefined ? ` in ${monthName(pot.month)}` : ''
  if (pot.kind === 'held') return pot.sparePence === undefined ? '' : `${name}: ${figure} after this`
  if (pot.shortPence) return `${name}: ${figure[0]!.toLocaleLowerCase('en-GB')}${figure.slice(1)}${month} after this`
  if (pot.kind === 'unplanned') return `${name}: nothing planned${month}`
  return `${name}: ${figure[0]!.toLocaleLowerCase('en-GB')}${figure.slice(1)} ${pot.leftPence < 0 ? `its ${pounds(pot.plannedPence)} plan` : `of ${pounds(pot.plannedPence)}`}${month} after this`
}

/** "Your card" or "Ben’s card"; the card's own ending when nobody in the household holds it. */
export function cardOf(document: Pick<BudgetDocument, 'household'>, row: CardTransaction, person: string) {
  const name = document.household.adults.find(adult => adult.id === row.personId)?.name
  return row.personId === person && name ? 'Your card' : name ? `${name}’s card` : cardLabel(document, row)
}

/** Finds a row's own button, for moving focus to it. */
export const rowButton = (id: string) => [...window.document.querySelectorAll<HTMLElement>('[data-sort-row]')].find(element => element.dataset.sortRow === id)

/** A row in Placed: one North placed and nobody has looked at, or one placed this visit. */
export type PlacedRow = Omit<Placed, 'why'> & { why: PlacedWhy | { kind: 'person' } }

/** Where a row went and why: "In Groceries, by your rule", "In House, matches £56.25 on 12 Nov". */
export function placedText(row: PlacedRow, names: SortNames): string {
  const { transaction, why, purchase } = row
  if (why.kind === 'cancels' && transaction.kind === 'purchase') return 'Returned in full, no pot'
  if (why.kind === 'cancels') return `Cancels out ${purchase?.description ?? 'its purchase'}, no pot`
  const lines = transaction.sort?.lines ?? []
  const where = lines.length === 1 ? `${transaction.amountPence < 0 ? 'Back to' : 'In'} ${names.name(lines[0]!.destination)}` : splitLabel(lines)
  return `${where}, ${why.kind === 'rule' ? 'your rule' : why.kind === 'last-time' ? 'same as last time' : why.kind === 'person' ? 'placed by you' : purchase ? `matches ${pounds(purchase.amountPence)} on ${shortDate(purchase.date)}` : 'exact match'}`
}
