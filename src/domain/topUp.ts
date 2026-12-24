import { destinationNames } from './accountNames'
import type { BudgetDocument } from './budgetDocument'
import { destinationSide, type Side } from './ownership'
import { isClosed, NO_POTS } from './bankMakes'
import { accountBalance, bufferBalance } from './buffer'
import { loopCard } from './cardLoop'
import { bufferSource, cardTracker, sameDestination, type CardAccount, type PotMove } from './cardTracker'
import { onlyExtraPots } from './liveOn'
import { mainPotOf, potFirst, type BudgetDestination } from './monthlyBudget'
import { potBalance } from './potBalances'
import { recordGapMove } from './setAsideCheck'
import { formatGBP } from '../formatting/money'

/**
 * Topping up a short pot, the Amex pot included (no buffer: every top-up is a move the household sees and makes). "Where
 * do you want to take £X from?" lists every other account and pot: those on the short pot's own side (household, or one
 * adult's) first, and within a side the card's pay-from account's main balance leading. Nothing is chosen by default. The
 * whole amount comes from the choice unless it's lowered; while it doesn't cover everything, "£Y still to find" asks
 * again. Check pots and Pay's "£X to move first" use it.
 */

export type TopUpSource = {
  source: BudgetDestination
  label: string
  side: Side
  northHasPence?: number
}
export type TopUpStep = { source: BudgetDestination; pence: number }

type Labelled = Pick<BudgetDocument, 'budget' | 'card' | 'household' | 'ticks'>

/** The card's pay-from account's main balance (Monzo Joint): the card's own buffer setting isn't consulted. */
const mainBalance = (card: CardAccount): BudgetDestination => bufferSource({ payFromAccountId: card.payFromAccountId, setAside: card.setAside })

/** What North says the source would hold after `takePence` leaves it. */
export const balanceAfter = (source: { northHasPence: number }, takePence: number) => source.northHasPence - takePence

/** Whether the source can give the whole amount, as far as North knows. */
export const holdsEnough = (source: Pick<TopUpSource, 'northHasPence'>, pence: number) => source.northHasPence === undefined || source.northHasPence >= pence

/** The sources with the short pot's usual cover, if it has one, leading. */
export const usualFirst = (sources: readonly TopUpSource[], usual: BudgetDestination | undefined): TopUpSource[] =>
  [...sources.filter(row => sameDestination(row.source, usual)), ...sources.filter(row => !sameDestination(row.source, usual))]

/**
 * Every place a top-up can come from, the target's side first, each with what North has in it where North knows: a pot's
 * balance, the buffer's worked-out balance, or another main balance's own last check. The card is the loop's (`loopCard`).
 * Pots only pay above a set amount uses are left out. A pot in `stale`, whose bank can't be asked now, is offered without
 * what it holds. One closed at the bank isn't offered.
 */
export function topUpSources(document: Labelled, target: BudgetDestination, today: string, stale: ReadonlySet<string> = NO_POTS): TopUpSource[] {
  const tracker = cardTracker(document)
  const card = loopCard(tracker)
  const first = card && potFirst(document.budget, mainBalance(card))
  const name = destinationNames(document.budget, document.household.adults)
  const buffer = bufferBalance(document, today), hidden = onlyExtraPots(document)
  const northHas = (source: BudgetDestination) => source.kind === 'pot' ? stale.has(source.potId) ? undefined : potBalance(document, source.potId, today).balancePence
    : sameDestination(buffer?.destination, source) ? buffer!.balancePence : accountBalance(document, source.accountId)
  // An account with a main pot is that pot: one source, not two.
  const isGone = (potId: string | undefined) => !!potId && isClosed(document, potId)
  const all = document.budget.accounts.flatMap((account): BudgetDestination[] => [...mainPotOf(document.budget, account.id) ? [] : [{ kind: 'account' as const, accountId: account.id }],
    ...document.budget.pots.filter(pot => pot.accountId === account.id && !hidden.has(pot.id) && !isGone(pot.id)).map(pot => ({ kind: 'pot' as const, potId: pot.id }))])
  const ordered = first && !(first.kind === 'pot' && isGone(first.potId)) ? [first, ...all.filter(source => !sameDestination(source, first))] : all
  const own = destinationSide(document, target)
  const rows = ordered.filter(source => !sameDestination(source, potFirst(document.budget, target))).map((source): TopUpSource => {
    const pence = northHas(source)
    return { source, label: name(source), side: destinationSide(document, source), ...pence !== undefined ? { northHasPence: pence } : {} }
  })
  return [...rows.filter(row => row.side === own), ...rows.filter(row => row.side !== own)]
}

