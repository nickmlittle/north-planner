import { bankIdOf, isFromBank } from './bankRecords'
import type { BudgetDocument } from './budgetDocument'
import { itemVersions } from './datedItems'
import { extraSign } from './extraKeys'
import { isPotHere } from './potBalances'

/** What still refers to a pot. Each count is a number of records, so they add up to "things to move or remove first". */
export interface PotReferences {
  /** Plan items that go to the pot in any month, and pay above the amount someone lives on that goes to it or its goal. */
  planItems: number
  /** Card transactions with a line sorted to the pot. */
  sorts: number
  /** Sort rules, or split parts of a rule, that point at the pot. */
  rules: number
  /** Saved scenarios that cut, fund or aim at the pot. */
  scenarios: number
  /** Saved ticks for moves into the pot (`<person>:move:<potId>`) or for the extra, and its cover and settle ticks. */
  ticks: number
  /** Other records that name it: a card's set-aside pot or buffer, Amex pot moves, fronts and month covers. */
  other: number
}

export const potReferenceTotal = (references: PotReferences) => Object.values(references).reduce((sum, count) => sum + count, 0)

/**
 * Everything that still refers to a pot. For a main-balance pot, anything that names its account itself counts too,
 * because that means this pot. The pot's own check record and tracking settings don't count: they go with it.
 */
export function potReferences(document: Pick<BudgetDocument, 'budget' | 'card' | 'ticks' | 'scenarios'>, potId: string): PotReferences {
  return references(document, potId, true)
}

/** Whether anything besides pay above, or below, the amount someone lives on uses the pot. */
export const usedOutsidePay = (document: Pick<BudgetDocument, 'budget' | 'card' | 'ticks' | 'scenarios'>, potId: string): boolean => potReferenceTotal(references(document, potId, false)) > 0

/** Moves the bank showed between two pots, or kept from it since, say nothing about what a pot is for. */
const isShown = (move: { id: string }) => isFromBank(move) || !!bankIdOf(move)

function references(document: Pick<BudgetDocument, 'budget' | 'card' | 'ticks' | 'scenarios'>, potId: string, withPay: boolean): PotReferences {
  const { budget, card } = document
  const here = isPotHere(budget, potId)
  const count = (rows: Iterable<unknown>) => { let total = 0; for (const row of rows) if (row) total += 1; return total }
  const surpluses = !withPay ? [] : [...budget.incomeSources.map(source => source.surplusDestination), ...budget.incomePolicies.flatMap(policy => [policy.base, ...Object.values(policy.changes)].flatMap(rule => [rule.surplusDestination, ...rule.goal ? [{ kind: 'pot' as const, potId: rule.goal.potId }] : []]))]
  const planItems = count(budget.items.map(item => itemVersions(item).some(row => here(row.destination)))) + count(surpluses.map(destination => destination && here(destination)))
  const sorts = count((card?.transactions ?? []).map(row => row.sort?.lines.some(line => here(line.destination))))
  const rules = count((card?.rules ?? []).map(rule => rule.destination && here(rule.destination) || rule.split?.some(part => here(part.destination))))
  const scenarios = count((document.scenarios ?? []).map(scenario => scenario.kind === 'want'
    ? scenario.goal.potId === potId || scenario.goal.pots.includes(potId)
    : scenario.cuts.some(cut => cut.potId === potId) || 'potId' in scenario.into && scenario.into.potId === potId))
  const moveKey = `:move:${potId}`
  const coverKey = `cover:${potId}`
  const settleKeys = [`settle:out:${potId}`, `settle:into:${potId}`]
  const tickCount = (steps: Record<string, unknown> | undefined, match: (key: string) => boolean) => count(Object.keys(steps ?? {}).map(match))
  const ticks = Object.values(document.ticks ?? {}).reduce((sum, steps) => sum + tickCount(steps, key => key.endsWith(moveKey) || withPay && extraSign(key, potId) !== 0), 0)
    + Object.values(card?.months ?? {}).reduce((sum, month) => sum + tickCount(month.coverTicks, key => key === coverKey), 0)
    + Object.values(card?.statements ?? {}).reduce((sum, statement) => sum + tickCount(statement.ticks, key => settleKeys.includes(key)), 0)
  const other = count((card?.cards ?? []).map(row => row.setAside?.potId === potId || row.bufferDestination && here(row.bufferDestination)))
    + count((card?.moves ?? []).map(move => move.transactions.some(row => row.lines.some(line => here(line.destination)))))
    + count((card?.dismissedMoves ?? []).map(row => here(row.destination)))
    + count((card?.gapMoves ?? []).map(move => here(move.destination)))
    + count((card?.billPayments ?? []).map(row => here(row.source)))
    + count((card?.potMoves ?? []).map(move => (withPay || !isShown(move)) && (here(move.from) || here(move.to))))
    + count((card?.fronts ?? []).map(front => here(front.source)))
    + count(Object.values(card?.statements ?? {}).map(statement => statement.frontSource && here(statement.frontSource)))
    + count(Object.values(card?.months ?? {}).flatMap(month => month.covers ?? []).map(cover => cover.potId === potId || cover.source.kind !== 'next-month' && here(cover.source)))
  return { planItems, sorts, rules, scenarios, ticks, other }
}

export type PotRemoval<T> = { removed: true; document: T } | { removed: false; references: PotReferences }

/**
 * Removes a pot, but only when nothing refers to it. The pot's own tracking (kind, pace, check record) and its month
 * leftovers go with it, and a pot whose usual cover was this one is left with none (that doesn't count as a reference);
 * every other pot, account and record is left as it was. A main-balance pot's flag goes with it,
 * so its account is left with no main-balance pot.
 */
export function removePot<T extends Pick<BudgetDocument, 'budget' | 'card' | 'ticks' | 'scenarios'>>(document: T, potId: string): PotRemoval<T> {
  if (!document.budget.pots.some(pot => pot.id === potId)) return { removed: false, references: potReferences(document, potId) }
  const references = potReferences(document, potId)
  if (potReferenceTotal(references)) return { removed: false, references }
  const budget = { ...document.budget, pots: document.budget.pots.filter(pot => pot.id !== potId) }
  const { card } = document
  if (!card) return { removed: true, document: { ...document, budget } }
  const without = <V,>(record: Record<string, V>) => Object.fromEntries(Object.entries(record).filter(([key]) => key !== potId))
  const pots = Object.fromEntries(Object.entries(without(card.pots)).map(([key, tracking]) => {
    if (tracking.usualCover?.kind !== 'pot' || tracking.usualCover.potId !== potId) return [key, tracking]
    const rest = { ...tracking }
    delete rest.usualCover
    return [key, rest]
  }))
  const months = Object.fromEntries(Object.entries(card.months).map(([key, month]) => {
    if (!month.leftovers || !(potId in month.leftovers)) return [key, month]
    return [key, { ...month, leftovers: without(month.leftovers) }]
  }))
  return { removed: true, document: { ...document, budget, card: { ...card, pots, months } } }
}
