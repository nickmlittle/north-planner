import type { BudgetDocument } from './budgetDocument'
import { monthSpending } from './cardSpending'
import { cardTracker, monthOf, shiftMonth } from './cardTracker'
import { beforePlan } from './monthlyBudget'
import { OTHER_COLOUR, POT_PALETTE, potColours } from './potPalette'

/** All accounts: card spend plus the bills North assumes went out. Amex only: the card's rows. */
export type TrendsScope = 'all' | 'amex'
/** The key every pot past the palette, every account and anything unsorted shares (K11's "Everything else"). */
export const OTHER_KEY = 'other'

/** One colour in the stack: a pot, or everything else. */
export type TrendSeries = { key: string; potId?: string; colour: string }
/** One calendar month: spend by series (refunds can make a series negative), and its total. */
export type TrendMonth = { month: string; byKey: Record<string, number>; totalPence: number; current: boolean; beforePlan: boolean }
export type Trends = { series: TrendSeries[]; months: TrendMonth[] }

/**
 * Trends (sections plan §1.4, PR 13): spend by pot per calendar month, oldest first, up to and including today's month
 * (the current one, still filling). The palette's pots keep their own colour; everything past it, accounts and rows
 * still to sort are "everything else" (K11). The Amex pot is never a destination, so it never shows. `potId` narrows it
 * to one pot (Trends opened from a pot page). Months before the plan are plain spend: Trends never says over. Leading
 * months with nothing spent are left out, so the chart starts at the first month with spending.
 */
export function trends(document: Pick<BudgetDocument, 'budget' | 'card' | 'household'>, today: string, { scope = 'all', potId, count = 12 }: { scope?: TrendsScope; potId?: string | null; count?: number } = {}): Trends {
  const colours = potColours(document)
  const palette = new Set<string>(POT_PALETTE)
  const amexPots = new Set(cardTracker(document).cards.flatMap(card => card.setAside ? [card.setAside.potId] : []))
  const keyOf = (potIdOf: string | undefined) => potIdOf && palette.has(colours.get(potIdOf) ?? '') ? potIdOf : OTHER_KEY
  const now = monthOf(today)
  const all = Array.from({ length: count }, (_, index) => shiftMonth(now, index - count + 1)).map((month): TrendMonth => {
    const byKey: Record<string, number> = {}
    for (const row of monthSpending(document, month, today).rows) {
      const rowPot = row.destination.kind === 'pot' ? row.destination.potId : undefined
      if (rowPot && amexPots.has(rowPot)) continue
      if (potId && rowPot !== potId) continue
      const pence = scope === 'amex' ? row.spentPence - row.billsPaidPence : row.spentPence
      if (!pence) continue
      const key = potId ? potId : keyOf(rowPot)
      byKey[key] = (byKey[key] ?? 0) + pence
    }
    return { month, byKey, totalPence: Object.values(byKey).reduce((sum, pence) => sum + pence, 0), current: month === now, beforePlan: beforePlan(document.budget, month) }
  })
  const first = all.findIndex(row => Object.keys(row.byKey).length > 0)
  const months = first < 0 ? [] : all.slice(first)
  const used = new Set(months.flatMap(row => Object.keys(row.byKey)))
  const series: TrendSeries[] = potId
    ? used.has(potId) ? [{ key: potId, potId, colour: colours.get(potId) ?? OTHER_COLOUR }] : []
    : [...[...colours.keys()].filter(id => used.has(id) && palette.has(colours.get(id)!)).map(id => ({ key: id, potId: id, colour: colours.get(id)! })),
      ...used.has(OTHER_KEY) ? [{ key: OTHER_KEY, colour: OTHER_COLOUR }] : []]
  return { series, months }
}
