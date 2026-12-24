import type { BankMove, BankTransaction, Reading, SourceAccount, SourcePot, Tokens } from './providers/types.ts'

/** The only code that reads or writes tokens. Every rule about who may do what is in the database's own functions. */
export type Database = { query(text: string, values: unknown[]): Promise<{ rows: Record<string, unknown>[] }> }

export type Member = { userId: string; householdId: string; membershipId: string }
export type Holder = { connectionId: string; holder: string }
export type ConnectionState = 'awaiting-approval' | 'catching-up' | 'active' | 'needs-approval' | 'failed' | 'ended'
export type Outcome = 'good' | 'limited' | 'failed' | 'approve-again'
export type Connection = {
  connectionId: string; provider: string; state: ConnectionState
  /** The person is still in the household and nobody has stopped syncing. There are no tokens without it. */
  mayRun: boolean
  lastGoodUpdateAt?: string
  tokens?: Tokens & { version: number }
  latest?: { id: string; outcome?: Outcome; finishedAt?: string; place?: unknown }
}
export type SourceRows = SourceAccount & { /** Left out when they weren't read. */ pots?: SourcePot[] }
export type FedPot = { sourcePotId: string; providerId: string; listId?: string; closed: boolean; spentFromDirectly: boolean }
export type FedAccount = { sourceAccountId: string; providerId: string; kind: SourceAccount['kind']; currency: string; joint: boolean; closed: boolean; missing?: { from: string; to: string }; /** Every transaction up to then has been read. */ readUpTo?: string; pots: FedPot[] }
export type Rows = {
  transactions: BankTransaction[]; moves: BankMove[]; readings: Reading[]; potLists: { potProviderId: string; listId: string }[]
  /** Null clears it. Left out, it stays as it was. */
  missing?: { from: string; to: string } | null
  /** The whole of the account's list was read, up to then. It never goes back. */
  readUpTo?: string
}
export type PotDifference = { sourcePotId: string; differencePence: number; recordedPence: number }
type Refused<Reason extends string> = { refused: Reason }

export interface Store {
  beginConnection(member: Member, provider: string, stateHash: string, stateExpiresAt: string): Promise<{ connectionId: string } | Refused<'unavailable' | 'stopped' | 'already-connected'>>
  beginApprovalAgain(member: Member, connectionId: string, stateHash: string, stateExpiresAt: string): Promise<{ connectionId: string; provider: string } | Refused<'unavailable' | 'stopped'>>
  /** Uses up the sign-in, and holds the provider's code until its ticket is claimed. False when nothing is held. */
  holdCode(stateHash: string, code: string | undefined, ticketHash: string, expiresAt: string): Promise<boolean>
  /** The code, once, for the active member who started the sign-in. Anyone else's try throws it away. */
  claimCode(member: Member, ticketHash: string): Promise<{ connectionId: string; provider: string; code: string } | undefined>
  saveTokens(connectionId: string, providerUserId: string, tokens: Tokens): Promise<boolean>
  /** False when the pair being replaced isn't the newest, or the connection has ended. */
  renewTokens(connectionId: string, version: number, tokens: Tokens): Promise<boolean>
  readConnection(connectionId: string): Promise<Connection | undefined>
  /** With `onlyFrom`, nothing changes unless that is still its state: a new sign-in may have landed meanwhile. */
  setState(connectionId: string, state: Exclude<ConnectionState, 'ended'>, more?: { approvalEndsOn?: string; onlyFrom?: ConnectionState }): Promise<void>

  /** False when someone else has it, who is then asked to refresh once more. */
  takeLock(held: Holder, seconds: number): Promise<boolean>
  renewLock(held: Holder, seconds: number): Promise<boolean>
  /** True when another refresh was asked for meanwhile. */
  releaseLock(held: Holder): Promise<boolean>

  startUpdate(held: Holder): Promise<string>
  savePlace(updateId: string, place: unknown): Promise<void>
  finishUpdate(updateId: string, outcome: Outcome, reaches: string | undefined, reread: boolean): Promise<void>
  saveSources(held: Holder, accounts: SourceRows[]): Promise<{ accounts: FedAccount[] } | Refused<'other-accounts'>>
  fedAccounts(connectionId: string): Promise<FedAccount[]>
  /** One account's rows, together or not at all. */
  saveRows(held: Holder, sourceAccountId: string, rows: Rows): Promise<void>
  potDifferences(held: Holder, sourceAccountId: string): Promise<PotDifference[]>
  recordUnexplained(held: Holder, sourcePotId: string, pence: number): Promise<void>

