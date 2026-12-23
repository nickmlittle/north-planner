import type { BankMove } from './accountData'
import type { BudgetDocument } from './budgetDocument'
import { addDays, localDate, shiftMonth } from './cardTracker'
import { monthPaydayPlans } from './monthStages'
import { arrivalDate } from './payConfirmation'
import { HOUSEHOLD } from './personTransfers'
import { paydaySteps } from './transferTicks'

/**
 * Which of the bank's moves made which payday step. A step is open until the bank's own moves make it, whatever was ticked
 * by hand. From payday until three days after, whatever goes into its pot counts towards it. Outside that, only exactly what
 * it still needs does. Where two steps could be meant, nothing is matched.
 */

/** Payday money arrives within this many days of the pay; the exact amount, this many before it too. */
const NEAR_DAYS = 3

/** A step into a pot, and when money for it counts. Dates are inclusive. */
export type PaydayStepWindow = {
  month: string
  stepKey: string
  potId: string
  amountPence: number
  /** From here the step's exact amount counts, until `before`, when the next month's begins. */
  from: string
  before: string
  /** Any amount counts from here, the first payer's payday or when they said their pay was in, to `settledAfter`. */
  opens: string
  /** Three days after the last payer's payday: more may follow until then. */
  settledAfter: string
}
/** `ownerId`: whose own pot it left, when that was in another account. It counts for a household step or one of theirs. */
export type PaydayMove = { potId: string; date: string; pence: number; label: BankMove['label']; ownerId?: string }

/** The payday steps into these pots for the months from `first` to `last`. A step with no pay day set has no window. */
export function paydayWindows(document: BudgetDocument, potIds: ReadonlySet<string>, first: string, last: string): PaydayStepWindow[] {
  const adults = document.household.adults.map(person => person.id)
  const starts = (month: string, payers: readonly string[]) => payers.flatMap(personId => {
    const payday = arrivalDate(document, month, personId), confirmed = document.payConfirmations?.[month]?.[personId]?.at
    if (!payday) return []
    const from = addDays(payday, -NEAR_DAYS), said = confirmed ? localDate(new Date(confirmed)) : from
    return [{ payday, from: said < from ? said : from, opens: said < payday && confirmed ? said : payday }]
  })
  const windows: PaydayStepWindow[] = []
  for (let month = first; month <= last; month = shiftMonth(month, 1)) {
    for (const step of paydaySteps(monthPaydayPlans(document, month).plans)) {
      if (step.kind !== 'move' || !step.potId || !potIds.has(step.potId) || step.amountPence <= 0) continue
      const payers = step.personId === HOUSEHOLD ? adults : [step.personId], mine = starts(month, payers)
      if (!mine.length) continue
      const settledAfter = addDays(mine.map(row => row.payday).sort().at(-1)!, NEAR_DAYS)
      windows.push({
        month, stepKey: step.key, potId: step.potId, amountPence: step.amountPence, opens: mine.map(row => row.opens).sort()[0]!, settledAfter,
        from: mine.map(row => row.from).sort()[0]!, before: starts(shiftMonth(month, 1), payers).map(row => row.from).sort()[0] ?? addDays(settledAfter, 1),
      })
    }
  }
  return windows
}

/** The step's payday window: any amount into its pot counts. */
export const isPaydayOf = (step: PaydayStepWindow, date: string) => date >= step.opens && date <= step.settledAfter
const only = <T>(rows: readonly T[]): T | undefined => rows.length === 1 ? rows[0] : undefined

/** The step each move made. `moves` are oldest first; `done` is what's been answered as each step already, and gains what's matched. */
export function matchPayday<T extends PaydayMove>(steps: readonly PaydayStepWindow[], moves: readonly T[], done: Map<PaydayStepWindow, number>): Map<T, PaydayStepWindow> {
  const made = new Map<T, PaydayStepWindow>()
  const needs = (step: PaydayStepWindow) => step.amountPence - (done.get(step) ?? 0)
  const isFor = (step: PaydayStepWindow, { potId, ownerId }: T) => step.potId === potId && (!ownerId || [HOUSEHOLD, ownerId].some(id => step.stepKey.startsWith(`${id}:`)))
  const open = (move: T) => steps.filter(step => isFor(step, move) && needs(step) > 0)
  const isExact = (step: PaydayStepWindow, move: T) => needs(step) === move.pence && move.date >= step.from && move.date < step.before
  /** The one open step it could be, or the one it's exactly the rest of. */
  const onPayday = (move: T) => {
    const fits = open(move).filter(step => isPaydayOf(step, move.date) || isExact(step, move) && move.date <= step.settledAfter)
    return only(fits) ?? only(fits.filter(step => isExact(step, move)))
  }
  const late = (move: T) => {
    const step = only(open(move).filter(row => isExact(row, move)))
    return step && move.label === 'person' && move.date > step.settledAfter ? step : undefined
  }
  /** The oldest that can be known. Late ones wait until the payday's own have been. */
  const next = () => {
    const left = moves.filter(move => !made.has(move) && (move.label === 'person' || move.label === 'salary-sorter'))
    for (const find of [onPayday, late]) for (const move of left) {
      const step = find(move)
      if (step) return { move, step }
    }
  }
  // Each one known can leave only one step that another could be.
  for (let found = next(); found; found = next()) {
    made.set(found.move, found.step)
    done.set(found.step, (done.get(found.step) ?? 0) + found.move.pence)
  }
  return made
}
