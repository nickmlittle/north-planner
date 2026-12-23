import { bankMakesStep, bankName, isLinked, isStaleStep, type MovedStep } from '../domain/bankMakes'
import type { BudgetDocument } from '../domain/budgetDocument'
import { stepOpen } from '../domain/paydayFlow'
import type { PaydayStepLine } from '../domain/sectionsModel'
import { list } from '../formatting/list'
import type { BankCheck } from '../state/useBankCheck'
import { pounds } from './spendingFormat'

/** What Payday, Do my transfers, Moves and Pay say of moves the bank records. */

/** "North ticks these when Monzo shows them.", in place of a Sent it on each. */
export const ticksText = (bank: string, count: number) => count === 1 ? `North ticks this when ${bank} shows it.` : `North ticks these when ${bank} shows them.`

/** "Can’t reach Monzo, last checked 09:12. These are the plan’s amounts." */
export const planOnlyText = ({ line = '' }: Pick<BankCheck, 'line'>, count: number) => `${line}${line.endsWith('…') ? '' : '.'} ${count === 1 ? 'This is the plan’s amount.' : 'These are the plan’s amounts.'}`

/** "£10.00 less than planned". */
export const apartText = (movedPence: number, plannedPence: number) => `${pounds(Math.abs(plannedPence - movedPence))} ${movedPence < plannedPence ? 'less' : 'more'} than planned`

/** "£630.00 moved, £10.00 less than planned", on a step still asking for the rest. */
export const partMovedText = (step: PaydayStepLine) => `${pounds(step.changedFrom!)} moved, ${apartText(step.changedFrom!, step.amount)}`

/** "Moved 09:38", or "Moved 09:38, £10.00 less than planned" for a step done at another amount. */
export const movedText = (when: string, step: PaydayStepLine, apart: MovedStep | undefined) => `Moved ${when}${apart ? `, ${apartText(apart.pence, step.amount)}` : ''}`

/** The open steps still to show at the bank. */
export const awaited = (document: BudgetDocument, steps: readonly PaydayStepLine[]) => steps.filter(step => stepOpen(step) && bankMakesStep(document, step))

/** One line for a run of steps: who ticks them, which to tick by hand, or that the bank can't be asked. Nothing with none linked, or none open. */
export function stepsLine(document: BudgetDocument, steps: readonly PaydayStepLine[], check: BankCheck): string | undefined {
  const open = awaited(document, steps), stale = open.filter(step => isStaleStep(document, step, check.stale))
  if (stale.length) return planOnlyText(check, stale.length)
  if (!steps.some(step => bankMakesStep(document, step))) return undefined
  const byHand = steps.filter(step => step.kind === 'move' && stepOpen(step) && !isLinked(document, step.to)).map(step => document.budget.pots.find(pot => pot.id === step.to)?.name ?? 'Pot')
  return [open.length ? ticksText(bankName(document, open[0]!.to), open.length) : '',
    byHand.length ? `${list(byHand)} ${byHand.length === 1 ? 'isn’t linked, so tick it yourself.' : 'aren’t linked, so tick them yourself.'}` : ''].filter(Boolean).join(' ') || undefined
}
