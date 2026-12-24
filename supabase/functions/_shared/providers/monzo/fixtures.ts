import type { Call } from '../types.ts'

/**
 * A made-up Monzo for tests. The field names are Monzo's. Every ID, name and amount is invented.
 * Its lists behave as the bank's do: pages of up to 100 by time, IDs out of order, and a pot's own list that repeats
 * each transfer under another ID.
 */
export const DAY = 86_400_000
export const NOW = '2027-03-10T09:00:00.000Z'
export const daysAgo = (days: number, plusMs = 0) => new Date(Date.parse(NOW) - days * DAY + plusMs).toISOString()

export const ADA = 'user_ada'
export const BEN = 'user_ben'
export const PERSONAL = 'acc_ada'
export const JOINT = 'acc_joint'

type Json = Record<string, unknown>
export type FakeTransaction = Json & { id: string; created: string; amount: number }
export type FakeMonzo = {
  now: string
  accounts: Json[]
  pots: (Json & { id: string; balance: number })[]
  lists: Record<string, FakeTransaction[]>
  balances: Record<string, number>
  /** When the person approved. Without it every read is refused. */
  approvedAt?: string
  /** Every call that reached the bank. */
  calls: { method: string; path: string; query: Record<string, string>; form: Record<string, string> }[]
  /** Answer instead of the bank, once per entry, for the first call that matches. */
  interrupt: { path: string; status: number; code?: string; when?: (query: Record<string, string>) => boolean }[]
  /** Rows left out of the next few answers that should have held them. */
  hidden: Map<string, number>
  /** The refresh token that works now. It works once. */
  refreshToken: string
  accessToken: string
  /** When the access lapses. */
  accessEndsAt?: number
  tokensIssued: number
  /** Every address the bank sends messages to, whoever registered it. */
  webhooks: { id: string; account_id: string; url: string }[]
}

let serial = 0
/** IDs deliberately out of time order. */
const nextId = () => { serial += 1; return `tx_${((serial * 7919) % 100_003).toString(36).padStart(4, '0')}_${serial}` }

const account = (id: string, type: string, owners: string[]): Json => ({
  id, type, created: '2020-05-01T10:00:00Z', closed: false, currency: 'GBP', owners: owners.map(user_id => ({ user_id, preferred_name: 'Not kept' })),
})
export const pot = (id: string, accountId: string, name: string, more: Json = {}) => ({
  id, name, current_account_id: accountId, balance: 0, currency: 'GBP', deleted: false, has_virtual_cards: false, created: '2020-05-02T10:00:00Z', ...more,
})

export function fakeMonzo(): FakeMonzo {
  return {
    now: NOW, approvedAt: daysAgo(20), calls: [], interrupt: [], hidden: new Map(), refreshToken: 'refresh-0', accessToken: 'access-0', tokensIssued: 0, webhooks: [],
    accounts: [account(PERSONAL, 'uk_retail', [ADA]), account(JOINT, 'uk_retail_joint', [ADA, BEN])],
    pots: [
      pot('pot_holiday', PERSONAL, 'Holiday'), pot('pot_lunch', PERSONAL, 'Lunches', { has_virtual_cards: true }),
      pot('pot_bills', JOINT, 'Bills'), pot('pot_food', JOINT, 'Food'),
    ],
    lists: { [PERSONAL]: [], [JOINT]: [] },
    balances: { [PERSONAL]: 0, [JOINT]: 0 },
  }
}

const listOf = (potId: string) => `acc_list_${potId}`
const push = (bank: FakeMonzo, list: string, row: FakeTransaction) => {
  bank.lists[list] = [...bank.lists[list] ?? [], row].sort((a, b) => a.created.localeCompare(b.created))
}

/** A payment or purchase on an account's main balance. */
export function pay(bank: FakeMonzo, accountId: string, amount: number, created: string, more: Json = {}) {
  const row: FakeTransaction = { id: nextId(), created, amount, currency: 'GBP', settled: created, scheme: 'mastercard', user_id: ADA, description: 'CORNER SHOP', merchant: { name: 'Corner Shop', address: { postcode: 'Not kept' } }, metadata: {}, ...more }
  push(bank, accountId, row)
  if (!row.decline_reason) bank.balances[accountId] = bank.balances[accountId]! + amount
  return row
}

