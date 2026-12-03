import type { BudgetDocument } from './budgetDocument'
import { cardTracker } from './cardTracker'
import { potKind } from './potKinds'
import type { BudgetDestination } from './monthlyBudget'

/**
 * North's pot palette (sections plan K11), in its fixed order. The ledger, the month bar and Trends share it. Tints use
 * the colour at 14% (`…24`); text stays in the text colours.
 */
export const POT_PALETTE = ['#2A7F4F', '#3B76B5', '#C8643A', '#9C4D8E', '#C38A1F'] as const
/** Everything else: pots past the fifth, accounts, and rows still to sort. */
export const OTHER_COLOUR = '#A59D8C'

/**
 * Each pot's colour: the tracked pots in the plan's order take the palette first, then the other pots, never the Amex
 * pot. Pots past the palette are "everything else".
 */
export function potColours(document: Pick<BudgetDocument, 'budget' | 'card'>): Map<string, string> {
  const amex = new Set(cardTracker(document).cards.flatMap(card => card.setAside ? [card.setAside.potId] : []))
  const pots = document.budget.pots.filter(pot => !amex.has(pot.id))
  const tracked = pots.filter(pot => potKind(document, pot.id) === 'tracked')
  const ordered = [...tracked, ...pots.filter(pot => !tracked.includes(pot))]
  return new Map(ordered.map((pot, index) => [pot.id, POT_PALETTE[index] ?? OTHER_COLOUR]))
}

/** A destination's colour: its pot's, or everything else. */
export const colourOf = (colours: ReadonlyMap<string, string>, destination: BudgetDestination | undefined) =>
  destination?.kind === 'pot' ? colours.get(destination.potId) ?? OTHER_COLOUR : OTHER_COLOUR

/** The 14% tint (K11). */
export const tintOf = (colour: string) => `${colour}24`
