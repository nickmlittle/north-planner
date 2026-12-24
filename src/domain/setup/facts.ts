import { formatGBP } from '../../formatting/money'
import { longDay } from '../../formatting/date'
import { list } from '../../formatting/list'
import { localDate } from '../cardTracker'
import type { BankMove } from '../accountData'

/** The words for what the bank shows. Only what it does show: a difference with no move behind it is given as an amount alone. */

export const money = (pence: number) => formatGBP(Math.abs(pence) / 100)
export const dayOf = (at: string) => localDate(new Date(at))
const timeOf = (at: string) => { const date = new Date(at); return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}` }

/** "on 27 November", "on 27 and 28 November" or "between 2 and 14 December". */
export function onDays(times: readonly string[]): string {
  const days = [...new Set(times.map(dayOf))].sort()
  if (days.length < 2) return days[0] ? `on ${longDay(days[0])}` : ''
  const ends = [days[0]!, days.at(-1)!], [first, last] = ends.map(longDay) as [string, string]
  const from = ends[0]!.slice(0, 7) === ends[1]!.slice(0, 7) ? first.split(' ')[0]! : first
  return days.length === 2 ? `on ${from} and ${last}` : `between ${from} and ${last}`
}
/** "£100.00 and £50.00 went in on 27 November". */
export const wentIn = (moves: ReadonlyArray<Pick<BankMove, 'pence' | 'at'>>) => `${list(moves.map(move => money(move.pence)))} went in ${onDays(moves.map(move => move.at))}`

/** One move as it was, with the time when it was today. */
export function moved({ pence, at, label }: Pick<BankMove, 'pence' | 'at' | 'label'>, bank: string, today: string): string {
  const what = pence < 0 ? label === 'bill' ? `, for a bill ${bank} paid` : '' : label === 'round-up' ? ', from a round-up' : ''
  return `${money(pence)} ${pence < 0 ? 'left' : 'went in'} ${dayOf(at) === today ? `at ${timeOf(at)}` : `on ${longDay(dayOf(at))}`}${what}`
}
