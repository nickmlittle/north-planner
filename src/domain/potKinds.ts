import type { BudgetDocument } from './budgetDocument'
import { cardTracker, type PotKind } from './cardTracker'

/**
 * Two groups of pot (Settings' choice): Tracked pots get Left and pace; Bills and savings pots keep what's left. The
 * stored kind (tracked, funded-only, saving, carries-over) is never rewritten on load: `potGroup` reads it as a group.
 */
export type PotGroup = 'tracked' | 'bills-and-savings'

export const POT_GROUP_LABELS: Record<PotGroup, string> = { tracked: 'Tracked', 'bills-and-savings': 'Bills and savings' }

/** What North shows for a pot, without changing its stored settings. */
export function potGroup(document: Pick<BudgetDocument, 'budget' | 'card'>, potId: string): PotGroup | undefined {
  const kind = potKind(document, potId)
  if (!kind) return undefined
  if (kind === 'funded-only' || kind === 'tracked' && document.card?.pots[potId]?.pace !== 'none') return 'tracked'
  return 'bills-and-savings'
}

/** Write a group using the equivalent stored kind and pace. */
export function savePotGroup<T extends Pick<BudgetDocument, 'card'>>(document: T, potId: string, group: PotGroup): T {
  return savePotKind(document, potId, group === 'tracked' ? 'tracked' : 'carries-over')
}

const SAVINGS_ACCOUNTS = new Set(['savings-account', 'cash-isa', 'stocks-shares-isa', 'pension'])

/** A savings pot, or any pot in a savings account. */
function isSavingsPot(document: Pick<BudgetDocument, 'budget'>, potId: string): boolean {
  const pot = document.budget.pots.find(row => row.id === potId)
  const account = pot && document.budget.accounts.find(row => row.id === pot.accountId)
  return pot?.kind === 'savings' || !!account?.accountTypeId && SAVINGS_ACCOUNTS.has(account.accountTypeId)
}

/** The pot a card's money is set aside in (the Amex pot). It's special and has no kind. */
export const isSetAsidePot = (document: Pick<BudgetDocument, 'card'>, potId: string) => cardTracker(document).cards.some(card => card.setAside?.potId === potId)

/** The kind North would pick when nobody has chosen (P2): carries over, else saving, else funded only in one person's account, else tracked. */
export function defaultPotKind(document: Pick<BudgetDocument, 'budget' | 'card'>, potId: string): PotKind {
  if (cardTracker(document).pots[potId]?.carriesOver) return 'carries-over'
  if (isSavingsPot(document, potId)) return 'saving'
  const pot = document.budget.pots.find(row => row.id === potId)
  const owners = document.budget.accounts.find(row => row.id === pot?.accountId)?.ownerPersonIds ?? []
  return owners.length === 1 ? 'funded-only' : 'tracked'
}

/** A pot's kind: the one chosen, else the default. The Amex pot has none. */
export function potKind(document: Pick<BudgetDocument, 'budget' | 'card'>, potId: string): PotKind | undefined {
  if (isSetAsidePot(document, potId)) return undefined
  return cardTracker(document).pots[potId]?.kind ?? defaultPotKind(document, potId)
}

/** Store a pot's kind. The older pace and carries-over settings are set to match, so everything that reads them agrees. */
export function savePotKind<T extends Pick<BudgetDocument, 'card'>>(document: T, potId: string, kind: PotKind): T {
  const tracker = cardTracker(document)
  const tracking = { ...tracker.pots[potId], kind, carriesOver: kind === 'carries-over', pace: kind === 'tracked' ? 'steady' as const : 'none' as const }
  return { ...document, card: { ...tracker, pots: { ...tracker.pots, [potId]: tracking } } }
}
