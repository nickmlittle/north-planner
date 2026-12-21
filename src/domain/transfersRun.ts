import type { BudgetDocument } from './budgetDocument'
import { monthFunded } from './householdState'
import { behindKeys, jointWaitingOn, whosePay } from './jointGate'
import { monthPaydayPlans } from './monthStages'
import { arrivalDate } from './payConfirmation'
import { nextStepOf, stepOpen } from './paydayFlow'
import { HOUSEHOLD } from './personTransfers'
import { nextPayLands } from './recurringBills'
import { paydayBehind, paydayMonth, type PaydayStepLine } from './sectionsModel'
import { buildTransferInstructions } from './transferInstructions'
import { paydaySteps, restoreStepTick, setStepTick, stepStatus, type StepTick } from './transferTicks'
import { longDayDate } from '../formatting/date'
import { list } from '../formatting/list'
import { formatGBP } from '../formatting/money'

/**
 * "Do my transfers": your moves for a month and the joint pot moves, one at a time. Pure. Every figure comes from
 * `paydayMonth` or the transfer instructions; ticks are stored as Payday stores them.
 */

/** One person's steps and the joint ones. */
function stepsOf(state: ReturnType<typeof paydayMonth>, personId: string) {
  return { yours: state.people.find(row => row.person === personId)?.steps ?? [], joint: state.joint.steps }
}

/** Your steps for the whole month and the joint ones. Yours waiting on someone's money come last. */
export function monthMoves(document: BudgetDocument, month: string, personId: string, today: string): { yours: PaydayStepLine[]; joint: PaydayStepLine[] } {
  const { yours, joint } = stepsOf(paydayMonth(document, month, today), personId)
  return { yours: [...yours].sort((a, b) => Number(!!a.waitingOn?.length) - Number(!!b.waitingOn?.length)), joint }
}

/** `monthMoves` without those behind us. */
export function transfersRun(document: BudgetDocument, month: string, personId: string, today: string): { yours: PaydayStepLine[]; joint: PaydayStepLine[] } {
  const behind = new Set(paydayBehind(document, today).of(month).flatMap(row => row.steps.map(step => step.id)))
  const current = (steps: readonly PaydayStepLine[]) => steps.filter(step => !behind.has(step.id))
  const { yours, joint } = monthMoves(document, month, personId, today)
  return { yours: current(yours), joint: current(joint) }
}

/** Where to open: the next move to make, else one still open but waiting. */
export const resumeAt = (steps: readonly PaydayStepLine[]): string | undefined => (nextStepOf(steps) ?? steps.find(stepOpen))?.id

/**
 * Sent, and the plan has come down since: nothing is left to send. Still open, so it holds up the month until its tick
 * says the plan's amount.
 */
export const alreadyCovered = (step: PaydayStepLine) => step.changedFrom !== undefined && step.changedFrom > step.amount

/** How many moves are still to make, and what they come to: a changed one counts only what's left to send. */
export function leftOf(steps: readonly PaydayStepLine[]): { count: number; pence: number } {
  const open = steps.filter(stepOpen)
  return { count: open.length, pence: open.reduce((total, step) => total + Math.max(step.amount - (step.changedFrom ?? 0), 0), 0) }
}

/** What a move is for: your share of a joint account, or the items it pays for, largest first. */
export function purposeOf(document: BudgetDocument, month: string, step: PaydayStepLine): { kind: 'share' } | { kind: 'items'; names: string[] } | undefined {
  const account = step.kind === 'send' ? document.budget.accounts.find(row => row.id === step.to) : undefined
  if (account && account.ownerPersonIds.length > 1) return { kind: 'share' }
  const personId = step.id.split(':')[0]!
  const items = new Map<string, number>()
  // A joint move is the household's: the instructions split it by contributor, so every contributor's part counts.
  for (const instruction of buildTransferInstructions(document, month).steps) {
    const { destination } = instruction
    const to = destination.kind === 'pot' ? destination.potId : destination.accountId
    if (instruction.kind !== (step.kind === 'send' ? 'account-funding' : 'pot-movement') || to !== step.to || personId !== HOUSEHOLD && instruction.personId !== personId) continue
    for (const item of instruction.breakdown) items.set(item.name, (items.get(item.name) ?? 0) + item.amountPence)
  }
  const names = [...items].sort((a, b) => b[1] - a[1]).map(([name]) => name)
  const destination = account?.name ?? document.budget.pots.find(pot => pot.id === step.to)?.name
  return !names.length || names.length === 1 && names[0] === destination ? undefined : { kind: 'items', names }
}

export type TransfersEnd = { funded: boolean; yoursLeft: number; yoursToSend: number; joint: 'none' | 'waiting' | 'ready' | 'made'; waitingOn: string[]; othersLeft: string[]; behind: boolean }

/**
 * How things stand once your run ends, over the whole month: a move left unsent is never called made or done, even
 * when it's behind us. `joint`: no joint moves, waiting on someone's pay (`waitingOn`), open, or made. `othersLeft`:
 * the other adults with moves unsent. `yoursToSend` leaves out of `yoursLeft` the moves already covered. `behind`: the month is before the live one and isn't funded.
 */
export function transfersEnd(document: BudgetDocument, month: string, personId: string, today: string): TransfersEnd {
  const state = paydayMonth(document, month, today)
  const { yours, joint } = stepsOf(state, personId)
  const behind = paydayBehind(document, today)
  const unconfirmed = joint.some(stepOpen) ? jointWaitingOn(document, month, today, behindKeys(behind.of(month))) : []
  const funded = monthFunded(document, month)
  return {
    funded,
    yoursLeft: leftOf(yours).count,
    yoursToSend: leftOf(yours.filter(step => !alreadyCovered(step))).count,
    joint: !joint.length ? 'none' : !joint.some(stepOpen) ? 'made' : unconfirmed.length ? 'waiting' : 'ready',
    waitingOn: unconfirmed,
    othersLeft: state.people.filter(row => row.person !== personId && row.steps.some(stepOpen)).map(row => row.person),
    behind: month < behind.live && !funded,
  }
}

