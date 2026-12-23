import type { AheadMonth } from '../domain/planAhead'
import { nearMonth } from './month'

/** Plan's line under the date: when the plan next changes and whether it still fits the pay, "Next change in January · still fits". */
export function nextChangeLine(months: AheadMonth[], today: string): string {
  const next = months.find(row => row.changes.length > 0)
  return next ? `Next change in ${nearMonth(next.month, today)} · ${next.fit.fits ? 'still fits' : 'goes over your pay'}` : 'No changes coming up'
}
