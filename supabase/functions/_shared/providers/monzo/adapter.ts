import { OWN_KEY, ProviderRefused, type BankMove, type BankTransaction, type Call, type MoveLabel, type ProviderAdapter, type Reading, type Refusal, type SourceAccount, type SourcePot, type Tokens, type TransactionBatch } from '../types.ts'
import { planPieces } from './history.ts'

type Json = Record<string, unknown>
const record = (value: unknown): value is Json => value !== null && typeof value === 'object' && !Array.isArray(value)
const filled = (value: unknown): value is string => typeof value === 'string' && value.length > 0
const pence = (value: unknown): value is number => Number.isSafeInteger(value)
const time = (value: unknown): value is string => filled(value) && !Number.isNaN(Date.parse(value))

/** An answer that isn't what was asked for is refused whole. Leaving a row out would lose money without saying so. */
const unreadable = () => new ProviderRefused('failed')

function refusal(status: number, body: unknown): Refusal {
  const code = record(body) && filled(body.code) ? body.code : ''
  if (code === 'forbidden.insufficient_permissions') return 'not-approved'
  if (code === 'forbidden.verification_required') return 'approve-again'
  if (status === 401) return 'signed-out'
  if (status === 429) return 'limited'
  return 'failed'
}

function rows(body: unknown, key: string): Json[] {
  const list = record(body) ? body[key] : undefined
  if (!Array.isArray(list) || !list.every(record)) throw unreadable()
  return list
}

const LABELS: Record<string, MoveLabel> = { user: 'person', coin_jar: 'round-up', committed_spending: 'bill', salary_sorter: 'salary-sorter' }
const ACCOUNT_TYPES = ['uk_retail', 'uk_retail_joint']
const PAGE = 100
/** What one batch may read, so a piece of work ends well inside the server's limits. */
const MOST_PAGES = 20

function readTransaction(row: Json, listProviderId: string): BankTransaction {
  const metadata = record(row.metadata) ? row.metadata : {}
  const potProviderId = [metadata.pot_id, metadata.bills_pot_id].find(filled)
  const merchantName = record(row.merchant) ? row.merchant.name : undefined
  if (!filled(row.id) || !time(row.created) || !pence(row.amount) || !filled(row.currency)) throw unreadable()
  return {
    providerId: row.id, listProviderId, at: row.created, pence: row.amount, currency: row.currency, declined: filled(row.decline_reason),
    description: filled(row.description) ? row.description : '', providerKind: filled(row.scheme) ? row.scheme : '',
    ...time(row.settled) ? { settledAt: row.settled } : {}, ...filled(merchantName) ? { merchantName } : {},
    ...filled(row.user_id) ? { byProviderUserId: row.user_id } : {}, ...potProviderId ? { potProviderId } : {},
  }
}

/** North's key comes back at the end of two fields. Neither is documented as holding it, so either will do. */
const ownKey = (row: Json, metadata: Json) => [metadata.external_id, row.dedupe_id].flatMap(value => filled(value) ? [value.slice(value.lastIndexOf(':') + 1)] : []).find(value => OWN_KEY.test(value))

/** A pot's own list repeats every transfer under another ID, so moves come from the account's list alone. */
function readMove(row: Json, transaction: BankTransaction): BankMove | undefined {
  const metadata = record(row.metadata) ? row.metadata : {}
  if (transaction.providerKind !== 'uk_retail_pot' || transaction.declined || metadata.pot_account_id === transaction.listProviderId) return undefined
  if (!filled(metadata.pot_id)) throw unreadable()
  const key = ownKey(row, metadata)
  return {
    providerId: transaction.providerId, accountProviderId: transaction.listProviderId, potProviderId: metadata.pot_id, pence: -transaction.pence, at: transaction.at,
    label: LABELS[String(metadata.trigger)] ?? 'other', fromOtherAccount: String(metadata.is_non_parent_account_to_pot_deposit) === 'true',
    ...String(metadata.is_pot_to_pot_transfer) === 'true' && filled(metadata.move_money_transfer_id) ? { pairId: metadata.move_money_transfer_id } : {},
    ...transaction.byProviderUserId ? { byProviderUserId: transaction.byProviderUserId } : {}, ...key ? { key } : {},
  }
}

/** Reads the answer to a sign-in or a renewal. */
export function readTokens(body: unknown, now: Date): Tokens | undefined {
  if (!record(body) || !filled(body.access_token) || !pence(body.expires_in)) return undefined
  return { access: body.access_token, ...filled(body.refresh_token) ? { refresh: body.refresh_token } : {}, expiresAt: new Date(now.getTime() + body.expires_in * 1_000).toISOString() }
}

