import { readAccountRows, refresh } from './accountsApi'
import type { HouseholdBudgetScope } from './householdBudgetApi'

/** Someone else's refresh is under way: how long to leave it before looking, and how many times to look. */
const LOOK_AGAIN_MS = 4000
const MOST_LOOKS = 5

/**
 * Asks the bank behind one connection for what's new, and waits for it. `good` only once it has been read in full since this
 * was asked, by this request or by whichever was already running. `ended`: its owner has to approve it again first.
 */
export async function refreshConnection(scope: HouseholdBudgetScope, connectionId: string): Promise<'good' | 'ended' | 'lost'> {
  const lastGood = async () => {
    const rows = await readAccountRows(scope)
    return rows.kind === 'loaded' ? { at: rows.connections.find(row => row.id === connectionId)?.lastGoodUpdateAt } : undefined
  }
  const before = await lastGood()
  if (!before) return 'lost'
  const answer = await refresh(scope)
  const outcome = answer.kind === 'done' ? answer.outcomes.find(row => row.connectionId === connectionId)?.outcome : undefined
  if (outcome === 'good') return 'good'
  if (outcome === 'approve-again') return 'ended'
  for (let look = 0; outcome === 'busy' && look < MOST_LOOKS; look += 1) {
    await new Promise(resolve => { setTimeout(resolve, LOOK_AGAIN_MS) })
    const now = await lastGood()
    if (now?.at && now.at !== before.at) return 'good'
  }
  return 'lost'
}
