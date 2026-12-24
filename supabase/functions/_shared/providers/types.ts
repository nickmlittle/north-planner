/**
 * What North asks of every provider. An adapter is the only code that knows a provider's formats, limits and quirks.
 * Nothing under `_shared` uses a Deno or Node global: `fetch` and the clock are passed in.
 */

/** `investment` has a value and no transactions. */
export type SourceAccount = { providerId: string; kind: 'current' | 'investment'; currency: string; joint: boolean; closed: boolean; ownerProviderIds: string[] }
/** `listId` is the pot's own list of transactions, where it has one that can be read. */
export type SourcePot = { providerId: string; accountProviderId: string; name: string; closed: boolean; spentFromDirectly: boolean; listId?: string }
export type Reading = { of: { kind: 'account' | 'pot'; providerId: string }; pence: number; currency: string; trueAt: string }
export type MoveLabel = 'person' | 'round-up' | 'bill' | 'salary-sorter' | 'other'
/** `pence` is the change to the pot: positive into it. `pairId` joins the two halves of a pot-to-pot transfer. */
export type BankMove = {
  providerId: string; accountProviderId: string; potProviderId: string; pence: number; at: string; label: MoveLabel
  pairId?: string
  /** Money that came into the pot from another account, not from this account's main balance. */
  fromOtherAccount: boolean
  byProviderUserId?: string
  /** North's own key, on a move North made. */
  key?: string
}
export type BankTransaction = {
  providerId: string; listProviderId: string; at: string; pence: number; currency: string; settledAt?: string; declined: boolean
  description: string; merchantName?: string; providerKind: string; byProviderUserId?: string; potProviderId?: string
}
export type Tokens = { access: string; refresh?: string; expiresAt: string }

/** Refused before it leaves unless the provider's fixed list allows it. A request that got no answer has status 0. */
export type Call = (method: string, path: string, query?: Record<string, string>, form?: Record<string, string>) => Promise<{ status: number; body: unknown }>

/**
 * `not-approved`: the person hasn't approved yet. `approve-again`: only a new approval would allow it.
 * `signed-out`: the access isn't valid any more, though renewing it may work.
 */
export type Refusal = 'not-approved' | 'approve-again' | 'signed-out' | 'limited' | 'failed'

/** The key North gives each half of a move it makes. It has no colon, because a bank can put its own words before one. */
export const OWN_KEY = /^north-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}-[12]$/

/** Carries only the reason, never the provider's words. */
export class ProviderRefused extends Error {
  readonly reason: Refusal
  constructor(reason: Refusal) {
    super(`The provider refused: ${reason}`)
    this.reason = reason
  }
}

/** One batch, oldest first. `next` is where to carry on from when there is more. */
export type TransactionBatch = { transactions: BankTransaction[]; moves: BankMove[]; potLists: { potProviderId: string; listId: string }[]; next?: string }

export interface ProviderAdapter {
  /** These three throw `ProviderRefused`. */
  accounts(): Promise<SourceAccount[]>
  pots(account: SourceAccount): Promise<SourcePot[]>
  balances(account: SourceAccount, pots: SourcePot[]): Promise<Reading[]>
  /** What arrived before a refusal is returned with `next`, so asking again gives the refusal and the place. */
  transactions(listProviderId: string, since: string, before: string): Promise<TransactionBatch | { refused: Refusal }>
  renew(tokens: Tokens): Promise<Tokens | { refused: 'approve-again' | 'failed' }>
  /** The addresses an account's messages go to, whoever registered them. Left out by a provider that sends none. All three throw `ProviderRefused`. */
  webhooks?: {
    list(accountProviderId: string): Promise<{ id: string; address: string }[]>
    add(accountProviderId: string, address: string): Promise<void>
    /** One that has already gone counts as removed. */
    remove(id: string): Promise<void>
  }
}

/** What North needs of a provider around its adapter: signing in, and ending access. */
export interface Provider {
  /** Where the person signs in. `state` comes back with them, once. */
  approvalAddress(state: string): string
  exchange(code: string): Promise<{ tokens: Tokens; providerUserId: string } | { refused: 'failed' }>
  adapter(access: string): ProviderAdapter
  /** False when the provider didn't confirm it. */
  endAccess(access: string): Promise<boolean>
  /** Roughly how long one approval lasts, for giving notice. */
  approvalLastsDays: number
}

const DAY_MS = 86_400_000
export const addDaysTo = (at: string, days: number): string => new Date(Date.parse(at) + days * DAY_MS).toISOString()
/** How far back any provider can be read without a fresh approval. */
export const RECENT_DAYS = 89