/** `pence` into the pot, or out of it when negative: in the account's list, and again in the pot's own. */
export function moveToPot(bank: FakeMonzo, potId: string, pence: number, created: string, metadata: Json = { trigger: 'user' }, more: Json = {}) {
  const held = bank.pots.find(row => row.id === potId)!
  const accountId = String(held.current_account_id)
  const row: FakeTransaction = {
    id: nextId(), created, amount: -pence, currency: 'GBP', settled: created, scheme: 'uk_retail_pot', user_id: metadata.trigger === 'user' ? ADA : '',
    description: potId, merchant: null, metadata: { pot_id: potId, pot_account_id: listOf(potId), ...metadata }, ...more,
  }
  push(bank, accountId, row)
  push(bank, listOf(potId), { ...row, id: nextId(), amount: pence })
  held.balance += pence
  bank.balances[accountId] = bank.balances[accountId]! - pence
  return row
}

/** Sent from another account straight into a pot: the payment arrives in the account's list, and leaves for the pot. */
export function sendToPot(bank: FakeMonzo, potId: string, pence: number, created: string, by: string) {
  const metadata = { is_non_parent_account_to_pot_deposit: 'true', pot_id: potId, pot_account_id: listOf(potId) }
  const accountId = String(bank.pots.find(row => row.id === potId)!.current_account_id)
  pay(bank, accountId, pence, created, { scheme: 'p2p_payment', user_id: by, merchant: null, metadata })
  return moveToPot(bank, potId, pence, new Date(Date.parse(created) + 1).toISOString(), { ...metadata, trigger: 'user' }, { user_id: by })
}

export function movePotToPot(bank: FakeMonzo, from: string, to: string, pence: number, created: string, pairId: string) {
  const shared = { trigger: 'user', is_pot_to_pot_transfer: 'true', move_money_transfer_id: pairId }
  moveToPot(bank, from, -pence, created, { ...shared, source_pot_id: from })
  moveToPot(bank, to, pence, new Date(Date.parse(created) + 1).toISOString(), { ...shared, destination_pot_id: to })
}

/** From a pot in one account to a pot in another: each account's list has its own pot's half, and the payment between them. */
export function sendPotToPot(bank: FakeMonzo, from: string, to: string, pence: number, created: string, pairId: string, by: string) {
  const shared = { is_pot_to_pot_transfer: 'true', move_money_transfer_id: pairId }, later = (ms: number) => new Date(Date.parse(created) + ms).toISOString()
  const accountOf = (potId: string) => String(bank.pots.find(row => row.id === potId)!.current_account_id), payment = { scheme: 'p2p_payment', user_id: by, merchant: null, metadata: { ...shared, destination_pot_id: to } }
  moveToPot(bank, from, -pence, created, { ...shared, trigger: 'user', destination_pot_id: to }, { user_id: by })
  pay(bank, accountOf(from), -pence, later(1), payment)
  pay(bank, accountOf(to), pence, later(1), payment)
  moveToPot(bank, to, pence, later(2), { ...shared, trigger: 'user', source_pot_id: from }, { user_id: by })
}

/** Spent straight from the pot: only the pot's own list ever shows it. */
export function spendFromPot(bank: FakeMonzo, potId: string, pence: number, created: string) {
  const held = bank.pots.find(row => row.id === potId)!
  held.balance -= pence
  push(bank, listOf(potId), { id: nextId(), created, amount: -pence, currency: 'GBP', settled: '', scheme: 'mastercard', user_id: ADA, description: 'CANTEEN', merchant: { name: 'Canteen' }, metadata: {} })
}

