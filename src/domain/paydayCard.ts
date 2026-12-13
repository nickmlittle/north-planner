import type { BudgetDocument } from './budgetDocument'
import type { budgetTransfers } from './budgetTransfers'
import { moneyArrives } from './workingDays'

type Transfers = Pick<ReturnType<typeof budgetTransfers>, 'availablePence' | 'plannedPence' | 'people'>

/** One person's pay for a month: what it is, when it arrives, and whether it already has. */
export type Arrival = { personId: string; pence: number; date: string; landed: boolean }

/**
 * What has landed for a month (D10, P6): each person's pay and the day it arrives, the working day before their
 * payday in the month before. Someone with several salaries has landed once the last one has; someone with no salary
 * date (or no pay) has no row. Ordered by date, then household order.
 */
export function paydayArrivals(document: Pick<BudgetDocument, 'budget' | 'household'>, transfers: Pick<Transfers, 'people'>, month: string, today: string): Arrival[] {
  const adults = document.household.adults.map(person => person.id)
  return transfers.people.flatMap(person => {
    const dates = document.budget.incomeSources.filter(source => source.type === 'employment' && source.payday && source.personId === person.personId).map(source => moneyArrives(month, source.payday!))
    const date = dates.sort().at(-1)
    return date && person.availablePence > 0 ? [{ personId: person.personId, pence: person.availablePence, date, landed: date <= today }] : []
  }).sort((a, b) => a.date.localeCompare(b.date) || adults.indexOf(a.personId) - adults.indexOf(b.personId))
}
