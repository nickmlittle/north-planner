import { useMemo } from 'react'
import { undoSetup } from './accountsApi'
import { useBank } from './bank'
import { undoable } from './bankRows'
import type { HouseholdBudgetScope } from './householdBudgetApi'
import { useSharedEditing } from './sharedEditing'

export type Undoing = {
  /** What undoing would do, while there's a finished setup. */
  offer?: { setupId: string } & NonNullable<ReturnType<typeof undoable>>
  /** Only while the server would allow it: until money next moves. */
  canUndo: boolean
  /** `late`: money has moved since. */
  undo: () => Promise<'done' | 'late' | 'failed'>
}

/** Undo for one connection's last setup, from what the bank last showed. */
export function useUndoSetup(scope: HouseholdBudgetScope, connectionId: string | undefined): Undoing {
  const bank = useBank(), shared = useSharedEditing(), rows = bank?.rows
  const offer = useMemo(() => {
    const connection = rows?.connections.find(row => row.id === connectionId), saved = shared?.capture()?.document
    if (!rows || !connection?.finishedSetup || !saved) return undefined
    const found = undoable(rows, saved, connection)
    return found && { setupId: connection.finishedSetup.id, allowed: connection.finishedSetup.canUndo, ...found }
  }, [rows, connectionId, shared])
  const setupId = offer?.setupId
  return {
    offer, canUndo: !!offer?.allowed && !offer.effect.late,
    undo: async () => {
      if (!setupId) return 'late'
      const answer = await undoSetup(scope, setupId)
      await bank?.reload()
      return answer.kind === 'done' ? 'done' : answer.kind === 'refused' ? 'late' : 'failed'
    },
  }
}
