import { useEffect, useState } from 'react'
import { checkConnection, type AccountConnection } from './accountsApi'
import type { HouseholdBudgetScope } from './householdBudgetApi'

const LOOK_EVERY_MS = 5_000
/** As long as the server goes on looking for an approval. */
const LONGEST_WAIT_MS = 10 * 60_000

export const isStarted = ({ state }: Pick<AccountConnection, 'state'>) => state === 'awaiting-approval' || state === 'catching-up'

/**
 * While someone approves at the bank and North first reads it. The server does the waiting. This only looks at how far it
 * has got, with `reload`, and for the connection's owner starts it again if it had stopped. `again` waits once more.
 */
export function useApprovalWait(scope: HouseholdBudgetScope, connection: AccountConnection | undefined, isStopped: boolean, reload: () => Promise<unknown>): { waiting: boolean; again: () => void } {
  // Reading has its own wait: the approval may have taken most of the first.
  const [waitedOut, setWaitedOut] = useState<string>()
  const { id, state, membershipId } = connection ?? {}, isMine = membershipId === scope.membershipId, key = `${id}:${state}`
  const waiting = !!connection && isStarted(connection) && connection.signedIn && !isStopped && waitedOut !== key
  useEffect(() => {
    if (!waiting || !id) return
    if (isMine) void checkConnection(scope, id)
    const look = setInterval(() => { void reload() }, LOOK_EVERY_MS)
    const stop = setTimeout(() => setWaitedOut(key), LONGEST_WAIT_MS)
    return () => { clearInterval(look); clearTimeout(stop) }
  }, [waiting, isMine, scope, id, key, reload])
  return { waiting, again: () => setWaitedOut(undefined) }
}
