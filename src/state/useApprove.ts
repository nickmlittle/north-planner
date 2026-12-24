import { useRef, useState } from 'react'
import { approveAgain, connect, type ConnectAnswer } from './accountsApi'
import type { HouseholdBudgetScope } from './householdBudgetApi'
import { goTo } from './leaveNorth'

export const TRY_AGAIN = 'That didn’t go through. Try again.'

type Approving = { id?: string; provider: string; lastGoodUpdateAt?: string }
/** The bank's sign-in: a new one for a first connection, or for one whose first was never finished. */
const signIn = (scope: HouseholdBudgetScope, { id, provider, lastGoodUpdateAt }: Approving): Promise<ConnectAnswer> => id && lastGoodUpdateAt ? approveAgain(scope, id) : connect(scope, provider)

/** Goes to the bank to connect it, or to approve a connection again, for its owner. Gives what to say when that couldn't be started. */
export function useApprove(scope: HouseholdBudgetScope): { approve: (connection: Approving) => Promise<string | undefined>; leaving: boolean } {
  const isAsking = useRef(false), [leaving, setLeaving] = useState(false)
  return { leaving, approve: async connection => {
    if (isAsking.current) return undefined
    isAsking.current = true; setLeaving(true)
    const result = await signIn(scope, connection)
    if (result.kind === 'go') goTo(result.address)
    isAsking.current = false; setLeaving(false)
    return result.kind === 'go' ? undefined : TRY_AGAIN
  } }
}
