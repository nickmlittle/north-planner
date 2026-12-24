import { LOCK_SECONDS, faultCode, type Deps } from './deps.ts'
import { ProviderRefused, type ProviderAdapter } from './providers/types.ts'
import type { FedAccount, Holder } from './store.ts'

/**
 * The messages a provider sends North when something happens in an account. They only make a refresh come sooner, so
 * nothing here throws or changes how a refresh or a disconnect ends. The address holds the connection's key, so it is
 * never logged and never leaves the server.
 */
type Webhooks = NonNullable<ProviderAdapter['webhooks']>

/** Every account is tried. False when any of them failed. */
async function forEach(deps: Deps, accounts: FedAccount[], work: (account: FedAccount) => Promise<unknown>): Promise<boolean> {
  const results = await Promise.allSettled(accounts.map(work))
  for (const result of results) if (result.status === 'rejected' && !(result.reason instanceof ProviderRefused)) deps.log('fault', faultCode(result.reason))
  return results.every(result => result.status === 'fulfilled')
}

/** Only at exactly this connection's address. The same list can hold the other adult's, or another app's. */
const ownOf = async (webhooks: Webhooks, account: FedAccount, address: string) => (await webhooks.list(account.providerId)).filter(row => row.address === address)

/**
 * Leaves one for each open account, under a lock already held so that two can't both add it. Looked at only when due:
 * after signing in, at each daily run, when an account is `new`, and at every refresh after one that failed.
 */
export async function keepWebhooks(deps: Deps, held: Holder, { webhooks }: ProviderAdapter, accounts: FedAccount[], isNew: boolean): Promise<void> {
  if (!webhooks || !deps.webhookAddress) return
  try {
    const known = await deps.store.readWebhooks(held.connectionId)
    if (!known || !(known.due || isNew) || !await deps.store.renewLock(held, LOCK_SECONDS)) return
    const address = deps.webhookAddress(known.key)
    const done = await forEach(deps, accounts.filter(row => !row.closed), async account => {
      const [first, ...extra] = await ownOf(webhooks, account, address)
      if (!first) await webhooks.add(account.providerId, address)
      for (const row of extra) await webhooks.remove(row.id)
    })
    deps.log('webhooks', done ? 'registered' : 'failed')
    await deps.store.setWebhooksDue(held.connectionId, !done)
    // Disconnected meanwhile, so what was just added may have missed being removed.
    if ((await deps.store.readConnection(held.connectionId))?.state === 'ended') await removeWebhooks(deps, held.connectionId, { webhooks })
  } catch (error) {
    deps.log('fault', faultCode(error))
  }
}

/** Before the access is given up, because nothing can remove them after. One left behind only reaches a key that does nothing. */
export async function removeWebhooks(deps: Deps, connectionId: string, { webhooks }: Pick<ProviderAdapter, 'webhooks'>): Promise<void> {
  if (!webhooks || !deps.webhookAddress) return
  try {
    const known = await deps.store.readWebhooks(connectionId)
    if (!known) return
    const address = deps.webhookAddress(known.key)
    const done = await forEach(deps, await deps.store.fedAccounts(connectionId), async account => {
      for (const row of await ownOf(webhooks, account, address)) await webhooks.remove(row.id)
    })
    deps.log('webhooks', done ? 'removed' : 'not-removed')
  } catch (error) {
    deps.log('fault', faultCode(error))
  }
}
