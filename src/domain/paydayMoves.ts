import type { AccountData } from './accountData'
import { bankMakesStep } from './bankMakes'
import { NEAR_DAYS } from './bankPayday'
import { isFromBank } from './bankRecords'
import type { BudgetDocument } from './budgetDocument'
import { addDays, cardTracker, localDate, monthOf, shiftMonth } from './cardTracker'
import { monthPaydayPlans } from './monthStages'
import { paydayByHand, type NorthsPayday } from './movedByHand'
import { isOut, type Transfers } from './northMoves'
import { arrivalDate } from './payConfirmation'
import { stepOpen, toMake, type PaydayMonthState } from './paydayFlow'
import { HOUSEHOLD } from './personTransfers'
import type { PaydayStepLine } from './sectionsModel'
import { paydaySteps, stepStatus, type StepTick } from './transferTicks'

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

/** What's read here of the bank's rows (`AccountRows`). */
type BankRows = { stopped?: unknown; pots: readonly { id: string; accountId: string; northPotId?: string }[]; transfers?: Pick<Transfers, 'onAdultIds' | 'list'> }
/** North's payday moves out of the accounts these steps leave. It goes by the bank's own accounts, as a pot can have been unlinked since. */
export function northsPayday({ pots, transfers }: BankRows, steps: readonly { potId: string; accountId: string }[]): NorthsPayday[] {
  const at = (id: string) => pots.find(row => row.id === id)
  return (transfers?.list ?? []).flatMap(transfer => {
    const { from, to } = transfer, account = at(from.sourceId)?.accountId ?? from.sourceId
    const step = transfer.process === 'payday' && steps.find(({ potId }) => pots.some(row => row.northPotId === potId && row.accountId === account))
    return step ? [{ transfer, accountId: step.accountId, potId: at(to.sourceId)?.northPotId ?? to.sourceId }] : []
  })
}

/**
 * The budget with the payday North still has something to see to: a move that isn't over with, one the bank refused whose
 * step is still to make, or, while there's more it could move, one of its own that this payday doesn't count and nobody has
 * answered for. That payday isn't behind us until the next one's days begin. The same object comes back when there's none,
 * or moving money is off.
 */
export function keepPayday(document: BudgetDocument, data: AccountData, rows: BankRows | null | undefined, today: string): BudgetDocument {
  const calendar = monthOf(today)
  if (rows?.stopped || !rows?.transfers?.onAdultIds.length) return document
  // The latest first, as one still under way belongs to the last payday whose days had begun.
  const openPayday = [1, 0, -1].map(by => shiftMonth(calendar, by)).find(month => [HOUSEHOLD, ...payers(document, HOUSEHOLD)].some(personId => {
    const from = paydayFrom(document, month, personId)
    if (!from || !isPaydayOpen(document, month, personId, today)) return false
    const steps = paydaySteps(monthPaydayPlans(document, month).plans).flatMap(({ kind, key, personId: id, potId, accountId, amountPence }) => kind === 'move' && id === personId && potId ? [{ key, potId, accountId, amountPence }] : []), norths = northsPayday(rows, steps)
    const isToMake = (potId: string) => steps.some(step => step.potId === potId && !isTicked(document.ticks?.[month]?.[step.key]) && stepStatus(document.ticks?.[month], step.key, step.amountPence).state !== 'done')
    return norths.some(({ transfer, potId }) => localDate(new Date(transfer.startedAt)) >= from && (isOut(transfer) || transfer.state === 'failed' && isToMake(potId))) || steps.some(({ potId }) => isToMake(potId) && rows.pots.some(row => row.northPotId === potId)) && paydayByHand(document, data, month, from, steps, norths).isNew
  }))
  return openPayday ? { ...document, openPayday } : document
}
