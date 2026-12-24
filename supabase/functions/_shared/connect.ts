import { LOCK_SECONDS, type Deps } from './deps.ts'
import { ProviderRefused, addDaysTo, type Provider, type Refusal } from './providers/types.ts'
import { renewAccess } from './renew.ts'
import type { Holder, Member, SourceRows } from './store.ts'
import { removeWebhooks } from './webhooks.ts'

const STATE_MS = 15 * 60_000
/** Time to sign in to North on the way back. The provider's own limit on its code may be shorter, and then it refuses. */
const HELD_MS = 10 * 60_000
/** Far longer than any code. Whoever has a sign-in address can send anything back with it. */
const LONGEST_CODE = 4_096
const LOOK_EVERY_MS = 2_000
const SLOWED_MS = 30_000
/** One request may live 150 seconds, so it hands over well before that. */
const LONGEST_WATCH_MS = 100_000

export type ConnectResult = { address: string } | { refused: 'unavailable' | 'stopped' | 'already-connected' }

const hash = async (value: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))].map(byte => byte.toString(16).padStart(2, '0')).join('')

/** Only the state's hash is kept, so reading the database doesn't give away a sign-in. */
async function oneTimeState(deps: Deps) {
  const state = deps.random()
  return { state, stateHash: await hash(state), expiresAt: new Date(deps.now().getTime() + STATE_MS).toISOString() }
}

export async function connect(deps: Deps, member: Member, providerName: string): Promise<ConnectResult> {
  const provider = deps.provider(providerName)
  if (!provider) return { refused: 'unavailable' }
  const { state, stateHash, expiresAt } = await oneTimeState(deps)
  const made = await deps.store.beginConnection(member, providerName, stateHash, expiresAt)
  deps.log('connect', 'refused' in made ? made.refused : 'started')
  return 'refused' in made ? made : { address: provider.approvalAddress(state) }
}

/** An ordinary step every few months. The connection, its accounts and its links stay as they are. */
export async function approveAgain(deps: Deps, member: Member, connectionId: string): Promise<ConnectResult> {
  const { state, stateHash, expiresAt } = await oneTimeState(deps)
  const found = await deps.store.beginApprovalAgain(member, connectionId, stateHash, expiresAt)
  const provider = 'refused' in found ? undefined : deps.provider(found.provider)
  deps.log('approve-again', 'refused' in found ? found.refused : provider ? 'started' : 'unavailable')
  if ('refused' in found) return found
  return provider ? { address: provider.approvalAddress(state) } : { refused: 'unavailable' }
}

/**
 * A browser is back from the provider. It has no sign-in, so nothing here shows whose it is: the code is only held, and
 * nothing is asked of the provider. Returns the ticket to finish with, which this browser alone is given.
 */
export async function holdReturn(deps: Deps, { state, code }: { state?: string; code?: string }): Promise<string | undefined> {
  const ticket = deps.random()
  const held = !!state && await deps.store.holdCode(await hash(state), code && code.length <= LONGEST_CODE ? code : undefined, await hash(ticket), new Date(deps.now().getTime() + HELD_MS).toISOString())
  deps.log('return', held ? 'back' : 'refused')
  return held ? ticket : undefined
}

export type Finished = { connectionId: string } | { refused: 'unavailable' | 'other-sign-in' }

/**
 * Only for the person who started the sign-in, in the browser that came back from it. Without the ticket, someone could
 * send their own sign-in address to another person and be given that person's bank. Anyone else's try uses it up.
 * `other-sign-in`: they signed in to the provider as someone else than before.
 */
export async function finishSignIn(deps: Deps, member: Member, ticket: string): Promise<Finished> {
  const claimed = await deps.store.claimCode(member, await hash(ticket))
  const provider = claimed && deps.provider(claimed.provider)
  const exchanged = provider && await provider.exchange(claimed.code)
  if (!claimed || !provider || !exchanged || 'refused' in exchanged) {
    deps.log('finish', 'refused')
    return { refused: 'unavailable' }
  }
  if (!await deps.store.saveTokens(claimed.connectionId, exchanged.providerUserId, exchanged.tokens)) {
    // Someone else signed in, or it may no longer run. What they gave is given back, not kept.
    await provider.endAccess(exchanged.tokens.access)
    deps.log('finish', 'refused')
    // It may also have ended, been stopped or changed hands. Only while it could run was it the person.
    return { refused: (await deps.store.readConnection(claimed.connectionId))?.mayRun ? 'other-sign-in' : 'unavailable' }
  }
  deps.log('finish', 'signed-in')
  return { connectionId: claimed.connectionId }
}

