import type { BankMove } from './accountData'
import type { ExtraLedger } from './bankExtra'
import type { BudgetDocument } from './budgetDocument'
import { addDays, localDate, shiftMonth } from './cardTracker'
import { extraKey, extraPot } from './extraKeys'
import { monthPaydayPlans } from './monthStages'
import { liveOn } from './monthlyBudget'
import { arrivalDate } from './payConfirmation'
import { HOUSEHOLD } from './personTransfers'
import { paydaySteps } from './transferTicks'

/**
 * Which of the bank's moves made which payday step. A step is open until the bank's own moves make it, whatever was ticked
 * by hand. From payday until three days after, whatever goes into its pot counts towards it. Outside that, only exactly what
 * it still needs does. Where two steps could be meant, nothing is matched. North's own was asked for as a step, so it
 * always counts, whatever the plan asks for since.
 *
 * Pay above, or below, the amount someone lives on has steps too, which can want money out of a pot.
 */

/** Payday money arrives within this many days of the pay; the exact amount, this many before it too. */
export const NEAR_DAYS = 3

/** A step into a pot, and when money for it counts. Dates are inclusive. `backKey` is the step for money out of the same pot. */
export type PaydayStepWindow = {
  month: string
  stepKey: string
  potId: string
  amountPence: number
  /** Pay above or below a set amount: the ledger says what it needs. `unsaid` until someone says how much came in. */
  extra?: { personId: string; way: 'goal' | 'rest'; backKey?: string; unsaid?: true }
  /** From here the step's exact amount counts, until `before`, when the next month's begins. */
  from: string
  before: string
  /** Any amount counts from here, the first payer's payday or when they said their pay was in, to `settledAfter`. */
  opens: string
  /** Three days after the last payer's payday: more may follow until then. */
  settledAfter: string
}
/** `pence` is less than £0 out of the pot, and `goesOn` when the same amount then arrived somewhere else. `ownerId`: whose own pot it left, when that was in another account. It counts for a household step or one of theirs. */
export type PaydayMove = { potId: string; date: string; pence: number; label: BankMove['label']; ownerId?: string; goesOn?: boolean; byNorth?: boolean }

/** The payday steps into these pots for the months from `first` to `last`. A step with no pay day set has no window. `said` has the steps answered, by month. */
export function paydayWindows(document: BudgetDocument, potIds: ReadonlySet<string>, first: string, last: string, said: ReadonlyMap<string, readonly string[]> = new Map()): PaydayStepWindow[] {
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
    for (const personId of adults) {
      const rule = liveOn(document.budget, personId, month), [payday] = rule ? starts(month, [personId]) : []
      if (!rule || !payday) continue
      const settledAfter = addDays(payday.payday, NEAR_DAYS), unsaid = document.payConfirmations?.[month]?.[personId]?.amountPence === undefined
      const window = (way: 'goal' | 'rest', potId: string): PaydayStepWindow[] => potIds.has(potId) ? [{
        month, stepKey: extraKey[way](personId, potId), potId, amountPence: 0, from: payday.from, opens: payday.opens, settledAfter,
        before: starts(shiftMonth(month, 1), [personId])[0]?.from ?? addDays(settledAfter, 1),
        extra: { personId, way, ...way === 'rest' ? { backKey: extraKey.topUp(personId, potId) } : {}, ...unsaid ? { unsaid } : {} },
      }] : []
      // Money that went to a pot the amount no longer names can still come back from it.
      const before = Object.keys(document.ticks?.[month] ?? {}).concat(said.get(month) ?? []).flatMap(key => { const row = extraPot(key); return row?.personId === personId && row.way !== 'goal' ? [row.potId] : [] })
      windows.push(...rule.goal && rule.goal.from <= month ? window('goal', rule.goal.potId) : [], ...[...new Set([rule.restPotId, ...before])].flatMap(potId => window('rest', potId)))
    }
  }
  return windows
}

/** The step's payday window: any amount into its pot counts. */
export const isPaydayOf = (step: PaydayStepWindow, date: string) => date >= step.opens && date <= step.settledAfter
const only = <T>(rows: readonly T[]): T | undefined => rows.length === 1 ? rows[0] : undefined

type Done = Map<PaydayStepWindow, number>
/** What a step still needs: less than £0 is to come out of its pot. */
export const stillNeeds = (step: PaydayStepWindow, done: Done, ledger: ExtraLedger): number => !step.extra ? step.amountPence - (done.get(step) ?? 0)
  : step.extra.unsaid ? 0 : ledger.need(step.month, step.extra.personId, step.extra.way, step.potId)
/** The step's key for money this way. */
export const keyOf = (step: PaydayStepWindow, pence: number): string => pence < 0 ? step.extra?.backKey ?? step.stepKey : step.stepKey

/** The step each move made. `moves` are oldest first; `done` is what's been answered as each step already, and gains what's matched. */
export function matchPayday<T extends PaydayMove>(steps: readonly PaydayStepWindow[], moves: readonly T[], done: Done, ledger: ExtraLedger): Map<T, PaydayStepWindow> {
  const made = new Map<T, PaydayStepWindow>()
  const needs = (step: PaydayStepWindow) => stillNeeds(step, done, ledger)
  const isFor = (step: PaydayStepWindow, { potId, ownerId }: T) => step.potId === potId && (!ownerId || [HOUSEHOLD, ownerId].some(id => step.stepKey.startsWith(`${id}:`)))
  /** Money out makes only a step that wants it out, and never more than it wants. */
  const wants = (step: PaydayStepWindow, { pence }: T) => step.extra?.unsaid ? pence > 0 || !!step.extra.backKey : pence > 0 ? needs(step) > 0 : needs(step) <= pence
  const open = (move: T) => steps.filter(step => isFor(step, move) && wants(step, move))
  const isExact = (step: PaydayStepWindow, move: T) => needs(step) === move.pence && move.date >= step.from && move.date < step.before
  /** The one open step it could be, or the one it's exactly the rest of. */
  const onPayday = (move: T) => {
    const fits = open(move).filter(step => isPaydayOf(step, move.date) && !move.goesOn || isExact(step, move) && move.date <= step.settledAfter)
    const step = only(fits) ?? only(fits.filter(row => isExact(row, move)))
    return step?.extra?.unsaid ? undefined : step
  }
  const late = (move: T) => {
    const step = only(open(move).filter(row => isExact(row, move)))
    return step && move.label === 'person' && move.date > step.settledAfter ? step : undefined
  }
  const norths = (move: T) => move.byNorth ? only(steps.filter(step => !step.extra && isFor(step, move) && move.date >= step.from && move.date < step.before)) : undefined
  /** The oldest that can be known: Late ones wait until the payday's own have been, and North's until last, as they'd leave the exact amount matching nothing. */
  const next = () => {
    const left = moves.filter(move => !made.has(move) && (move.byNorth || move.label === 'person' || move.label === 'salary-sorter'))
    for (const find of [onPayday, late, norths]) for (const move of left) {
      const step = find(move)
      if (step) return { move, step }
    }
  }
  // Each one known can leave only one step that another could be.
  for (let found = next(); found; found = next()) {
    made.set(found.move, found.step)
    if (found.step.extra) ledger.count(found.step.month, keyOf(found.step, found.move.pence), Math.abs(found.move.pence))
    else done.set(found.step, (done.get(found.step) ?? 0) + found.move.pence)
  }
  return made
}
