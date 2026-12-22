import type { BudgetDocument } from './budgetDocument'
import { itemDraft, type BudgetItemDraft } from './budgetItemDrafts'
import { resolveBudget, type BudgetDestination, type BudgetItem } from './monthlyBudget'

/**
 * Where a new item probably goes: the same pot, category, split and way of paying as one already in the plan. It's shown
 * before saving, so a wrong guess costs one press.
 */

/** `similar`: a shared word. `subscription`: a name that reads like one. `usual`: where most items go. */
export type ItemSuggestion = { like: BudgetItem; why: 'similar' | 'subscription' | 'usual' }

const SUBSCRIPTION_WORDS = new Set(['tv', 'plus', 'music', 'prime', 'cloud', 'icloud', 'app', 'flix', 'netflix', 'spotify', 'disney', 'audible', 'club', 'premium', 'pro'])
const wordsOf = (name: string) => name.toLocaleLowerCase('en-GB').split(/[^\p{L}\p{N}]+/u).filter(Boolean)
const placeOf = (destination: BudgetDestination) => destination.kind === 'pot' ? `pot:${destination.potId}` : `account:${destination.accountId}`

/** The first of the items that share the commonest value. */
function commonest<T>(rows: readonly T[], keyOf: (row: T) => string): T | undefined {
  const counts = new Map<string, number>()
  for (const row of rows) counts.set(keyOf(row), (counts.get(keyOf(row)) ?? 0) + 1)
  return rows.reduce<T | undefined>((best, row) => best === undefined || counts.get(keyOf(row))! > counts.get(keyOf(best))! ? row : best, undefined)
}
const typical = (items: readonly BudgetItem[]) => commonest(items, item => JSON.stringify([placeOf(item.destination), item.categoryId, item.funding, item.singleFunderId, item.customShares, item.bill?.paidBy, item.bill?.cardId]))

export function suggestItem({ budget }: Pick<BudgetDocument, 'budget'>, month: string, name: string): ItemSuggestion | undefined {
  const items = resolveBudget(budget, month).items, words = wordsOf(name)
  const long = new Set(words.filter(word => word.length >= 4))
  const shared = (item: BudgetItem) => new Set(wordsOf(item.name).filter(word => long.has(word))).size
  const similar = items.reduce<BudgetItem | undefined>((best, item) => shared(item) > (best ? shared(best) : 0) ? item : best, undefined)
  if (similar) return { like: similar, why: 'similar' }
  if (words.some(word => SUBSCRIPTION_WORDS.has(word))) {
    const named = (value: string | undefined) => !!value && value.toLocaleLowerCase('en-GB').includes('subscription')
    const like = typical(items.filter(({ categoryId, destination }) => named(budget.categories.find(row => row.id === categoryId)?.name)
      || destination.kind === 'pot' && named(budget.pots.find(row => row.id === destination.potId)?.name)))
    if (like) return { like, why: 'subscription' }
  }
  const place = commonest(items, item => placeOf(item.destination))
  const usual = place && typical(items.filter(item => placeOf(item.destination) === placeOf(place.destination)))
  return usual && { like: usual, why: 'usual' }
}

/** The bill day and renewal month a first payment's date gives. North's bill days stop at the 28th, then the last. */
export function firstPaymentBill(date: string): { day: string; month: string } {
  const day = Number(date.slice(8, 10))
  return { day: day > 28 ? 'last' : String(day), month: String(Number(date.slice(5, 7))) }
}

/** A new item's form, filled from the suggestion. The price is left to enter, and how often stays monthly. */
export function suggestedDraft({ like }: ItemSuggestion, id: string, name: string, firstPayment: string): { draft: BudgetItemDraft; categoryId: string; destination: BudgetDestination } {
  const copied = itemDraft(like)
  return {
    // Fixed amounts belong to the copied item's own price.
    draft: { ...copied, id, name, amount: '', frequency: 'monthly', ...like.funding === 'fixed' ? { funding: 'proportional' } : {}, contributions: {}, bill: { ...copied.bill, ...firstPaymentBill(firstPayment) }, touched: false },
    categoryId: like.categoryId, destination: like.destination,
  }
}
