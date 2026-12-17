import type { MonthEditScope } from '../domain/monthlyBudget'

const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

export function formatMonth(month: string): string {
  return `${monthNames[Number(month.slice(5)) - 1]} ${month.slice(0, 4)}`
}

export function formatEditScope(scope: MonthEditScope): string {
  const from = formatMonth(scope.fromMonth)
  if (!scope.throughMonth) return `${from} onward`
  return scope.throughMonth === scope.fromMonth ? from : `${from}–${formatMonth(scope.throughMonth)}`
}

/** "January". */
export const monthName = (month: string): string => formatMonth(month).split(' ')[0]!

/** What an edit covers, in the words a row's impact line leads with: "From January", "January only", "January–February". */
export function editScopeLead(scope: MonthEditScope): string {
  if (!scope.throughMonth) return `From ${monthName(scope.fromMonth)}`
  return scope.throughMonth === scope.fromMonth ? `${monthName(scope.fromMonth)} only` : `${monthName(scope.fromMonth)}–${monthName(scope.throughMonth)}`
}

/** "January" when it can only mean one January (within six months of today), otherwise "January 2028". */
export function nearMonth(month: string, today: string): string {
  const index = (value: string) => Number(value.slice(0, 4)) * 12 + Number(value.slice(5, 7))
  return Math.abs(index(month) - index(today)) <= 6 ? monthName(month) : formatMonth(month)
}