/** Ends North's access now. The bank is told once more if it doesn't confirm, and the tokens are gone either way. */
export async function disconnect(deps: Deps, member: Member, connectionId: string, deleteData: boolean) {
  const ended = await deps.store.endConnection(member, connectionId)
  if (!ended) return { refused: 'unavailable' as const }
  const provider = deps.provider(ended.provider)
  if (provider && ended.access) await removeWebhooks(deps, connectionId, provider.adapter(ended.access))
  // Said even while everything is stopped, because it is what ends the access.
  const accessEnded = !!provider && !!ended.access && (await provider.endAccess(ended.access) || await provider.endAccess(ended.access))
  const deleted = deleteData && await deps.store.deleteData(member, connectionId)
  deps.log('disconnect', accessEnded ? 'ended' : 'ended-here-only')
  return { ended: true, access_ended: accessEnded, data_deleted: deleted }
}

/** Every account the access reaches, with the pots of those that are open. Throws `ProviderRefused`. */
export async function readSources(provider: Provider, access: string): Promise<SourceRows[]> {
  const adapter = provider.adapter(access)
  const accounts: SourceRows[] = []
  for (const account of await adapter.accounts()) accounts.push(account.closed ? account : { ...account, pots: await adapter.pots(account) })
  return accounts
}

/**
 * A provider can grant nothing until the person approves in its own app. This looks until accounts can be read, then
 * saves them and leaves the connection catching up. `more`: there is longer to wait than one request may take.
 */
export async function watchForApproval(deps: Deps, held: Holder, until: string): Promise<'approved' | 'waiting' | 'more' | 'refused'> {
  let renewedOnce = false
  const handOver = deps.now().getTime() + LONGEST_WATCH_MS
  for (;;) {
    const connection = await deps.store.readConnection(held.connectionId)
    const provider = connection && deps.provider(connection.provider)
    if (!connection?.tokens || !provider || connection.state !== 'awaiting-approval' || !await deps.store.renewLock(held, LOCK_SECONDS)) return 'waiting'
    let refusal: Refusal | undefined
    const sources = await readSources(provider, connection.tokens.access).catch((error: unknown) => {
      if (!(error instanceof ProviderRefused)) throw error
      refusal = error.reason
      return undefined
    })
    if (refusal === 'signed-out') {
      // The access lapsed before the person approved. If it can't be renewed, only signing in again will do.
      const renewed = !renewedOnce && await renewAccess(deps, provider, connection).catch((error: unknown) => {
        if (error instanceof ProviderRefused) return undefined
        throw error
      })
      if (!renewed) return 'waiting'
      renewedOnce = true
      continue
    }
    // An answer with no accounts at all is not an approval.
    if (sources?.length) {
      const saved = await deps.store.saveSources(held, sources)
      const refused = 'refused' in saved
      // A new update, so catching up starts from what is missing now and not from where an earlier one stopped.
      if (!refused) await deps.store.startUpdate(held)
      const endsOn = addDaysTo(deps.now().toISOString(), provider.approvalLastsDays).slice(0, 10)
      await deps.store.setState(held.connectionId, refused ? 'needs-approval' : 'catching-up', refused ? {} : { approvalEndsOn: endsOn })
      deps.log('approval', refused ? 'other-accounts' : 'approved')
      return refused ? 'refused' : 'approved'
    }
    const now = deps.now().getTime()
    if (now >= Date.parse(until)) {
      deps.log('approval', 'waiting')
      return 'waiting'
    }
    if (now >= handOver) return 'more'
    await deps.sleep(refusal === 'limited' ? SLOWED_MS : LOOK_EVERY_MS)
  }
}
