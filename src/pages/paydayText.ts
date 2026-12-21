import { localDate } from '../domain/cardTracker'
import type { PaydayPerson, PaydayStepLine } from '../domain/sectionsModel'
import { dayOf, pounds } from './spendingFormat'

/** What Payday and Do my transfers both say about a move. */

const timeOf = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
/** "09:41" today, "23 December, 09:41" another day. */
export const whenOf = (iso: string, today: string) => localDate(new Date(iso)) === today ? timeOf(iso) : `${dayOf(iso)}, ${timeOf(iso)}`

/** "£310.00 = your £350.00 to Ada, less Ada's £40.00 to you", on the netted send. */
export function nettingText(step: PaydayStepLine, name: (personId: string) => string, own: boolean): string | undefined {
  if (!step.netting) return undefined
  const owner = name(step.id.split(':')[0]!), other = name(step.netting.personId)
  return `${pounds(step.amount)} = ${own ? 'your' : `${owner}’s`} ${pounds(step.netting.ownPence)} to ${other}, less ${other}’s ${pounds(step.netting.otherPence)} to ${own ? 'you' : owner}`
}

/** The sends a move waits for, each as "Ben’s £436.70". */
export const waitsText = (step: PaydayStepLine, people: readonly PaydayPerson[], whose: (personId: string) => string): string[] =>
  (step.waitingOn ?? []).flatMap(key => people.flatMap(row => row.steps.filter(item => item.id === key).map(item => `${whose(row.person)} ${pounds(item.amount)}`)))
