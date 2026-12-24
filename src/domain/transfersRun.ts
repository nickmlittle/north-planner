import { bankMakesStep } from './bankMakes'
import type { BudgetDocument } from './budgetDocument'
import { monthFunded } from './householdState'
import { behindKeys, jointWaitingOn, whosePay } from './jointGate'
import { monthPaydayPlans } from './monthStages'
import { arrivalDate, payState } from './payConfirmation'
import { alreadyCovered, leftOf, monthFundedState, nextStepOf, stepOpen, type PaydayMonthState } from './paydayFlow'
import { HOUSEHOLD } from './personTransfers'
import { nextPayLands } from './recurringBills'
import { paydayBehind, paydayMonth, type PaydayStepLine } from './sectionsModel'
import { buildTransferInstructions } from './transferInstructions'
import { paydaySteps, restoreStepTick, setStepTick, stepStatus, tickedOnLinked, type StepTick } from './transferTicks'
import { longDayDate } from '../formatting/date'
import { list } from '../formatting/list'
import { formatGBP } from '../formatting/money'

/**
 * "Do my transfers": your moves for a month and the joint pot moves, one at a time. Pure. Every figure comes from
 * `paydayMonth` or the transfer instructions; ticks are stored as Payday stores them.
 */

/** One person's steps and the joint ones. */
function stepsOf(state: PaydayMonthState, personId: string) {
  return { yours: state.people.find(row => row.person === personId)?.steps ?? [], joint: state.joint.steps }
}

/** Your steps for the whole month and the joint ones. Yours waiting on someone's money come last. */
export function movesOf(state: PaydayMonthState, personId: string): { yours: PaydayStepLine[]; joint: PaydayStepLine[] } {
  const { yours, joint } = stepsOf(state, personId)
  return { yours: [...yours].sort((a, b) => Number(!!a.waitingOn?.length) - Number(!!b.waitingOn?.length)), joint }
}
export const monthMoves = (document: BudgetDocument, month: string, personId: string, today: string) => movesOf(paydayMonth(document, month, today), personId)

/** Where to open: the next move to make, else one still open but waiting. */
export const resumeAt = (steps: readonly PaydayStepLine[]): string | undefined => (nextStepOf(steps) ?? steps.find(stepOpen))?.id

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

export type TransfersEnd = { funded: boolean; yoursLeft: number; yoursToSend: number; joint: 'none' | 'waiting' | 'ready' | 'made'; waitingOn: string[]; othersLeft: string[]; othersToSend: string[]; behind: boolean }

/**
 * How things stand once your run ends, over the whole month: a move left unsent is never called made or done, even
 * when it's behind us. `joint`: no joint moves, waiting on someone's pay (`waitingOn`), open, or made. `othersLeft`:
 * the other adults with moves open. `yoursToSend` leaves out of `yoursLeft` the moves already covered, and `othersToSend`
 * leaves out of `othersLeft` whoever has only those. `behind`: the month is before the live one and isn't funded. `state`
 * is the month as the page shows it (`heldMonth`): a move still open there is still to send.
 */
export function transfersEnd(document: BudgetDocument, month: string, personId: string, today: string, state: PaydayMonthState = paydayMonth(document, month, today)): TransfersEnd {
  const { yours, joint } = stepsOf(state, personId)
  const behind = paydayBehind(document, today)
  const unconfirmed = joint.some(stepOpen) ? jointWaitingOn(document, month, today, behindKeys(behind.of(month))) : []
  const funded = monthFunded(document, month) && monthFundedState(state)
  const others = state.people.filter(row => row.person !== personId && row.steps.some(stepOpen))
  return {
    funded,
    yoursLeft: leftOf(yours).count,
    yoursToSend: leftOf(yours.filter(step => !alreadyCovered(step))).count,
    joint: !joint.length ? 'none' : !joint.some(stepOpen) ? 'made' : unconfirmed.length ? 'waiting' : 'ready',
    waitingOn: unconfirmed,
    othersLeft: others.map(row => row.person),
    othersToSend: others.filter(row => row.steps.some(step => stepOpen(step) && !alreadyCovered(step))).map(row => row.person),
    behind: month < behind.live && !funded,
  }
}

/**
 * Whether your moves can be made in Do my transfers: you've said your pay is in, and the month isn't behind us. Home
 * offers the pages, and they open, by this one rule. Someone with no pay date can't say so, and uses Payday.
 */
