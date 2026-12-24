import { list } from '../formatting/list'
import { linkOf, type AccountData } from './accountData'
import type { NamedMove } from './bankMoveNames'
import { BANK_MARK, isFromBank, plannedTotals } from './bankRecords'
import type { BudgetDocument } from './budgetDocument'
import { SETTLE_PAY_KEY } from './cardStatements'
import { cardTracker } from './cardTracker'
import type { ExtraStep } from './liveOn'
import { mainPotOf, potFirst, type BudgetDestination, type BudgetPot } from './monthlyBudget'
import { destinationSide } from './ownership'
import { checkedOf } from './potBalances'
import { providerFor } from './providers'
import type { PaydayStepLine } from './sectionsModel'
import type { PaydayStep } from './transferTicks'

/**
 * Whether the bank makes a move's record, so nobody is asked to tick it, and whether North knows enough to ask for the
 * money at all. `document` is the budget as the screens have it, with the bank applied: a linked pot is one whose balance
 * is the bank's reading. With nothing linked, every answer is no.
 */

type Doc = Pick<BudgetDocument, 'budget' | 'card'>

/** The pot is linked and has a reading. */
export function isLinked(document: Doc, potId: string): boolean {
  const checked = checkedOf(document, potId)
  return !!checked && isFromBank(checked)
}
/** The linked pot was closed at the bank. It holds nothing, and nothing is asked of it until it's unlinked. */
export const isClosed = (document: Doc, potId: string): boolean => isLinked(document, potId) && !!checkedOf(document, potId)!.closed
/** Every one of them. */
export const closedPots = (document: Doc): BudgetPot[] => document.budget.pots.filter(pot => isClosed(document, pot.id))
/** "Bills is closed at Monzo, so unlink it in Settings". */
export function closedText(document: Doc, potIds: readonly string[]): string {
  const names = document.budget.pots.filter(pot => potIds.includes(pot.id)).map(pot => pot.name), isOne = names.length === 1
  return `${list(names)} ${isOne ? 'is' : 'are'} closed at ${bankName(document, potIds[0]!)}, so unlink ${isOne ? 'it' : 'them'} in Settings`
}
const hubOf = (document: Doc) => cardTracker(document).cards.find(card => card.setAside)?.setAside?.potId
/** The card is paid from a linked pot, so the bank shows its payments. */
export const bankPays = (document: Doc): boolean => { const hub = hubOf(document); return !!hub && isLinked(document, hub) }

/** The card's payment was ticked by someone since its pot was linked, because the bank didn't show it: paid some other way. */
export function paidAnotherWay(document: Doc, statementKey: string, data: AccountData): boolean {
  const tick = cardTracker(document).statements[statementKey]?.ticks?.[SETTLE_PAY_KEY], hub = hubOf(document), link = hub ? linkOf(data, hub) : undefined
  return !!tick?.by && !isFromBank(tick) && !!link && Date.parse(tick.at) >= Date.parse(link.countsFrom)
}

/** The bank behind a linked pot, as people know it. */
export function bankName(document: Doc, potId: string): string {
  const by = checkedOf(document, potId)?.by ?? ''
  return providerFor(by.startsWith(BANK_MARK) ? by.slice(BANK_MARK.length) : by).name
}

/** A payday move into a linked pot. A send is a payment, and money for a main balance stays where it is: both are ticked. */
export const bankMakesStep = (document: Doc, step: Pick<PaydayStepLine, 'kind' | 'to'>): boolean =>
  step.kind === 'move' && isLinked(document, step.to) && !document.budget.pots.find(pot => pot.id === step.to)?.main

/** The same for a step of the plan, as a rule to count ticks with. */
export const bankMakesPlanStep = (document: Doc) => (step: Pick<PaydayStep, 'kind' | 'potId'>): boolean => step.kind === 'move' && !!step.potId && bankMakesStep(document, { kind: 'move', to: step.potId })

/**
 * Money moved between two places. Into or out of the card's pot, the other end can be a pot or an account the bank shows.
 * Between any others, only two linked pots make a record, because the bank doesn't say what a main balance's money was for.
 */
export function bankMakesMove(document: Doc, from: BudgetDestination, to: BudgetDestination): boolean {
  const hub = hubOf(document), ends = [from, to].map(end => potFirst(document.budget, end))
  const isHub = (end: BudgetDestination) => end.kind === 'pot' && end.potId === hub
  const isSeen = (end: BudgetDestination) => end.kind === 'pot' ? isLinked(document, end.potId) : document.budget.pots.some(pot => pot.accountId === end.accountId && isLinked(document, pot.id))
  if (ends.some(isHub)) return ends.every(isSeen)
  return ends.every(end => end.kind === 'pot' && isLinked(document, end.potId) && mainPotOf(document.budget, document.budget.pots.find(pot => pot.id === end.potId)!.accountId)?.id !== end.potId)
}
/** The same for money moved for purchases, between where it was spent from and the card's pot. */
export const bankMakesCardMove = (document: Doc, source: BudgetDestination): boolean => {
  const hub = hubOf(document)
  return !!hub && bankMakesMove(document, source, { kind: 'pot', potId: hub })
}

