import { LOCK_SECONDS, type Deps, type Step } from './deps.ts'
import { watchForApproval } from './connect.ts'
import { refreshConnection, updateOnce, type RefreshResult } from './refresh.ts'

const WATCH_MS = 10 * 60_000

/** One request's share of what follows a sign-in: waiting for approval, then catching up. */
export async function carryOn(deps: Deps, step: Step): Promise<void> {
  const held = { connectionId: step.connectionId, holder: step.holder ?? deps.random() }
  if (step.holder ? !await deps.store.renewLock(held, LOCK_SECONDS) : !await deps.store.takeLock(held, LOCK_SECONDS)) return
  const until = step.until ?? new Date(deps.now().getTime() + WATCH_MS).toISOString()
  const connection = await deps.store.readConnection(step.connectionId)
  if (connection?.state === 'catching-up') await updateOnce(deps, held)
  else {
    const watched = await watchForApproval(deps, held, until)
    if (watched === 'more' || watched === 'approved') return deps.startNext({ ...held, until })
  }
  await deps.store.releaseLock(held)
}

/** Refreshes a connection, or carries on with one whose sign-in or catching up was left part-way. */
export async function prompt(deps: Deps, connectionId: string): Promise<RefreshResult> {
  const result = await refreshConnection(deps, connectionId)
  // One look is enough here. The screen asks for the longer wait.
  if (result === 'waiting') await carryOn(deps, { connectionId, until: deps.now().toISOString() })
  return result
}
