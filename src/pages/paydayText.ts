import type { BudgetDocument } from '../domain/budgetDocument'
import { bankName, isStaleStep, movedApart } from '../domain/bankMakes'
import { alreadyCovered, copyPenceOf, stepOpen, toMake } from '../domain/paydayFlow'
import type { AwaitedSend } from '../domain/paydayMoves'
import { providerFor } from '../domain/providers'
import type { PaydayPerson, PaydayStepLine } from '../domain/sectionsModel'
import type { Ending } from '../domain/transfersRun'
import { list } from '../formatting/list'
import { monthName } from '../formatting/month'
import type { BankCheck } from '../state/useBankCheck'
import { shortAccountLabels } from './budgetLabels'
import type { MoveNames } from './moveListWords'
import { pounds } from './spendingFormat'
import type { PaydayPlace } from './useNorthPayday'

/** What Payday and Do my transfers both say about a move. */

/** "£310.00 = your £350.00 to Ada, less Ada's £40.00 to you", on the netted send. */
export function nettingText(step: PaydayStepLine, name: (personId: string) => string, own: boolean): string | undefined {
  if (!step.netting) return undefined
  const owner = name(step.id.split(':')[0]!), other = name(step.netting.personId)
  return `${pounds(step.amount)} = ${own ? 'your' : `${owner}’s`} ${pounds(step.netting.ownPence)} to ${other}, less ${other}’s ${pounds(step.netting.otherPence)} to ${own ? 'you' : owner}`
}

/** The sends a move waits for, each as "Ben’s £436.70". */
export const waitsText = (step: PaydayStepLine, people: readonly PaydayPerson[], whose: (personId: string) => string): string[] =>
  (step.waitingOn ?? []).flatMap(key => people.flatMap(row => row.steps.filter(item => item.id === key).map(item => `${whose(row.person)} ${pounds(item.amount)}`)))

/** Where one of your moves goes, in Do my transfers: "Monzo Joint", "your Spending", or who a netted send goes to. */
export const moveTo = (document: BudgetDocument, step: PaydayStepLine): string =>
  step.kind === 'move' ? `your ${document.budget.pots.find(pot => pot.id === step.to)?.name ?? 'Pot'}`
    : step.netting ? document.household.adults.find(adult => adult.id === step.netting!.personId)?.name ?? 'Person'
      : shortAccountLabels(document.budget.accounts, document.household.adults).get(step.to) ?? 'Account'

/** The amount a move leads with: what to send now, or what went when that already covers the plan. */
export const movePence = (step: PaydayStepLine): number => alreadyCovered(step) ? step.changedFrom! : copyPenceOf(step)

/** The count and the bar once the month is at its end: always full, even with no moves to count. */
export const endFrame = (ending: Ending, month: string, moves: number): { count: string; segments: 'done'[] } => ({
  count: ending === 'funded' ? `${monthName(month)} is funded` : `Joint pot moves · ${moves} of ${moves}`,
  segments: Array.from({ length: Math.max(moves, 1) }, () => 'done'),
})

/** "your £2,215.45 and £704.75, and Ben’s £1,552.27": sends still to arrive, each person named once. */
export function sendsText(sends: ReadonlyArray<{ personId: string; pence: number }>, whose: (personId: string) => string): string {
  const people = [...new Set(sends.map(send => send.personId))].map(personId => ({ personId, amounts: sends.filter(send => send.personId === personId).map(send => pounds(send.pence)) }))
  const parts = people.map(({ personId, amounts }) => `${whose(personId)} ${list(amounts)}`)
  // A comma keeps one person's amounts apart from the next's.
  return parts.length > 1 && people.some(row => row.amounts.length > 1) ? `${parts.slice(0, -1).join(', ')}, and ${parts.at(-1)}` : list(parts)
}

/** "Ready once Ben’s £1,540.00 reaches Monzo Joint.", for moves North makes once their money is there. */
export function readyText(document: BudgetDocument, waits: readonly AwaitedSend[], viewer: string): string {
  const once = [...new Map(waits.map(row => [row.step.id, row])).values()], missing = once.filter(row => !alreadyCovered(row.step)), accounts = [...new Set(missing.map(row => row.step.to))]
  const whose = (personId: string) => personId === viewer ? 'your' : `${document.household.adults.find(adult => adult.id === personId)?.name ?? 'Person'}’s`
  // Sent, for more than is needed now: it's there, and only whoever sent it can say so.
  if (!missing.length) return `Ready once ${list([...new Set(once.map(row => whose(row.personId)))])} moves are checked.`
  const sends = sendsText(missing.map(row => ({ personId: row.personId, pence: copyPenceOf(row.step) })), whose)
  return accounts.length === 1 ? `Ready once ${sends} ${missing.length === 1 ? 'reaches' : 'reach'} ${shortAccountLabels(document.budget.accounts, document.household.adults).get(accounts[0]!) ?? 'the account'}.` : `Ready once ${sends} are sent.`
}

/** What the places of a move North makes are called. */
export function paydayNames(document: BudgetDocument, place: PaydayPlace | undefined): MoveNames {
  const account = shortAccountLabels(document.budget.accounts, document.household.adults).get(place?.accountId ?? '') ?? 'the account', pot = document.budget.pots.find(row => row.id === place?.potId)?.name ?? 'the pot'
  return { from: place?.back ? pot : account, to: place?.back ? account : pot, account, bank: place ? bankName(document, place.potId) : 'The bank' }
}

/** Why the rest of a move someone ticked stays with them. */
export const tickedText = (step: PaydayStepLine) => `${pounds(step.changedFrom!)} was ticked as done, so the rest is yours to move.`
/** "Yours to move in Monzo", over the moves North can't make. */
export function yoursTitle(document: BudgetDocument, steps: readonly PaydayStepLine[]): string {
  const banks = new Set(steps.map(step => providerFor(document.budget.accounts.find(account => account.id === step.from)?.provider ?? '').name))
  return `Yours to move${banks.size === 1 ? ` in ${[...banks][0]}` : ''}`
}

/** What a pot move is called: "£900.00 to Tax savings". One already part made asks for the rest. `pence`: what North was asked for, when that's another amount. */
export function potMoveText(document: BudgetDocument, step: PaydayStepLine, check: BankCheck, month: string, pence?: number): string {
  const name = document.budget.pots.find(pot => pot.id === step.to)?.name ?? 'Pot'
  if (stepOpen(step) && isStaleStep(document, step, check.stale)) return `${pounds(step.amount)} to ${name}`
  const isRest = toMake(step) && step.changedFrom !== undefined && (pence ?? movePence(step)) === movePence(step)
  return `${alreadyCovered(step) ? 'Already moved ' : ''}${pounds(pence ?? movedApart(document, step, check.moved(month))?.pence ?? movePence(step))}${isRest ? ' more' : ''} to ${name}`
}