  /** Nothing when they aren't an active member. */
  connectionsToRefresh(member: Member): Promise<string[] | undefined>
  connectionsDue(): Promise<string[]>
  connectionForWebhook(key: string): Promise<string | undefined>
  ownsConnection(member: Member, connectionId: string): Promise<boolean>
  stopSync(member: Member): Promise<boolean>
  resumeSync(member: Member): Promise<boolean>
  /** Ends it and deletes its tokens. The access comes back only so it can be ended at the provider. */
  endConnection(member: Member, connectionId: string): Promise<{ provider: string; access?: string } | undefined>
  deleteData(member: Member, connectionId: string): Promise<boolean>
  /** Those the next `endIdle` ends, while their access still works. */
  idleConnections(): Promise<string[]>
  endIdle(): Promise<number>

  /**
   * How long until messages may start a refresh, for the one that is to wait. Nothing when another is already waiting,
   * whose refresh will start after this, or when the connection may not run.
   */
  waitForMessages(held: Holder, atLeastMs: number): Promise<number | undefined>
  /** False when the wait has passed to someone else. */
  endMessageWait(held: Holder): Promise<boolean>
  /** `key` is secret. `due`: they should be looked at by the next good refresh. */
  readWebhooks(connectionId: string): Promise<{ key: string; due: boolean } | undefined>
  setWebhooksDue(connectionId: string, due: boolean): Promise<void>
}

type Json = Record<string, unknown>
const text = (value: unknown) => typeof value === 'string' && value ? value : undefined
const has = (value: unknown): Json | undefined => value !== null && typeof value === 'object' ? value as Json : undefined
const stretch = (from: unknown, to: unknown) => text(from) && text(to) ? { missing: { from: String(from), to: String(to) } } : {}

const accountRow = (value: Json): FedAccount => ({
  sourceAccountId: String(value.source_account_id), providerId: String(value.provider_id), kind: value.kind as FedAccount['kind'], currency: String(value.currency),
  joint: value.joint === true, closed: value.closed === true, ...stretch(value.missing_from, value.missing_to), readUpTo: text(value.read_up_to),
  pots: (value.pots as Json[]).map(pot => ({ sourcePotId: String(pot.source_pot_id), providerId: String(pot.provider_id), listId: text(pot.list_id), closed: pot.closed === true, spentFromDirectly: pot.spent_from_directly === true })),
})