/** One of everything, adding up to its balances. */
export function busyMonzo(): FakeMonzo {
  const bank = fakeMonzo()
  pay(bank, PERSONAL, 250_000, daysAgo(60), { scheme: 'payport_faster_payments', merchant: null, user_id: '' })
  pay(bank, JOINT, 180_000, daysAgo(59), { scheme: 'payport_faster_payments', merchant: null, user_id: '' })
  moveToPot(bank, 'pot_holiday', 20_000, daysAgo(58))
  moveToPot(bank, 'pot_lunch', 6_000, daysAgo(57))
  spendFromPot(bank, 'pot_lunch', 850, daysAgo(30))
  moveToPot(bank, 'pot_bills', 90_000, daysAgo(56), { trigger: 'salary_sorter' })
  moveToPot(bank, 'pot_food', 40_000, daysAgo(55))
  pay(bank, JOINT, -1_235, daysAgo(40))
  moveToPot(bank, 'pot_food', 65, daysAgo(40, 5), { trigger: 'coin_jar' })
  moveToPot(bank, 'pot_bills', -4_200, daysAgo(35), { trigger: 'committed_spending' })
  pay(bank, JOINT, -4_200, daysAgo(35, 10), { scheme: 'bacs', user_id: '', merchant: null, description: 'WATER CO', metadata: { bills_pot_id: 'pot_bills' } })
  movePotToPot(bank, 'pot_bills', 'pot_food', 1_500, daysAgo(20), 'pair-1')
  sendToPot(bank, 'pot_food', 7_500, daysAgo(15), BEN)
  pay(bank, PERSONAL, -9_900, daysAgo(12), { decline_reason: 'INSUFFICIENT_FUNDS' })
  pay(bank, PERSONAL, -2_140, daysAgo(1), { settled: '' })
  return bank
}

const error = (status: number, code: string) => ({ status, body: { code, message: 'Words from the bank that go nowhere' } })

/** The bank's side of the calls. `token` is the access the caller holds, so a replaced token stops working. */
export function answer(bank: FakeMonzo, token: () => string = () => bank.accessToken): Call {
  return async (method, path, query = {}, form = {}) => {
    bank.calls.push({ method, path, query, form })
    const index = bank.interrupt.findIndex(row => row.path === path && (!row.when || row.when(query)))
    if (index >= 0) {
      const [row] = bank.interrupt.splice(index, 1)
      return error(row!.status, row!.code ?? 'interrupted')
    }
    if (path === '/oauth2/token') return issue(bank, form)
    if (token() !== bank.accessToken || (bank.accessEndsAt && Date.parse(bank.now) >= bank.accessEndsAt)) return error(401, 'unauthorized.bad_access_token')
    if (path === '/oauth2/logout') { bank.accessToken = 'logged-out'; bank.refreshToken = 'logged-out'; return { status: 200, body: {} } }
    if (!bank.approvedAt) return error(403, 'forbidden.insufficient_permissions')
    if (path === '/accounts') return { status: 200, body: { accounts: bank.accounts } }
    if (path === '/pots') return { status: 200, body: { pots: bank.pots.filter(row => row.current_account_id === query.current_account_id) } }
    if (path === '/balance') return { status: 200, body: { balance: bank.balances[query.account_id!], total_balance: 987_654_321, currency: 'GBP', spend_today: 0 } }
    if (path === '/transactions') return transactions(bank, query)
    if (path.startsWith('/webhooks')) return webhooks(bank, method, path, query, form)
    return error(404, 'not_found')
  }
}

function issue(bank: FakeMonzo, form: Record<string, string>) {
  if (form.grant_type === 'refresh_token' && form.refresh_token !== bank.refreshToken) return error(401, 'unauthorized.bad_refresh_token')
  if (form.grant_type === 'authorization_code' && !form.code?.startsWith('code')) return error(401, 'unauthorized.bad_authorization_code')
  bank.tokensIssued += 1
  bank.accessToken = `access-${bank.tokensIssued}`
  bank.refreshToken = `refresh-${bank.tokensIssued}`
  bank.accessEndsAt = Date.parse(bank.now) + 107_999_000
  return { status: 200, body: { access_token: bank.accessToken, refresh_token: bank.refreshToken, expires_in: 107_999, token_type: 'Bearer', user_id: form.code === 'code-ben' ? BEN : ADA } }
}

