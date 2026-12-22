import type { BudgetDocument } from './budgetDocument'
import { shiftMonth } from './cardTracker'
import { planChanges, type PlanChanges } from './planChanges'
import { paydayMonth, type PaydayPerson, type PaydayStepLine } from './sectionsModel'
import { formatGBP } from '../formatting/money'

/**
 * The Payday flow: one person's sitting, read from the model (`paydayMonth`). Pure. It
 * groups a person's steps by the account the money leaves, picks the next step, and adds up the sitting and the record.
 */

export type PaydayMonthState = ReturnType<typeof paydayMonth>

/** A step still to do: not ticked, or ticked at another amount (the difference is still to send). */
export const stepOpen = (step: PaydayStepLine) => !step.ticked || step.changedFrom !== undefined
/**
 * Sent, and the plan has come down since: nothing is left to send. Still open, so it holds up the month until its tick
 * says the plan's amount.
 */
export const alreadyCovered = (step: PaydayStepLine) => step.changedFrom !== undefined && step.changedFrom > step.amount

/** How many moves are still to make, and what they come to: a changed one counts only what's left to send. */
export function leftOf(steps: readonly PaydayStepLine[]): { count: number; pence: number } {
  const left = steps.filter(stepOpen)
  return { count: left.length, pence: left.reduce((total, step) => total + Math.max(step.amount - (step.changedFrom ?? 0), 0), 0) }
}

/** Still to make: a move that already went for more than is needed now has nothing left to send. */
export const toMake = (step: PaydayStepLine) => stepOpen(step) && !alreadyCovered(step)

/** `check`: nothing is left to send, only this many moves already covered, each wanting its Got it. */
export type MovesLeft = { count: number; pence: number; check?: number; /** Some of them are made. */ started: boolean }
/** What Home says is left, as the pages ask for it: a move already covered is never counted as money to send. */
export function movesLeft(steps: readonly PaydayStepLine[]): MovesLeft {
  const covered = steps.filter(alreadyCovered).length
  const left = { ...leftOf(steps.filter(toMake)), started: steps.some(step => !!step.ticked) }
  return !left.count && covered ? { ...left, check: covered } : left
}

/**
 * What's left, in words. A card says "4 moves, £4,366.64", or "3 moves left, £3,401.06" once some are made; a to-do row
 * "4 moves · £4,366.64". With nothing left to send, "1 move has changed since you sent it", or "since it was sent" unless
 * they're `yours`.
 */
export function movesLeftText({ count, pence, check, started }: MovesLeft, { yours = false, row = false } = {}): string {
  const moves = (number: number) => `${number} ${number === 1 ? 'move' : 'moves'}`
  if (check) return `${moves(check)} ${check === 1 ? 'has' : 'have'} changed since ${yours ? `you sent ${check === 1 ? 'it' : 'them'}` : check === 1 ? 'it was sent' : 'they were sent'}`
  return row ? `${moves(count)} · ${formatGBP(pence / 100)}` : `${moves(count)}${started ? ' left' : ''}, ${formatGBP(pence / 100).replace(/\.00$/, '')}`
}

/** What its row asks for: another state is another button, or another amount. */
export const stepState = (step: PaydayStepLine) => [stepOpen(step), step.amount, step.changedFrom].join(':')

/**
 * One account's run of steps: "From Nationwide Ben · 4 sends", then "In Monzo Ben · 5 moves". A send with no known
 * source (no "Pay lands in") is grouped under the account it funds, with its moves.
 */
export type StepGroup = { key: string; accountId: string; source: 'from' | 'in' | 'to'; steps: PaydayStepLine[]; sends: number; moves: number }

export function stepGroups(steps: readonly PaydayStepLine[]): StepGroup[] {
  const groups = new Map<string, StepGroup>()
  for (const step of steps) {
    const key = step.kind === 'send' ? step.from || step.to : step.from
    const group = groups.get(key) ?? groups.set(key, { key, accountId: key, source: 'in', steps: [], sends: 0, moves: 0 }).get(key)!
    group.steps.push(step)
    if (step.kind === 'send') { group.sends++; if (step.from) group.source = 'from'; else if (group.source !== 'from') group.source = 'to' }
    else group.moves++
  }
  return [...groups.values()]
}

/** The next step to make: the first still open that isn't waiting for someone else's money. */
export const nextStepOf = (steps: readonly PaydayStepLine[], after?: string) => steps.find(step => step.id !== after && stepOpen(step) && !step.waitingOn?.length)

/** What to copy for a step: its amount, or only the difference when it changed since it was ticked. */
export const copyPenceOf = (step: PaydayStepLine) => step.changedFrom !== undefined ? Math.abs(step.amount - step.changedFrom) : step.amount

/** The newest tick among some steps (ISO). */
export const lastTickAt = (steps: readonly PaydayStepLine[]) => steps.flatMap(step => step.ticked ? [step.ticked.at] : []).sort().at(-1)

/** A person's sends against their pay: "£4,382.63 of your £4,500.00 pay · £117.37 stays in Nationwide Ben". */
export function paySitting(person: PaydayPerson, payPence: number): { sent: number; pay: number; stays: number; from?: string } | undefined {
  const sends = person.steps.filter(step => step.kind === 'send')
  if (!sends.length || payPence <= 0) return undefined
  const sent = sends.reduce((total, step) => total + step.amount, 0)
  const from = sends.find(step => step.from)?.from
  return { sent, pay: payPence, stays: payPence - sent, ...from ? { from } : {} }
}

/** What changes from the month before: the plan's items and pay, and the steps whose amount moved. */
export type PaydayChanges = { plan: PlanChanges; steps: Array<{ step: PaydayStepLine; from: number; to: number }>; of: number }

/** The changes a person's sitting shows: the plan's, and their own steps' and the joint moves' (`of` counts those steps). */
export function paydayChanges(document: BudgetDocument, state: PaydayMonthState, person: string | undefined): PaydayChanges {
  const mine = [...state.people.find(row => row.person === person)?.steps ?? [], ...state.joint.steps]
  const steps = state.changed.flatMap(change => { const step = mine.find(row => row.id === change.stepId); return step ? [{ step, from: change.from, to: change.to }] : [] })
  return { plan: planChanges(document, shiftMonth(state.month, -1), state.month), steps, of: mine.length }
}

/** Every step in the month is ticked at today's amount (and there are some). */
export function monthFundedState(state: PaydayMonthState): boolean {
  const all = [...state.people.flatMap(row => row.steps), ...state.joint.steps]
  return all.length > 0 && all.every(step => !stepOpen(step))
}

/** The record's one line: "January funded · Thu 24 Dec"; `count` is the steps the fold names. */
export function fundedSummary(state: PaydayMonthState): { count: number; at?: string; /** Ticks stored as confirmed later. */ confirmedLater: number } {
  const all = [...state.people.flatMap(row => row.steps), ...state.joint.steps]
  const at = lastTickAt(all)
  return { count: all.length, ...at ? { at } : {}, confirmedLater: all.filter(step => step.ticked?.confirmedLater).length }
}
