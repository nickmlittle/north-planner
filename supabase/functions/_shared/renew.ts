import type { Deps } from './deps.ts'
import { ProviderRefused, type Provider } from './providers/types.ts'
import type { Connection } from './store.ts'
import { removeWebhooks } from './webhooks.ts'

const HOUR_MS = 3_600_000
/** Renewed with a day in hand, so the daily refresh always does it before the access lapses. */
const RENEW_WITHIN_MS = 25 * HOUR_MS

export const isDue = (deps: Deps, connection: Connection) => Date.parse(connection.tokens!.expiresAt) - deps.now().getTime() < RENEW_WITHIN_MS

/** The access to use, renewed first when it is due. */
export const currentAccess = async (deps: Deps, provider: Provider, connection: Connection) =>
  isDue(deps, connection) ? renewAccess(deps, provider, connection) : connection.tokens!.access

/** A refresh token works once, so the new pair is stored before anything else happens. */
export async function renewAccess(deps: Deps, provider: Provider, connection: Connection): Promise<string> {
  const { version, ...tokens } = connection.tokens!
  const renewed = await provider.adapter(tokens.access).renew(tokens)
  deps.log('renew', 'refused' in renewed ? renewed.refused : 'renewed')
  if ('refused' in renewed) throw new ProviderRefused(renewed.refused)
  if (!await deps.store.renewTokens(connection.connectionId, version, renewed)) {
    // Disconnected or approved afresh meanwhile. This pair belongs to neither, so it isn't left working.
    const now = await deps.store.readConnection(connection.connectionId)
    if (now?.state === 'ended') {
      // Renewing stopped the older access, which disconnecting may have needed to remove these.
      await removeWebhooks(deps, connection.connectionId, provider.adapter(renewed.access))
      await provider.endAccess(renewed.access)
    }
    throw new ProviderRefused('failed')
  }
  return renewed.access
}
