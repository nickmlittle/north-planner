import { LOCK_SECONDS, type Deps, type Step } from './deps.ts'
import { watchForApproval } from './connect.ts'

const WATCH_MS = 10 * 60_000

/** One request's share of what follows a sign-in: waiting for approval, then catching up. */
export async function carryOn(deps: Deps, step: Step): Promise<void> {
  const held = { connectionId: step.connectionId, holder: step.holder ?? deps.random() }
  if (!step.holder && !await deps.store.takeLock(held, LOCK_SECONDS)) return
  const until = step.until ?? new Date(deps.now().getTime() + WATCH_MS).toISOString()
  const watched = await watchForApproval(deps, held, until)
  if (watched === 'more' || watched === 'approved') return deps.startNext({ ...held, until })
  await deps.store.releaseLock(held)
}