/** The month's last screen: it's funded, or the joint pot moves are made and someone's own aren't all sent. */
export type Ending = 'funded' | 'made'
export const endingOf = ({ funded, joint }: TransfersEnd): Ending | undefined => funded ? 'funded' : joint === 'made' ? 'made' : undefined

/**
 * Tick moves as sent. One already ticked at this amount keeps its record (who sent it, and when), so `ticked` lists
 * only what this press recorded.
 */
export function tickSteps(document: BudgetDocument, month: string, steps: readonly { id: string; amount: number }[], now: Date, by?: string): { document: BudgetDocument; ticked: string[] } {
  const open = steps.filter(step => stepStatus(document.ticks?.[month], step.id, step.amount).state !== 'done')
  return { document: open.reduce((next, step) => setStepTick(next, month, step.id, step.amount, now, by), document), ticked: open.map(step => step.id) }
}

/**
 * Tick the moves on screen, against the latest document. One whose tick isn't the one shown is left alone: someone
 * else's has just arrived, and the first record stands. `before` is what each tick replaced.
 */
export function tickShown(document: BudgetDocument, month: string, shown: readonly PaydayStepLine[], now: Date, by?: string): { document: BudgetDocument; ticked: string[]; before: Record<string, StepTick> } {
  const ticks = document.ticks?.[month]
  const same = shown.filter(step => ticks?.[step.id]?.at === step.ticked?.at)
  return { ...tickSteps(document, month, same, now, by), before: Object.fromEntries(same.flatMap(step => ticks?.[step.id] ? [[step.id, ticks[step.id]!]] : [])) }
}

/** Undo a press: each tick it recorded (still stamped `at`) goes back to what was there `before`. */
export function undoSteps(document: BudgetDocument, month: string, ticked: readonly string[], at: string, before: Readonly<Record<string, StepTick>>): BudgetDocument {
  return ticked.reduce((next, id) => next.ticks?.[month]?.[id]?.at === at ? restoreStepTick(next, month, id, before[id]) : next, document)
}

/**
 * Whose pay the joint pot moves wait for, in words: "Ben’s pay", and "Joint pot moves wait for Ben’s pay on Thursday
 * 24 December". The date is given when everyone waited on lands the same day.
 */
export function jointWaitWords(document: BudgetDocument, month: string, waitingOn: readonly string[], personId: string, today: string): { pay: string; line: string } {
  const pay = whosePay(document, waitingOn, personId)
  const dates = new Set(waitingOn.map(id => arrivalDate(document, month, id)))
  const [date] = dates
  // A date already gone isn't worth naming: the pay is just late.
  const day = dates.size === 1 && date && date >= today ? ` on ${longDayDate(date)}` : ''
  return { pay, line: `Joint pot moves wait for ${pay}${day}` }
}

/**
 * What a month still needs once its joint pot moves are made: "once your last 2 moves and Ben’s are sent". Yours already
 * covered are checked, never sent.
 */
export function madeWords(document: Pick<BudgetDocument, 'household'>, { yoursLeft, yoursToSend, othersLeft }: Pick<TransfersEnd, 'yoursLeft' | 'yoursToSend' | 'othersLeft'>): string {
  const others = othersLeft.map(id => `${document.household.adults.find(adult => adult.id === id)?.name ?? 'someone'}’s`)
  if (!yoursLeft) return `once ${list(others)} moves are sent`
  const yours = yoursLeft === 1 ? 'your last move' : `your last ${yoursLeft} moves`
  const are = yoursLeft === 1 ? 'is' : 'are'
  if (!yoursToSend) return `once ${yours} ${are} checked${others.length ? ` and ${list(others)} are sent` : ''}`
  return `once ${list([yours, ...others])} ${others.length ? 'are' : are} sent${yoursToSend < yoursLeft ? ' or checked' : ''}`
}

/**
 * A funded month in words: the sends into a joint account, yours then the others' ("Your £3,100 and Ben’s share are
 * both in Joint"), and the day the next pay lands, when known ("Thursday 28 January").
 */
export function fundedWords(document: BudgetDocument, month: string, personId: string, today: string): { shares: string; nextPay?: string } {
  const adults = document.household.adults
  const you = adults.some(adult => adult.id === personId)
  const joint = new Set(document.budget.accounts.filter(account => account.ownerPersonIds.length > 1).map(account => account.id))
  const sends = paydaySteps(monthPaydayPlans(document, month).plans).filter(step => step.kind === 'fund' && joint.has(step.accountId))
  const yours = you ? sends.filter(step => step.personId === personId).reduce((all, step) => all + step.amountPence, 0) : 0
  const theirs = adults.filter(adult => adult.id !== (you ? personId : undefined) && sends.some(step => step.personId === adult.id))
  const parts = [...yours ? [`Your ${formatGBP(yours / 100).replace(/\.00$/, '')}`] : [], ...theirs.map(adult => `${adult.name}’s`)]
  const shares = parts.length ? `${list(parts)}${theirs.length ? theirs.length > 1 ? ' shares' : ' share' : ''} ${parts.length === 1 ? 'is' : parts.length === 2 ? 'are both' : 'are all'} in Joint` : ''
  const nextPay = nextPayLands(document, today)
  return { shares, ...nextPay ? { nextPay: longDayDate(nextPay) } : {} }
}
