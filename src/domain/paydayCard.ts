import type { BudgetDocument } from './budgetDocument'
import type { budgetTransfers } from './budgetTransfers'
import { arrivalDate } from './payConfirmation'

type Transfers = Pick<ReturnType<typeof budgetTransfers>, 'availablePence' | 'plannedPence' | 'people'>

/** One person's pay for a month: what it is, when it arrives, and whether it already has. */
export type Arrival = { personId: string; pence: number; date: string; landed: boolean }

/**
 * What has landed for a month: each person's pay and the day it arrives, the working day before their
 * payday in the month before. Someone with several salaries has landed once the last one has; someone with no salary
 * date (or no pay) has no row. Ordered by date, then household order.
 */
export function paydayArrivals(document: Pick<BudgetDocument, 'budget' | 'household' | 'payDates'>, transfers: Pick<Transfers, 'people'>, month: string, today: string): Arrival[] {
  const adults = document.household.adults.map(person => person.id)
  return transfers.people.flatMap(person => {
    const date = arrivalDate(document, month, person.personId)
    return date && person.availablePence > 0 ? [{ personId: person.personId, pence: person.availablePence, date, landed: date <= today }] : []
  }).sort((a, b) => a.date.localeCompare(b.date) || adults.indexOf(a.personId) - adults.indexOf(b.personId))
}