export function databaseStore(database: Database): Store {
  /** Runs one named function in the database. The name is always one written below. */
  const run = async (name: string, ...values: unknown[]): Promise<unknown> => {
    const places = values.map((_, index) => `$${index + 1}`).join(', ')
    const { rows } = await database.query(`select private.${name}(${places}) as answer`, values)
    return rows[0]?.answer
  }
  const json = (value: unknown) => JSON.stringify(value)
  const member = ({ userId, householdId, membershipId }: Member) => [userId, householdId, membershipId]

  return {
    async beginConnection(asking, provider, stateHash, stateExpiresAt) {
      const answer = has(await run('begin_connection', ...member(asking), provider, stateHash, stateExpiresAt))!
      return text(answer.connection_id) ? { connectionId: String(answer.connection_id) } : { refused: answer.refused as 'unavailable' }
    },
    async beginApprovalAgain(asking, connectionId, stateHash, stateExpiresAt) {
      const answer = has(await run('begin_approval_again', asking.userId, asking.membershipId, connectionId, stateHash, stateExpiresAt))!
      return text(answer.connection_id) ? { connectionId, provider: String(answer.provider) } : { refused: answer.refused as 'unavailable' }
    },
    async holdCode(stateHash, code, ticketHash, expiresAt) { return await run('hold_connection_code', stateHash, code ?? null, ticketHash, expiresAt) === true },
    async claimCode(asking, ticketHash) {
      const answer = has(await run('claim_connection_code', asking.userId, asking.membershipId, ticketHash))
      return answer && { connectionId: String(answer.connection_id), provider: String(answer.provider), code: String(answer.code) }
    },
    async saveTokens(connectionId, providerUserId, tokens) {
      return await run('save_connection_tokens', connectionId, providerUserId, tokens.access, tokens.refresh ?? null, tokens.expiresAt) === true
    },
    async renewTokens(connectionId, version, tokens) {
      return await run('renew_connection_tokens', connectionId, version, tokens.access, tokens.refresh ?? null, tokens.expiresAt) === true
    },
    async readConnection(connectionId) {
      const answer = has(await run('read_connection', connectionId))
      if (!answer) return undefined
      const tokens = has(answer.tokens)
      const latest = has(answer.latest)
      return {
        connectionId, provider: String(answer.provider), state: answer.state as ConnectionState, mayRun: answer.may_run === true, lastGoodUpdateAt: text(answer.last_good_update_at),
        ...tokens ? { tokens: { access: String(tokens.access), refresh: text(tokens.refresh), expiresAt: String(tokens.expires_at), version: Number(tokens.version) } } : {},
        ...latest ? { latest: { id: String(latest.id), outcome: text(latest.outcome) as Outcome | undefined, finishedAt: text(latest.finished_at), place: latest.place ?? undefined } } : {},
      }
    },
    async setState(connectionId, state, { approvalEndsOn, onlyFrom } = {}) { await run('set_connection_state', connectionId, state, approvalEndsOn ?? null, onlyFrom ?? null) },

    async takeLock({ connectionId, holder }, seconds) { return await run('take_refresh_lock', connectionId, holder, seconds) === true },
    async renewLock({ connectionId, holder }, seconds) { return await run('renew_refresh_lock', connectionId, holder, seconds) === true },
    async releaseLock({ connectionId, holder }) { return await run('release_refresh_lock', connectionId, holder) === true },

    async startUpdate({ connectionId, holder }) { return String(await run('start_account_update', connectionId, holder)) },
    async savePlace(updateId, place) { await run('save_update_place', updateId, json(place)) },
    async finishUpdate(updateId, outcome, reaches, reread) { await run('finish_account_update', updateId, outcome, reaches ?? null, reread) },
    async saveSources({ connectionId, holder }, accounts) {
      const answer = has(await run('save_source_accounts', connectionId, holder, json(accounts.map(row => ({
        provider_id: row.providerId, kind: row.kind, currency: row.currency, joint: row.joint, closed: row.closed, owner_ids: row.ownerProviderIds,
        pots: row.pots?.map(pot => ({ provider_id: pot.providerId, name: pot.name, closed: pot.closed, spent_from_directly: pot.spentFromDirectly })),
      })))))!
      return answer.refused ? { refused: 'other-accounts' } : { accounts: (answer.accounts as Json[]).map(accountRow) }
    },
    async fedAccounts(connectionId) { return (await run('fed_accounts', connectionId) as Json[]).map(accountRow) },
    async saveRows({ connectionId, holder }, sourceAccountId, rows) {
      await run('save_account_rows', connectionId, holder, sourceAccountId, json({
        transactions: rows.transactions.map(row => ({
          provider_id: row.providerId, list_provider_id: row.listProviderId, at: row.at, pence: row.pence, currency: row.currency, settled_at: row.settledAt, declined: row.declined,
          description: row.description, merchant_name: row.merchantName, provider_kind: row.providerKind, by_provider_user_id: row.byProviderUserId, pot_provider_id: row.potProviderId,
        })),
        moves: rows.moves.map(row => ({
          provider_id: row.providerId, pot_provider_id: row.potProviderId, pence: row.pence, at: row.at, label: row.label, pair_id: row.pairId,
          from_other_account: row.fromOtherAccount, by_provider_user_id: row.byProviderUserId, key: row.key,
        })),
        readings: rows.readings.map(row => ({ kind: row.of.kind, provider_id: row.of.providerId, pence: row.pence, currency: row.currency, true_at: row.trueAt })),
        pot_lists: rows.potLists.map(row => ({ pot_provider_id: row.potProviderId, list_id: row.listId })),
        ...rows.missing === undefined ? {} : { missing: rows.missing },
        ...rows.readUpTo ? { read_up_to: rows.readUpTo } : {},
      }))
    },
    async potDifferences({ connectionId }, sourceAccountId) {
      return (await run('pot_differences', connectionId, sourceAccountId) as Json[]).map(row => ({
        sourcePotId: String(row.source_pot_id), differencePence: Number(row.difference_pence ?? 0), recordedPence: Number(row.recorded_pence),
      }))
    },
    async recordUnexplained({ connectionId, holder }, sourcePotId, pence) { await run('record_unexplained', connectionId, holder, sourcePotId, pence) },

    async connectionsToRefresh(asking) { return await run('connections_to_refresh', ...member(asking)) as string[] | null ?? undefined },
    async connectionsDue() { return await run('connections_due') as string[] },
    async connectionForWebhook(key) { return text(await run('connection_for_webhook', key)) },
    async ownsConnection(asking, connectionId) { return await run('owns_connection', asking.userId, asking.membershipId, connectionId) === true },
    async stopSync(asking) { return await run('stop_household_sync', ...member(asking)) === true },
    async resumeSync(asking) { return await run('resume_household_sync', ...member(asking)) === true },
    async endConnection(asking, connectionId) {
      const answer = has(await run('end_connection', asking.userId, asking.membershipId, connectionId))
      return answer && { provider: String(answer.provider), access: text(answer.access) }
    },
    async deleteData(asking, connectionId) { return await run('delete_connection_data', asking.userId, asking.membershipId, connectionId) === true },
    async idleConnections() { return await run('idle_connections') as string[] },
    async endIdle() { return Number(await run('end_idle_connections')) },

    async waitForMessages({ connectionId, holder }, atLeastMs) {
      const answer = await run('wait_for_messages', connectionId, holder, atLeastMs)
      return typeof answer === 'number' ? answer : undefined
    },
    async endMessageWait({ connectionId, holder }) { return await run('end_message_wait', connectionId, holder) === true },
    async readWebhooks(connectionId) {
      const answer = has(await run('read_connection_webhooks', connectionId))
      return answer && { key: String(answer.key), due: answer.due === true }
    },
    async setWebhooksDue(connectionId, due) { await run('set_webhooks_due', connectionId, due) },
  }
}
