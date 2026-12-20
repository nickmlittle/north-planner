import type { BudgetDocument } from './budgetDocument'
import { neverChecked, type SectionPot } from './homeSections'

/**
 * The pots the household chose to keep on Home, one list for both of you. A pin whose pot has gone matches
 * nothing, so it is ignored.
 */

type Pins = Pick<BudgetDocument, 'pins'>

export const isPinned = (document: Pins, potId: string) => !!document.pins?.includes(potId)

/** Pins or unpins a pot. The last pin takes the key with it. */
export function setPinned<T extends Pins>(document: T, potId: string, pinned: boolean): T {
  if (isPinned(document, potId) === pinned) return document
  const others = (document.pins ?? []).filter(id => id !== potId)
  const pins = pinned ? [...others, potId] : others
  const next: T = { ...document, pins }
  if (!pins.length) delete next.pins
  return next
}

/**
 * One section's pots: with any of them pinned, the pinned ones plus those needing attention or never checked, and
 * the rest behind the section's "All … pots" control. With none pinned, all of them.
 */
export function shownPots(document: Pins, pots: SectionPot[]): { shown: SectionPot[]; hidden: SectionPot[] } {
  if (!pots.some(pot => isPinned(document, pot.potId))) return { shown: pots, hidden: [] }
  const keep = (pot: SectionPot) => isPinned(document, pot.potId) || pot.attention || neverChecked(pot)
  return { shown: pots.filter(keep), hidden: pots.filter(pot => !keep(pot)) }
}
