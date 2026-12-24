import { useState } from 'react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { heldMonth, holdMoves, type HeldMoves } from '../domain/heldMoves'
import type { PaydayMonthState } from '../domain/paydayFlow'
import { paydayMonth, type PaydayStepLine } from '../domain/sectionsModel'

/**
 * Keeps what a page first showed of its open moves, until it's left (or turns to another `view`). `hold` is called as the
 * page draws, with what's kept from now on: the same map when nothing has changed.
 */
export function useHeld<Held extends ReadonlyMap<string, unknown>>(none: Held, view = ''): { held: Held; hold: (next: Held) => void } {
  const [kept, setKept] = useState({ view, held: none })
  const held = kept.view === view ? kept.held : none
  return { held, hold: next => { if (next !== held || kept.view !== view) setKept({ view, held: next }) } }
}

const NONE: HeldMoves = new Map()

/** A month's payday moves as the page shows them: `hold` keeps the amounts of the open ones it draws. See `holdMoves`. One that `follows` the plan isn't kept: North makes it, and must move what's due now. */
export function useHeldMonth(document: BudgetDocument, month: string, today: string, follows?: (step: PaydayStepLine) => boolean): { state: PaydayMonthState; hold: (shown: Iterable<string>) => void } {
  const { held, hold } = useHeld(NONE, month)
  const latest = paydayMonth(document, month, today)
  const kept = follows ? new Map([...held].filter(([, { step }]) => !follows(step))) : held
  return { state: heldMonth(latest, kept), hold: shown => hold(holdMoves(held, latest, shown)) }
}
