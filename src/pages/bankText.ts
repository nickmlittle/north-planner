import { bankMakesStep, bankName, closedText, isClosed, isLinked, isStaleExtra, isStaleStep, type MovedStep } from '../domain/bankMakes'
import type { BudgetDocument } from '../domain/budgetDocument'
import type { ExtraStep } from '../domain/liveOn'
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
export const partMovedText = (step: Pick<PaydayStepLine, 'changedFrom' | 'amount'>) => `${pounds(step.changedFrom!)} moved, ${apartText(step.changedFrom!, step.amount)}`

/** "Moved 09:38", or "Moved 09:38, £10.00 less than planned" for a step done at another amount. */
export const movedText = (when: string, step: PaydayStepLine, apart: MovedStep | undefined) => `Moved ${when}${apart ? `, ${apartText(apart.pence, step.amount)}` : ''}`

/** The open steps still to show at the bank. */
export const awaited = (document: BudgetDocument, steps: readonly PaydayStepLine[]) => steps.filter(step => stepOpen(step) && bankMakesStep(document, step))

/** Who ticks the moves for these pots: the bank, or a person. */
function whoTicks(document: BudgetDocument, byBank: readonly string[], byHand: readonly string[]): string | undefined {
  const names = byHand.map(potId => document.budget.pots.find(pot => pot.id === potId)?.name ?? 'Pot')
  return [byBank.length ? ticksText(bankName(document, byBank[0]!), byBank.length) : '',
    names.length ? `${list(names)} ${names.length === 1 ? 'isn’t linked, so tick it yourself.' : 'aren’t linked, so tick them yourself.'}` : ''].filter(Boolean).join(' ') || undefined
}

/** One line for a run of steps: who ticks them, which to tick by hand, or that the bank can't be asked. Nothing with none linked, or none open. */
export function stepsLine(document: BudgetDocument, steps: readonly PaydayStepLine[], check: BankCheck): string | undefined {
  const awaiting = awaited(document, steps), closed = [...new Set(awaiting.map(step => step.to).filter(potId => isClosed(document, potId)))]
  // A closed pot's moves are never made, so the rest are said as they'd be without them.
  const open = awaiting.filter(step => !closed.includes(step.to)), stale = open.filter(step => isStaleStep(document, step, check.stale)), gone = closed.length ? `${closedText(document, closed)}.` : ''
  if (stale.length) return [planOnlyText(check, stale.length), gone].filter(Boolean).join(' ')
  if (!steps.some(step => bankMakesStep(document, step))) return undefined
  const ticks = whoTicks(document, open.map(step => step.to), steps.filter(step => step.kind === 'move' && stepOpen(step) && !isLinked(document, step.to)).map(step => step.to))
  return [gone, ticks].filter(Boolean).join(' ') || undefined
}

/** The same for pay above or below a set amount. While the bank can't be checked those moves have no amount, so only that is said. */
export function extraLine(document: BudgetDocument, steps: readonly ExtraStep[], check: BankCheck): string | undefined {
  const open = steps.filter(step => step.amountPence), isBanks = (step: ExtraStep) => step.kind === 'move' && bankMakesStep(document, { kind: 'move', to: step.potId! })
  if (open.some(step => isStaleExtra(document, steps, step, check.stale))) return `${check.line}${check.line?.endsWith('…') ? '' : '.'}`
  if (!steps.some(isBanks)) return undefined
  return whoTicks(document, open.filter(isBanks).map(step => step.potId!), open.filter(step => step.kind === 'move' && !isBanks(step)).map(step => step.potId!))
}