/** The whole amount from the first source listed. Absent with nowhere to take it from. */
export const firstChoice = (sources: readonly TopUpSource[], shortPence: number): TopUpStep | undefined => sources[0] && { source: sources[0].source, pence: shortPence }

/** The steps chosen so far, each capped at what's still short (a step left with nothing goes), and what's still to find. */
export function topUpPlan(shortPence: number, steps: readonly TopUpStep[]): { steps: TopUpStep[]; stillToFindPence: number } {
  let left = Math.max(0, shortPence)
  const taken: TopUpStep[] = []
  for (const step of steps) {
    const pence = Math.min(Math.max(0, step.pence), left)
    if (!pence) continue
    taken.push({ source: step.source, pence })
    left -= pence
  }
  return { steps: taken, stillToFindPence: left }
}

/** Money left over in the Amex pot: "Move £X back to Monzo Joint" (or Leave it). Absent without extra or an Amex pot. The card is the loop's. */
export function extraBack(document: Pick<BudgetDocument, 'budget' | 'card' | 'household'>, extraPence: number): { from: BudgetDestination; to: BudgetDestination; pence: number; text: string } | undefined {
  const card = loopCard(cardTracker(document))
  if (!card?.setAside || extraPence <= 0) return undefined
  const to = mainBalance(card)
  return { from: { kind: 'pot', potId: card.setAside.potId }, to, pence: extraPence, text: `Move ${formatGBP(extraPence / 100)} back to ${destinationNames(document.budget, document.household.adults)(to)}` }
}

/** Whether a made top-up of this target is recorded against its sources: only the Amex pot's is. */
export function recordsTopUp(document: Pick<BudgetDocument, 'card'>, target: BudgetDestination): boolean {
  const card = loopCard(cardTracker(document))
  return !!card?.setAside && target.kind === 'pot' && target.potId === card.setAside.potId
}

/**
 * A made top-up of the Amex pot: each step a move into it from its source, so the source holds that much less (a pot's
 * balance, or the buffer's). Any other target is returned unchanged: its check records the topped-up figure, and a move
 * between two other pots has no stored record yet.
 */
export function recordTopUp<T extends Pick<BudgetDocument, 'card'>>(document: T, target: BudgetDestination, steps: readonly TopUpStep[], now: Date): T {
  const card = loopCard(cardTracker(document))
  if (!card || !recordsTopUp(document, target)) return document
  const at = now.toISOString()
  return steps.reduce((next, step, index) => recordGapMove(next, card.id, -step.pence, now, `top-up:${at}:${index}`, step.source), document)
}

/**
 * Money found for a pot, saved as a move between the two so both balances follow it and neither pot's check is touched.
 * The same id replaces what it held. (The Amex pot keeps its own record: `recordTopUp`.)
 */
export function recordPotMove<T extends Pick<BudgetDocument, 'card'>>(document: T, move: Omit<PotMove, 'at'>, now: Date): T {
  const tracker = cardTracker(removePotMove(document, move.id))
  return { ...document, card: { ...tracker, potMoves: [...tracker.potMoves ?? [], { ...move, at: now.toISOString() }] } }
}

/** What these moves came to. */
export const movedPence = (document: Pick<BudgetDocument, 'card'>, ids: readonly string[]) =>
  (cardTracker(document).potMoves ?? []).filter(move => ids.includes(move.id)).reduce((total, move) => total + move.pence, 0)

/** Undo a move, by its id. */
export function removePotMove<T extends Pick<BudgetDocument, 'card'>>(document: T, id: string): T {
  const tracker = cardTracker(document)
  if (!tracker.potMoves?.some(row => row.id === id)) return document
  const potMoves = tracker.potMoves.filter(row => row.id !== id)
  const next = { ...tracker, potMoves }
  if (!potMoves.length) delete (next as { potMoves?: PotMove[] }).potMoves
  return { ...document, card: next }
}