function webhooks(bank: FakeMonzo, method: string, path: string, query: Record<string, string>, form: Record<string, string>) {
  if (method === 'GET') return { status: 200, body: { webhooks: bank.webhooks.filter(row => row.account_id === query.account_id) } }
  if (method === 'DELETE') {
    const id = path.slice('/webhooks/'.length)
    if (!bank.webhooks.some(row => row.id === id)) return error(404, 'not_found')
    bank.webhooks = bank.webhooks.filter(row => row.id !== id)
    return { status: 200, body: {} }
  }
  const webhook = { id: `webhook_${nextId()}`, account_id: form.account_id!, url: form.url! }
  bank.webhooks.push(webhook)
  return { status: 200, body: { webhook } }
}

function transactions(bank: FakeMonzo, query: Record<string, string>) {
  const list = query.account_id!
  const now = Date.parse(bank.now)
  const since = query.since ? Date.parse(query.since) : now - 30 * DAY
  const before = query.before ? Date.parse(query.before) : now
  if (before - since > 301 * DAY) return error(400, 'bad_request.invalid_time_range')
  const fresh = now - Date.parse(bank.approvedAt!) < 5 * 60_000
  const isAccount = bank.accounts.some(row => row.id === list)
  if (since < now - 90 * DAY && (!fresh || !isAccount)) return error(403, 'forbidden.verification_required')
  const rows = (bank.lists[list] ?? []).filter(row => Date.parse(row.created) >= since && Date.parse(row.created) < before)
  const page = rows.slice(0, Number(query.limit ?? 30)).filter(row => {
    const times = bank.hidden.get(row.id) ?? 0
    if (times) bank.hidden.set(row.id, times - 1)
    return !times
  })
  return { status: 200, body: { transactions: page } }
}

/** What a made-up Monzo does with the next moves, in order. `lost`: it happens and the answer never comes. */
export type NextMove = 'lost' | 'silent' | { status: number; code?: string }

/** The bank's side of the two calls that move money, reached as the real one is. Its error codes are invented: Monzo documents none. */
export function moveFetch(bank: FakeMonzo & { next?: NextMove[] }): typeof globalThis.fetch {
  return async (address, init) => {
    const { pathname } = new URL(String(address)), form = Object.fromEntries(new URLSearchParams(String(init?.body)))
    bank.calls.push({ method: String(init?.method), path: pathname, query: {}, form })
    const say = ({ status, body }: { status: number; body: unknown }) => Response.json(body, { status })
    const next = bank.next?.shift()
    if (next === 'silent') throw new Error('No answer')
    if (typeof next === 'object') return say(error(next.status, next.code ?? 'made_up'))
    if (new Headers(init?.headers).get('authorization') !== `Bearer ${bank.accessToken}`) return say(error(401, 'unauthorized.bad_access_token'))
    const [, potId, direction] = /^\/pots\/(\w+)\/(deposit|withdraw)$/.exec(pathname)!, held = bank.pots.find(row => row.id === potId)
    const accountId = form.source_account_id ?? form.destination_account_id ?? '', pence = Number(form.amount) * (direction === 'deposit' ? 1 : -1)
    if (!held || held.current_account_id !== accountId) return say(error(404, 'not_found'))
    const known = Object.values(bank.lists).flat().some(row => String((row.metadata as Json).external_id).endsWith(`:${form.dedupe_id}`))
    if (!known) {
      if (held.protected && pence < 0) return say(error(403, 'forbidden.pot_protected'))
      if (pence < 0 ? held.balance < -pence : bank.balances[accountId]! < pence) return say(error(400, 'bad_request.insufficient_funds'))
      moveToPot(bank, held.id, pence, bank.now, { trigger: 'user', external_id: `${ADA}:${form.dedupe_id}` })
    }
    if (next === 'lost') throw new Error('No answer')
    return say({ status: 200, body: held })
  }
}