/** What the bank moved for a payday step, and when it last did. */
export type MovedStep = { pence: number; at: string }
/** What the bank's moves for one month's payday steps came to, by step, whatever was ticked by hand. */
export const movedByStep = (named: readonly NamedMove[], month: string): Map<string, MovedStep> =>
  new Map([...plannedTotals(named).values()].flatMap(({ planned, pence, at }) => 'stepKey' in planned && planned.month === month && pence > 0 ? [[planned.stepKey, { pence, at }] as const] : []))

/** What the bank moved for a step that's done, when that isn't the plan's amount: left as it was, or moved for more. A step left as it was has the plan's amount then on its tick, not what moved. */
export function movedApart(document: Doc, step: PaydayStepLine, moved: ReadonlyMap<string, MovedStep>): MovedStep | undefined {
  if (!step.ticked || step.changedFrom !== undefined || !bankMakesStep(document, step)) return undefined
  const made = isFromBank(step.ticked) ? undefined : moved.get(step.id)
  // What moved after a tick was on top of what the tick was for.
  if (made && !(step.ticked.onLinked && made.at > step.ticked.at)) return made.pence !== step.amount ? made : undefined
  return step.movedPence !== undefined ? { pence: step.movedPence, at: step.ticked.at } : undefined
}

/** North asks for money only on a good reading of the bank less than this old. */
export const FRESH_MS = 60 * 60_000

/**
 * The linked pots North can't ask for money about at `now`: last read in full an hour ago or more, or with a balance their
 * moves don't add up to, or closed at the bank. Another adult's own pots are left out, because `viewer` can't refresh them, but for a closed one. `unsure` are those that
 * don't add up. `until` is when the first of the others goes out of date.
 */
export function stalePots(document: Pick<BudgetDocument, 'budget' | 'card' | 'household'>, data: AccountData, lastGoodAt: (potId: string) => string | undefined, viewer: string, now: number): { stale: Set<string>; unsure: Set<string>; until?: number } {
  const stale = new Set<string>(), unsure = new Set<string>()
  let until: number | undefined
  for (const { potId, unexplainedPence, hasGap } of data.links) {
    if (!isLinked(document, potId)) continue
    if (isClosed(document, potId)) { stale.add(potId); continue }
    const side = destinationSide(document, { kind: 'pot', potId })
    if (side !== 'household' && side !== viewer) continue
    const last = lastGoodAt(potId), ends = last ? Date.parse(last) + FRESH_MS : 0
    if (now >= ends) stale.add(potId)
    else if (unexplainedPence || hasGap) { stale.add(potId); unsure.add(potId) }
    if (now < ends) until = Math.min(until ?? ends, ends)
  }
  return { stale, unsure, ...until ? { until } : {} }
}

/** Nothing is out of date: what the rules use when they're given no bank. */
export const NO_POTS: ReadonlySet<string> = new Set()

/** The bank would make this step and can't be asked for it now, or what it goes to is closed. */
export const isStaleStep = (document: Doc, step: Pick<PaydayStepLine, 'kind' | 'to'>, stale: ReadonlySet<string> = NO_POTS): boolean => stale.has(step.to) && bankMakesStep(document, step) || isClosed(document, step.kind === 'send' ? mainPotOf(document.budget, step.to)?.id ?? '' : step.to)
/**
 * The same for pay above or below a set amount. A send is ticked by hand, but money sent back goes by what a linked pot held,
 * and a send split between accounts by what a goal has had, so those wait with the pots' moves.
 */
export function isStaleExtra(document: Doc, steps: readonly ExtraStep[], step: ExtraStep, stale: ReadonlySet<string> = NO_POTS): boolean {
  if (!stale.size) return false
  const isStale = (row: ExtraStep) => !!row.potId && isStaleStep(document, { kind: 'move', to: row.potId }, stale)
  if (step.kind === 'move') return isStale(step)
  const moves = steps.filter(row => row.kind === 'move')
  return (step.back || new Set(moves.map(row => row.accountId)).size > 1) && moves.some(row => row.amountPence > 0 && isStale(row))
}
/** The same for money moved for purchases: what's left to move rests on both ends, and can't go to or from a closed one. */
export function isStaleCardMove(document: Doc, source: BudgetDestination, stale: ReadonlySet<string>): boolean {
  if (!stale.size) return false
  const from = potFirst(document.budget, source), hub = hubOf(document)
  if ([hub, from.kind === 'pot' ? from.potId : undefined].some(potId => potId && isClosed(document, potId))) return true
  if (!bankMakesCardMove(document, source)) return false
  return stale.has(hub!) || from.kind === 'pot' && stale.has(from.potId)
}