export function monzoAdapter(call: Call, now: () => Date): ProviderAdapter {
  const ask = async (path: string, query?: Record<string, string>) => {
    const { status, body } = await call('GET', path, query)
    if (status !== 200) throw new ProviderRefused(refusal(status, body))
    return body
  }
  const potRows = async (account: SourceAccount) => rows(await ask('/pots', { current_account_id: account.providerId }), 'pots')

  return {
    async accounts() {
      return rows(await ask('/accounts'), 'accounts').filter(row => ACCOUNT_TYPES.includes(String(row.type))).map((row): SourceAccount => {
        const owners = Array.isArray(row.owners) ? row.owners.flatMap(owner => record(owner) && filled(owner.user_id) ? [owner.user_id] : []) : []
        if (!filled(row.id) || !filled(row.currency)) throw unreadable()
        return { providerId: row.id, kind: 'current', currency: row.currency, joint: row.type === 'uk_retail_joint', closed: row.closed === true, ownerProviderIds: owners }
      })
    },

    async pots(account) {
      return (await potRows(account)).map((row): SourcePot => {
        if (!filled(row.id)) throw unreadable()
        return { providerId: row.id, accountProviderId: account.providerId, name: filled(row.name) ? row.name : '', closed: row.deleted === true, spentFromDirectly: row.has_virtual_cards === true }
      })
    },

    async balances(account, pots) {
      // The time is taken first: what is read is at least this new.
      const trueAt = now().toISOString()
      const main = await ask('/balance', { account_id: account.providerId })
      // `total_balance` counts the pots too, so it is never this account's reading.
      if (!record(main) || !pence(main.balance) || !filled(main.currency)) throw unreadable()
      const wanted = new Set(pots.filter(row => !row.closed).map(row => row.providerId))
      const held = (await potRows(account)).filter(row => wanted.has(String(row.id)) && row.deleted !== true).map((row): Reading => {
        if (!pence(row.balance) || !filled(row.currency)) throw unreadable()
        return { of: { kind: 'pot', providerId: String(row.id) }, pence: row.balance, currency: row.currency, trueAt }
      })
      return [{ of: { kind: 'account', providerId: account.providerId }, pence: main.balance, currency: main.currency, trueAt }, ...held]
    },

    async transactions(listProviderId, since, before) {
      const found: TransactionBatch = { transactions: [], moves: [], potLists: [] }
      const seen = new Set<string>(), paidIn = new Set<string>()
      let pages = 0
      // From a pot in one account to a pot in another, the money is also paid into this account, under the transfer's ID.
      const withSenders = (): TransactionBatch => ({ ...found, moves: found.moves.map(move => move.pence > 0 && move.pairId && paidIn.has(move.pairId) ? { ...move, fromOtherAccount: true } : move) })
      try {
        for (const piece of planPieces(since, before)) {
          let cursor = piece.since
          for (;;) {
            if (pages === MOST_PAGES) return { ...withSenders(), next: cursor }
            const { status, body } = await call('GET', '/transactions', { account_id: listProviderId, since: cursor, before: piece.before, limit: String(PAGE), 'expand[]': 'merchant' })
            if (status !== 200) return seen.size ? { ...withSenders(), next: cursor } : { refused: refusal(status, body) }
            pages += 1
            const page = rows(body, 'transactions')
            // IDs aren't in time order, so following the last one loses rows. The time is inclusive: the repeat is dropped here.
            const fresh = page.map(row => ({ row, transaction: readTransaction(row, listProviderId) })).filter(({ transaction }) => !seen.has(transaction.providerId))
            for (const { row, transaction } of fresh) {
              seen.add(transaction.providerId)
              found.transactions.push(transaction)
              const move = readMove(row, transaction), transferId = record(row.metadata) ? row.metadata.move_money_transfer_id : undefined
              if (move) found.moves.push(move)
              else if (transaction.pence > 0 && !transaction.declined && transaction.providerKind !== 'uk_retail_pot' && filled(transferId)) paidIn.add(transferId)
              const listId = record(row.metadata) ? row.metadata.pot_account_id : undefined
              if (move && filled(listId) && !found.potLists.some(list => list.listId === listId)) found.potLists.push({ potProviderId: move.potProviderId, listId })
              if (Date.parse(transaction.at) > Date.parse(cursor)) cursor = transaction.at
            }
            if (page.length < PAGE || !fresh.length) break
          }
        }
        return withSenders()
      } catch (error) {
        if (error instanceof ProviderRefused) return { refused: error.reason }
        throw error
      }
    },

    async renew(tokens) {
      if (!tokens.refresh) return { refused: 'approve-again' }
      const { status, body } = await call('POST', '/oauth2/token', {}, { grant_type: 'refresh_token', refresh_token: tokens.refresh })
      if (status === 200) return readTokens(body, now()) ?? { refused: 'failed' }
      // A fault in North's own client details isn't something the person can approve away.
      const said = record(body) ? `${String(body.code)} ${String(body.error)}` : ''
      return { refused: [400, 401, 403].includes(status) && !/client/i.test(said) ? 'approve-again' : 'failed' }
    },

    webhooks: {
      async list(accountId) {
        return rows(await ask('/webhooks', { account_id: accountId }), 'webhooks').map(row => {
          if (!filled(row.id) || !filled(row.url)) throw unreadable()
          return { id: row.id, address: row.url }
        })
      },
      async add(accountId, address) {
        const { status, body } = await call('POST', '/webhooks', {}, { account_id: accountId, url: address })
        if (status !== 200) throw new ProviderRefused(refusal(status, body))
      },
      async remove(id) {
        const { status, body } = await call('DELETE', `/webhooks/${id}`)
        if (status !== 200 && status !== 404) throw new ProviderRefused(refusal(status, body))
      },
    },
  }
}