export const canSend = (document: BudgetDocument, month: string, personId: string, today: string): boolean =>
  payState(document, month, personId, today) === 'confirmed' && !transfersEnd(document, month, personId, today).behind

/** The month's last screen: it's funded, or the joint pot moves are made and someone's own aren't all sent. */
export type Ending = 'funded' | 'made'
export const endingOf = ({ funded, joint }: TransfersEnd): Ending | undefined => funded ? 'funded' : joint === 'made' ? 'made' : undefined

/**
 * Tick moves as sent, at the amount given: what the page showed. One already ticked at this amount keeps its record (who
 * sent it, and when), and one the plan has dropped has nothing to record, so `ticked` lists only what this press recorded.
 */
export function tickSteps(document: BudgetDocument, month: string, steps: readonly { id: string; amount: number }[], now: Date, by?: string): { document: BudgetDocument; ticked: string[] } {
  const planned = new Set(paydaySteps(monthPaydayPlans(document, month).plans).map(step => step.key))
  const open = steps.filter(step => planned.has(step.id) && stepStatus(document.ticks?.[month], step.id, step.amount).state !== 'done')
  return { document: open.reduce((next, step) => setStepTick(next, month, step.id, step.amount, now, by), document), ticked: open.map(step => step.id) }
}

/**
 * Tick the moves on screen, against the latest document. One whose tick isn't the one shown is left alone: someone
 * else's has just arrived, and the first record stands. One the bank makes is left to it. `before` is what each tick replaced.
 */
export function tickShown(document: BudgetDocument, month: string, shown: readonly PaydayStepLine[], now: Date, by?: string): { document: BudgetDocument; ticked: string[]; before: Record<string, StepTick> } {
  return tickSame(document, month, shown.filter(step => !bankMakesStep(document, step)), now, by)
}
/** Leaves moves at what the bank shows: each is done at the plan's amount, ticked by a person, and no money is recorded. */
export const leaveSteps: typeof tickShown = (...given) => tickSame(...given)
/** The same for moves North could make, which someone says are done, or done enough. North doesn't offer them again until that's undone. */
export const tickLinked: typeof tickShown = (document, month, ...given) => { const made = tickSame(document, month, ...given); return { ...made, document: tickedOnLinked(made.document, month, made.ticked) } }

function tickSame(document: BudgetDocument, month: string, shown: readonly PaydayStepLine[], now: Date, by?: string) {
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
 * What a month still needs once its joint pot moves are made: "once your last 2 moves and Ben’s are sent". Moves already
 * covered are checked, never sent, whoever's they are: asking for them could send the money twice.
 */
export function madeWords(document: Pick<BudgetDocument, 'household'>, { yoursLeft, yoursToSend, othersLeft, othersToSend }: Pick<TransfersEnd, 'yoursLeft' | 'yoursToSend' | 'othersLeft' | 'othersToSend'>): string {
  const names = (ids: readonly string[]) => ids.map(id => `${document.household.adults.find(adult => adult.id === id)?.name ?? 'someone'}’s`)
  const others = [
    { verb: yoursToSend && yoursToSend < yoursLeft ? 'sent or checked' : 'sent', ids: othersToSend },
    { verb: 'checked', ids: othersLeft.filter(id => !othersToSend.includes(id)) },
  ]
  // Yours come first, with anyone else's that need the same.
  if (yoursLeft && !yoursToSend) others.reverse()
  const yours = yoursLeft ? [yoursLeft === 1 ? 'your last move' : `your last ${yoursLeft} moves`] : []
  return `once ${others.map(({ verb, ids }, index) => ({ verb, ids, whose: [...index ? [] : yours, ...names(ids)] })).filter(({ whose }) => whose.length)
    .map(({ verb, ids, whose }, index) => `${list(whose)}${index || yoursLeft ? '' : ' moves'} ${yoursLeft === 1 && !index && !ids.length ? 'is' : 'are'} ${verb}`).join(' and ')}`
}

/**
 * A funded month in words: the sends into a joint account, yours then the others' ("Your £3,100 and Ben’s share are
 * both in Joint"), and the day the next month's pay lands, when known ("Thursday 28 January").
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
  const nextPay = nextPayLands(document, today, month)
  return { shares, ...nextPay ? { nextPay: longDayDate(nextPay) } : {} }
}
