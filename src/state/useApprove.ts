import { useRef } from 'react'
import { approveAgain, connect, type AccountConnection, type ConnectAnswer } from './accountsApi'
import { useBank } from './bank'
import type { HouseholdBudgetScope } from './householdBudgetApi'
import { goTo } from './leaveNorth'
import { useSharedEditing } from './sharedEditing'

export const TRY_AGAIN = 'That didn’t go through. Try again.'

/** Back to the bank's sign-in: a new one for a connection whose first was never finished. */
export const signInAgain = (scope: HouseholdBudgetScope, { id, provider, lastGoodUpdateAt }: Pick<AccountConnection, 'id' | 'provider' | 'lastGoodUpdateAt'>): Promise<ConnectAnswer> =>
  lastGoodUpdateAt ? approveAgain(scope, id) : connect(scope, provider)

/** Goes to the bank to approve this connection again, for its owner. Gives what to say when that couldn't be started. */
export function useApprove(): (connectionId: string) => Promise<string | undefined> {
  const rows = useBank()?.rows, scope = useSharedEditing()?.scope
  const isAsking = useRef(false)
  return async connectionId => {
    const connection = rows?.connections.find(row => row.id === connectionId)
    if (isAsking.current) return undefined
    if (!connection || !scope) return TRY_AGAIN
    isAsking.current = true
    const result = await signInAgain(scope, connection)
    isAsking.current = false
    if (result.kind !== 'go') return TRY_AGAIN
    goTo(result.address)
    return undefined
  }
}
