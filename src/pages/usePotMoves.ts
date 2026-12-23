import { useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { bankMakesMove } from '../domain/bankMakes'
import type { BudgetDocument } from '../domain/budgetDocument'
import { cardTracker, destinationKey } from '../domain/cardTracker'
import type { BudgetDestination } from '../domain/monthlyBudget'
import { recordPotMove, removePotMove, type TopUpStep } from '../domain/topUp'
import { madeUndo } from './placing'

/** Moves into a short pot, saved as each is made so none is forgotten if the sheet closes. One between linked pots is the bank's to record (`bankMakesMove`), so nothing is saved for it. `prefix` tells one page's from another's. */
export function usePotMoves(setDocument: Dispatch<SetStateAction<BudgetDocument>>, potId: string, prefix: string) {
  // Tells one visit's moves from another's.
  const [opened] = useState(() => Date.now().toString(36))
  // Every Sent it is its own move, even from a source used before; `live` is the one each source's Undo takes back.
  const sends = useRef(0), live = useRef(new Map<string, string>()), made = useRef<{ id: string; from: BudgetDestination; pence: number }[]>([])
  const move = (from: BudgetDestination, pence: number, at: Date) => {
    const id = `${prefix}:${potId}:${opened}:${++sends.current}`
    made.current = [...made.current, { id, from, pence }]
    const to = { kind: 'pot' as const, potId }
    setDocument(current => bankMakesMove(current, from, to) ? current : recordPotMove(current, { id, from, to, pence }, at))
    return id
  }
  return {
    move,
    /** What others have moved into the pot since `before`, the moves there when this began. */
    others: (document: BudgetDocument, before: readonly string[]) => (cardTracker(document).potMoves ?? []).reduce((sum, row) => row.to.kind === 'pot' && row.to.potId === potId && !before.includes(row.id) && !row.id.startsWith(`${prefix}:${potId}:${opened}:`) ? sum + row.pence : sum, 0),
    /** The picker's Sent it, or its Undo (`at` null). */
    tick(step: TopUpStep, at: Date | null) {
      const key = destinationKey(step.source)
      if (at) { live.current.set(key, move(step.source, step.pence, at)); return }
      const id = live.current.get(key)!
      live.current.delete(key)
      made.current = made.current.filter(row => row.id !== id)
      setDocument(current => removePotMove(current, id))
    },
    /** What was moved since this was last asked, with Undo for all of it: false when something since has changed it. */
    finish() {
      const moves = made.current, ids = moves.map(row => row.id)
      made.current = []
      return { ids, from: moves.map(row => row.from), pence: moves.reduce((sum, row) => sum + row.pence, 0), undo: () => madeUndo(setDocument, current => ids.reduce(removePotMove, current)) }
    },
  }
}
