import type { Call, Provider } from '../types.ts'
import { monzoAdapter, readTokens } from './adapter.ts'
import { approvalAddress } from './calls.ts'

/** `callWith` is given the access to use, or none for signing in. */
export function monzoProvider({ clientId, returnAddress, now, callWith }: { clientId: string; returnAddress: string; now: () => Date; callWith: (access?: string) => Call }): Provider {
  return {
    // Reported by others and not documented by the bank.
    approvalLastsDays: 90,
    approvalAddress: state => approvalAddress(clientId, returnAddress, state),
    async exchange(code) {
      const { status, body } = await callWith()('POST', '/oauth2/token', {}, { grant_type: 'authorization_code', code, redirect_uri: returnAddress })
      const tokens = status === 200 ? readTokens(body, now()) : undefined
      const providerUserId = (body as { user_id?: unknown } | null)?.user_id
      return tokens && typeof providerUserId === 'string' && providerUserId ? { tokens, providerUserId } : { refused: 'failed' }
    },
    adapter: access => monzoAdapter(callWith(access), now),
    endAccess: async access => (await callWith(access)('POST', '/oauth2/logout')).status === 200,
  }
}
