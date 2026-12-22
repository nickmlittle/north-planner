import type { BudgetDocument } from './budgetDocument'
import { cardTracker } from './cardTracker'
import { potFirst, validDestination, type BudgetDestination } from './monthlyBudget'
import { isSetAsidePot } from './potKinds'

/**
 * Where Find takes money from first when this pot is short. An account with a main pot comes back as that pot. None when
 * nothing usable is stored: not a pot or account North has, this pot itself, or a card's set-aside pot.
 */
export function usualCover(document: Pick<BudgetDocument, 'budget' | 'card'>, potId: string): BudgetDestination | undefined {
  const stored: unknown = cardTracker(document).pots[potId]?.usualCover
  if (!validDestination(stored, document.budget)) return undefined
  const cover = potFirst(document.budget, stored)
  return cover.kind === 'pot' && (cover.potId === potId || isSetAsidePot(document, cover.potId)) ? undefined : cover
}

/** Store a pot's usual cover, or remove it. With none stored to remove, the document comes back unchanged. */
export function saveUsualCover<T extends Pick<BudgetDocument, 'card'>>(document: T, potId: string, cover: BudgetDestination | undefined): T {
  const tracker = cardTracker(document)
  if (!cover && tracker.pots[potId]?.usualCover === undefined) return document
  const tracking = { ...tracker.pots[potId], usualCover: cover }
  if (!cover) delete tracking.usualCover
  return { ...document, card: { ...tracker, pots: { ...tracker.pots, [potId]: tracking } } }
}

/** Pots whose usual cover is this pot. A cover stored as an account doesn't count: it outlives the account's main pot. */
export function coveredBy(document: Pick<BudgetDocument, 'budget' | 'card'>, potId: string): string[] {
  const { pots } = cardTracker(document)
  return document.budget.pots.filter(pot => {
    const cover = pots[pot.id]?.usualCover
    return pot.id !== potId && cover?.kind === 'pot' && cover.potId === potId
  }).map(pot => pot.id)
}
