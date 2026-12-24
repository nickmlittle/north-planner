import { bankMakesStep } from './bankMakes'
import { NEAR_DAYS } from './bankPayday'
import { isFromBank } from './bankRecords'
import type { BudgetDocument } from './budgetDocument'
import { addDays, cardTracker, localDate, shiftMonth } from './cardTracker'
import type { ExtraStep } from './liveOn'
import { arrivalDate } from './payConfirmation'
import { stepOpen, toMake, type PaydayMonthState } from './paydayFlow'
import { HOUSEHOLD } from './personTransfers'
import type { PaydayStepLine } from './sectionsModel'
import type { StepTick } from './transferTicks'

/**
 * Which of a payday's moves North may make when someone presses, and what each waits for. What a move comes to is the
 * payday's own to say: nothing here works an amount out.
 */

/** A move into a linked pot. Not the card's pot, whose money is shared out over purchases and ticks no step. */
export const canBeNorths = (document: Pick<BudgetDocument, 'budget' | 'card'>, step: Pick<PaydayStepLine, 'kind' | 'to'>): boolean =>
  bankMakesStep(document, step) && !cardTracker(document).cards.some(card => card.setAside?.potId === step.to)
/** Someone has ticked it, so whatever more is due is theirs to make until that's undone. */
export const isTicked = (tick: Pick<StepTick, 'by' | 'onLinked'> | undefined): boolean => !!tick && (!!tick.onLinked || !isFromBank(tick))

/** A send that has to arrive first, and whose it is. */
export type AwaitedSend = { personId: string; step: PaydayStepLine }
/** What has to reach the account before a move's money is there: every share for a joint move, and for one of your own, your sends into its account and any of someone else's it includes. */
export function waitsForSends(state: PaydayMonthState, step: PaydayStepLine): AwaitedSend[] {
  const owner = step.id.split(':')[0]!, all = state.people.flatMap(({ person, steps }) => steps.filter(row => row.kind === 'send').map(row => ({ personId: person, step: row })))
  const joint = new Set(state.joint.steps.map(row => row.from))
  if (owner === HOUSEHOLD) return all.filter(row => joint.has(row.step.to) && stepOpen(row.step))
  return all.filter(row => row.personId === owner ? row.step.to === step.from && toMake(row.step) : step.waitingOn?.includes(row.step.id))
}
/**
 * The step to make first, for pay above or below a set amount. Money into a pot waits for its send, and for what's to come
 * out of another pot in its account. Money sent back waits for the pot it comes out of. Money out of a pot waits for nothing.
 */
export function extraFirst(steps: readonly ExtraStep[], step: ExtraStep): ExtraStep | undefined {
  const isOut = (row: ExtraStep) => row.kind === 'move' && row.back, isSend = (row: ExtraStep) => row.kind === 'send' && !row.back
  return isOut(step) || isSend(step) ? undefined : steps.find(row => row.accountId === step.accountId && row.amountPence > 0 && (isOut(row) || step.kind === 'move' && isSend(row)))
}

const payers = (document: BudgetDocument, personId: string) => personId === HOUSEHOLD ? document.household.adults.map(adult => adult.id) : [personId]
/** The first day the bank's moves count towards a payday, as `paydayWindows` has it. Nothing with no payday set: then they never do. */
export const paydayFrom = (document: BudgetDocument, month: string, personId: string): string | undefined => payers(document, personId).flatMap(id => {
  const payday = arrivalDate(document, month, id), confirmed = document.payConfirmations?.[month]?.[id]?.at
  return payday ? [addDays(payday, -NEAR_DAYS), ...confirmed ? [localDate(new Date(confirmed))] : []] : []
}).sort()[0]
/** Whether the bank's record ticks this payday's moves on a day: until the next one's begin. North making one outside that would leave it open, to be made again. */
export function isPaydayOpen(document: BudgetDocument, month: string, personId: string, today: string): boolean {
  const from = paydayFrom(document, month, personId), next = paydayFrom(document, shiftMonth(month, 1), personId)
  const last = payers(document, personId).flatMap(id => arrivalDate(document, month, id) ?? []).sort().at(-1)
  return !!from && !!last && today >= from && (next ? today < next : today <= addDays(last, NEAR_DAYS))
}
