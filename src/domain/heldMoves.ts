import { toMake, stepOpen, type PaydayMonthState } from './paydayFlow'
import type { PaydayStepLine } from './sectionsModel'

/**
 * What an open move shows is what someone goes to the bank and sends, so it's what Sent it records, whatever the plan
 * does meanwhile. A move is held from when it's first shown until its tick changes: sent here, or by someone else. The
 * plan's change is asked for then. Pure; the pages keep it for as long as they're open and never store it.
 */
export type HeldMove = { step: PaydayStepLine; /** How it differed from the month before, as `paydayMonth` has it. */ change?: PaydayMonthState['changed'][number] }
export type HeldMoves = ReadonlyMap<string, HeldMove>

/** What its tick recorded; none for a move never sent. */
const tickedPence = (step: PaydayStepLine) => step.ticked && (step.changedFrom ?? step.amount)
const stillHeld = (held: HeldMove | undefined, step: PaydayStepLine): held is HeldMove =>
  !!held && held.step.ticked?.at === step.ticked?.at && tickedPence(held.step) === tickedPence(step)

/**
 * Holds the moves on screen (`shown`), and lets go of those whose tick has changed. One already sent for more than is
 * needed has nothing to send, so it follows the plan. One the plan has dropped isn't shown, but keeps its amount in case
 * it comes back. The same map comes back when nothing changes.
 */
export function holdMoves(held: HeldMoves, state: PaydayMonthState, shown: Iterable<string>): HeldMoves {
  const on = new Set(shown), next = new Map(held)
  let changed = false
  for (const step of [...state.people.flatMap(row => row.steps), ...state.joint.steps]) {
    if (next.has(step.id) && !stillHeld(next.get(step.id), step)) { next.delete(step.id); changed = true }
    if (next.has(step.id) || !on.has(step.id) || !toMake(step)) continue
    const change = state.changed.find(row => row.stepId === step.id)
    next.set(step.id, { step, ...change ? { change } : {} })
    changed = true
  }
  return changed ? next : held
}

/** The month as the page shows it: held moves at the amount they had, everything else as it is. */
export function heldMonth(state: PaydayMonthState, held: HeldMoves): PaydayMonthState {
  const kept = new Map<string, HeldMove>()
  const hold = (steps: readonly PaydayStepLine[]) => steps.map((step): PaydayStepLine => {
    const was = held.get(step.id)
    if (!stillHeld(was, step)) return step
    kept.set(step.id, was)
    const { changedFrom, netting, ...rest } = step
    void changedFrom; void netting
    return { ...rest, amount: was.step.amount, ...was.step.changedFrom !== undefined ? { changedFrom: was.step.changedFrom } : {}, ...was.step.netting ? { netting: was.step.netting } : {} }
  })
  const done = (steps: readonly PaydayStepLine[]) => steps.filter(step => !stepOpen(step)).length
  const people = state.people.map(row => { const steps = hold(row.steps); return { ...row, steps, done: done(steps) } })
  const joint = hold(state.joint.steps)
  if (!kept.size) return state
  return { ...state, people, joint: { ...state.joint, steps: joint, done: done(joint) },
    changed: [...state.changed.filter(row => !kept.has(row.stepId)), ...[...kept.values()].flatMap(row => row.change ?? [])] }
}
