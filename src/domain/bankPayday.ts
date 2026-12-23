import type { BankMove } from './accountData'
import type { BudgetDocument } from './budgetDocument'
import { addDays, localDate, shiftMonth } from './cardTracker'
import { monthPaydayPlans } from './monthStages'
import { arrivalDate } from './payConfirmation'
import { HOUSEHOLD } from './personTransfers'
import { paydaySteps } from './transferTicks'

/**
 * Which of the bank's moves made which payday step. A step is open until the bank's own moves make it, whatever was ticked
 * by hand. Where two steps could be meant, or the amount isn't right, nothing is matched.
 */

/** Payday money arrives within this many days of the pay; the exact amount, this many before it too. */
const NEAR_DAYS = 3

/** A step into a pot, and when money for it counts. Dates are inclusive. */
export type PaydayStepWindow = {
  month: string
  stepKey: string
  potId: string
  amountPence: number
  /** Each payer's payday and the days after it. */
  near: Array<{ from: string; to: string }>
  /** From here the step's exact amount counts, until `before`, when the next month's begins. */
  from: string
  before: string
  /** The last of `near`: more may follow until then. */
  settledAfter: string
}
export type PaydayMove = { potId: string; date: string; pence: number; label: BankMove['label'] }

/** The payday steps into these pots for the months from `first` to `last`. A step with no pay day set has no window. */
export function paydayWindows(document: BudgetDocument, potIds: ReadonlySet<string>, first: string, last: string): PaydayStepWindow[] {
  const adults = document.household.adults.map(person => person.id)
  const starts = (month: string, payers: readonly string[]) => payers.flatMap(personId => {
    const payday = arrivalDate(document, month, personId), confirmed = document.payConfirmations?.[month]?.[personId]?.at
    if (!payday) return []
    const from = addDays(payday, -NEAR_DAYS), said = confirmed ? localDate(new Date(confirmed)) : from
    return [{ payday, from: said < from ? said : from }]
  })
  const windows: PaydayStepWindow[] = []
  for (let month = first; month <= last; month = shiftMonth(month, 1)) {
    for (const step of paydaySteps(monthPaydayPlans(document, month).plans)) {
      if (step.kind !== 'move' || !step.potId || !potIds.has(step.potId) || step.amountPence <= 0) continue
      const payers = step.personId === HOUSEHOLD ? adults : [step.personId], mine = starts(month, payers)
      if (!mine.length) continue
      const near = mine.map(row => ({ from: row.payday, to: addDays(row.payday, NEAR_DAYS) })), settledAfter = near.map(row => row.to).sort().at(-1)!
      windows.push({
        month, stepKey: step.key, potId: step.potId, amountPence: step.amountPence, near, settledAfter,
        from: mine.map(row => row.from).sort()[0]!, before: starts(shiftMonth(month, 1), payers).map(row => row.from).sort()[0] ?? addDays(settledAfter, 1),
      })
    }
  }
  return windows
}

export const isNear = (step: PaydayStepWindow, date: string) => step.near.some(row => date >= row.from && date <= row.to)

/** The step each move made. `moves` are oldest first; `done` is what's been answered as each step already, and gains what's matched. */
export function matchPayday<T extends PaydayMove>(steps: readonly PaydayStepWindow[], moves: readonly T[], done: Map<PaydayStepWindow, number>): Map<T, PaydayStepWindow> {
  const made = new Map<T, PaydayStepWindow>()
  const needs = (step: PaydayStepWindow) => step.amountPence - (done.get(step) ?? 0)
  const make = (move: T, step: PaydayStepWindow) => { made.set(move, step); done.set(step, (done.get(step) ?? 0) + move.pence) }
  const open = (move: T) => steps.filter(step => step.potId === move.potId && needs(step) > 0)
  const left = (label?: BankMove['label']) => moves.filter(move => !made.has(move) && (label ? move.label === label : move.label === 'person' || move.label === 'salary-sorter'))

  for (const move of left('salary-sorter')) {
    const fits = open(move).filter(step => isNear(step, move.date))
    if (fits.length === 1) make(move, fits[0]!)
  }
  /** Moves of exactly what one open step needs. Late ones wait until the payday's own moves have been matched. */
  const exact = (late: boolean) => {
    for (const move of left()) {
      const fits = open(move).filter(step => needs(step) === move.pence && move.date >= step.from && move.date < step.before)
      if (fits.length !== 1) continue
      const isLate = move.date > fits[0]!.settledAfter
      if (isLate === late && (!isLate || move.label === 'person')) make(move, fits[0]!)
    }
  }
  exact(false)
  // Several that come to it, in the order they were made.
  for (const step of steps) {
    const parts = left('person').filter(move => move.potId === step.potId && isNear(step, move.date))
    if (parts.some(move => open(move).some(other => other !== step && isNear(other, move.date)))) continue
    let total = 0
    const upTo = parts.findIndex(move => (total += move.pence) === needs(step))
    if (upTo >= 0) for (const move of parts.slice(0, upTo + 1)) make(move, step)
  }
  exact(true)
  return made
}
