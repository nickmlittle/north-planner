import { ProviderRefused, RECENT_DAYS, addDaysTo, type BankMove, type BankTransaction, type MoveLabel, type Provider, type ProviderAdapter, type Reading, type Refusal } from '../types.ts'

/**
 * A bank that doesn't exist, for tests and for rehearsing. It is only there when a function secret turns it on, which
 * production never does. Everything it says follows from the date, so two requests agree with each other.
 */
export const MADE_UP_ADA = 'made-up-ada'
export const MADE_UP_BEN = 'made-up-ben'
const CURRENT = 'made-up-current'
const JOINT = 'made-up-joint'
const SAVINGS = 'made-up-isa'

export type MadeUpRow = {
  id: string; accountId: string; at: string; pence: number; description: string; declined?: boolean; merchant?: string; by?: string
  /** A move: `pence` is the change to the pot. */
  move?: { potId: string; label: MoveLabel; pairId?: string; fromOtherAccount?: boolean; key?: string }
  /** Spent straight from this pot, so it is only in the pot's own list. */
  spentFrom?: string
}
export type MadeUpBank = {
  accounts: { id: string; joint: boolean; closed: boolean; owners: string[]; kind: 'current' | 'investment' }[]
  pots: { id: string; accountId: string; name: string; closed: boolean; card: boolean }[]
  rows: MadeUpRow[]
  /** Money the bank adds to a pot without listing it, as interest can be. */
  unlisted: Record<string, number>
  /** Rows left out of the next few answers that should have held them. */
  hidden: Map<string, number>
  /** Refusals to give, in order, for each kind of question. */
  refuse: { what: Question; reason: Refusal }[]
  asked: Question[]
  /** The refresh token that works now, and when the access lapses. A bank rebuilt for each request remembers neither. */
  refreshToken?: string
  accessEndsAt?: number
  issued: number
  /** The start of each stretch of transactions asked for. */
  since: string[]
}
type Question = 'accounts' | 'transactions' | 'balances' | 'renew' | 'end'

const MOST_ROWS = 300
const MONTHS_KEPT = 14

/** The same things each month: pay, moves of every label, a bill, a purchase, money from Ben, and one refused payment. */
function month(first: Date): MadeUpRow[] {
  const year = first.getUTCFullYear()
  const index = first.getUTCMonth()
  const name = `${year}-${String(index + 1).padStart(2, '0')}`
  const on = (day: number, hour: number, minute = 0) => new Date(Date.UTC(year, index, day, hour, minute)).toISOString()
  const move = (key: string, accountId: string, potId: string, pence: number, at: string, label: MoveLabel, more: Partial<NonNullable<MadeUpRow['move']>> = {}, by?: string): MadeUpRow =>
    ({ id: `${name}-${key}`, accountId, at, pence, description: potId, by, move: { potId, label, ...more } })
  const pay = (key: string, accountId: string, pence: number, at: string, description: string, more: Partial<MadeUpRow> = {}): MadeUpRow => ({ id: `${name}-${key}`, accountId, at, pence, description, ...more })
  return [
    pay('pay', CURRENT, 210_000, on(1, 6), 'Pay'), pay('share', JOINT, 150_000, on(1, 7), 'Shared costs'),
    move('trip', CURRENT, 'made-up-trip', 15_000, on(1, 8), 'person', {}, MADE_UP_ADA),
    move('coffee', CURRENT, 'made-up-coffee', 3_000, on(1, 8, 1), 'person', {}, MADE_UP_ADA),
    move('home', JOINT, 'made-up-home', 85_000, on(1, 8, 2), 'salary-sorter'),
    move('meals', JOINT, 'made-up-meals', 38_000, on(1, 8, 3), 'person', {}, MADE_UP_ADA),
    pay('grocer', JOINT, -2_365, on(4, 17), 'MARKET HALL', { merchant: 'Market Hall', by: MADE_UP_ADA }),
    move('round-up', JOINT, 'made-up-meals', 35, on(4, 17, 1), 'round-up'),
    { id: `${name}-canteen`, accountId: CURRENT, at: on(6, 12), pence: -480, description: 'CANTEEN', merchant: 'Canteen', by: MADE_UP_ADA, spentFrom: 'made-up-coffee' },
    move('water-out', JOINT, 'made-up-home', -3_900, on(8, 3), 'bill'), pay('water', JOINT, -3_900, on(8, 3, 1), 'WATER COMPANY'),
    move('swap-out', JOINT, 'made-up-home', -1_200, on(10, 19), 'person', { pairId: `${name}-swap` }, MADE_UP_BEN),
    move('swap-in', JOINT, 'made-up-meals', 1_200, on(10, 19), 'person', { pairId: `${name}-swap` }, MADE_UP_BEN),
    pay('from-ben', JOINT, 4_000, on(12, 20), 'From Ben', { by: MADE_UP_BEN }),
    move('from-ben-in', JOINT, 'made-up-meals', 4_000, on(12, 20, 1), 'person', { fromOtherAccount: true }, MADE_UP_BEN),
    pay('refused', CURRENT, -99_000, on(14, 9), 'FURNITURE SHOP', { declined: true, by: MADE_UP_ADA }),
  ]
}

export function madeUpBank(now: Date): MadeUpBank {
  const rows = Array.from({ length: MONTHS_KEPT }, (_, back) => month(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1 - MONTHS_KEPT + back, 1)))).flat()
  return {
    accounts: [
      { id: CURRENT, joint: false, closed: false, owners: [MADE_UP_ADA], kind: 'current' },
      { id: JOINT, joint: true, closed: false, owners: [MADE_UP_ADA, MADE_UP_BEN], kind: 'current' },
      { id: SAVINGS, joint: false, closed: false, owners: [MADE_UP_ADA], kind: 'investment' },
    ],
    pots: [
      { id: 'made-up-trip', accountId: CURRENT, name: 'Trip', closed: false, card: false }, { id: 'made-up-coffee', accountId: CURRENT, name: 'Coffee', closed: false, card: true },
      { id: 'made-up-home', accountId: JOINT, name: 'Home bills', closed: false, card: false }, { id: 'made-up-meals', accountId: JOINT, name: 'Meals', closed: false, card: false },
    ],
    rows, unlisted: {}, hidden: new Map(), refuse: [], asked: [], since: [], issued: 0,
  }
}

const listOf = (potId: string) => `${potId}-list`
const sum = (rows: MadeUpRow[], of: (row: MadeUpRow) => number) => rows.reduce((total, row) => total + (row.declined ? 0 : of(row)), 0)

/** The bank as it is now, or on its way from where it's kept. */
type Look = () => MadeUpBank | Promise<MadeUpBank>

/**
 * A bank kept at an address as JSON, so a rehearsal can change what it holds while the app is open. It is read again for
 * every question, and what it says to `refuse` it goes on refusing. With no answer there, the bank can't be reached.
 */
export function keptBank(ask: (address: string) => Promise<Response>, address: string): () => Promise<MadeUpBank> {
  return async () => {
    try {
      const response = await ask(address)
      if (!response.ok) throw new Error('No bank there')
      const kept = await response.json() as Pick<MadeUpBank, 'accounts' | 'pots' | 'rows'> & Partial<Pick<MadeUpBank, 'unlisted' | 'refuse'>>
      return { unlisted: {}, refuse: [], ...kept, hidden: new Map(), asked: [], since: [], issued: 0 }
    } catch { throw new ProviderRefused('failed') }
  }
}

export function madeUpAdapter(bank: Look, now: () => Date, approvedAt: () => string | undefined): ProviderAdapter {
  const ask = (held: MadeUpBank, what: Question): Refusal | undefined => {
    held.asked.push(what)
    const index = held.refuse.findIndex(row => row.what === what)
    if (index >= 0) return held.refuse.splice(index, 1)[0]!.reason
    if (held.accessEndsAt && now().getTime() >= held.accessEndsAt) return 'signed-out'
    const approved = approvedAt()
    return approved && Date.parse(approved) <= now().getTime() ? undefined : 'not-approved'
  }
  const must = async (what: Question) => { const held = await bank(), reason = ask(held, what); if (reason) throw new ProviderRefused(reason); return held }
  const past = (held: MadeUpBank) => held.rows.filter(row => Date.parse(row.at) <= now().getTime())

  return {
    async accounts() {
      return (await must('accounts')).accounts.map(row => ({ providerId: row.id, kind: row.kind, currency: 'GBP', joint: row.joint, closed: row.closed, ownerProviderIds: row.owners }))
    },
    async pots(account) {
      return (await bank()).pots.filter(row => row.accountId === account.providerId).map(row => ({ providerId: row.id, accountProviderId: row.accountId, name: row.name, closed: row.closed, spentFromDirectly: row.card }))
    },
    async balances(account, pots) {
      const held = await must('balances')
      const trueAt = now().toISOString()
      const reading = (kind: 'account' | 'pot', providerId: string, pence: number): Reading => ({ of: { kind, providerId }, pence, currency: 'GBP', trueAt })
      // A valuation: what the account is worth, which changes each month and has no transactions behind it.
      if (account.kind === 'investment') return [reading('account', account.providerId, 1_204_000 + 3_100 * (now().getUTCFullYear() * 12 + now().getUTCMonth() - 24_300))]
      const rows = past(held).filter(row => row.accountId === account.providerId)
      return [
        reading('account', account.providerId, sum(rows, row => row.spentFrom ? 0 : row.move ? -row.pence : row.pence)),
        ...pots.filter(pot => !pot.closed).map(pot => reading('pot', pot.providerId, (held.unlisted[pot.providerId] ?? 0)
          + sum(rows, row => row.move?.potId === pot.providerId || row.spentFrom === pot.providerId ? row.pence : 0))),
      ]
    },
    async transactions(listId, since, before) {
      let held: MadeUpBank
      try { held = await bank() } catch { return { refused: 'failed' } }
      const refused = ask(held, 'transactions')
      held.since.push(since)
      if (refused) return { refused }
      const own = held.pots.find(pot => listOf(pot.id) === listId)
      const fresh = now().getTime() - Date.parse(approvedAt()!) < 5 * 60_000
      if (Date.parse(since) < Date.parse(addDaysTo(now().toISOString(), -RECENT_DAYS - 1)) && (!fresh || own)) return { refused: 'approve-again' }
      const listed = past(held).filter(row => own ? row.move?.potId === own.id || row.spentFrom === own.id : row.accountId === listId && !row.spentFrom)
        .filter(row => Date.parse(row.at) >= Date.parse(since) && Date.parse(row.at) < Date.parse(before))
        .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
      const given = listed.slice(0, MOST_ROWS).filter(row => {
        const times = held.hidden.get(row.id) ?? 0
        if (times) held.hidden.set(row.id, times - 1)
        return !times
      })
      const transaction = (row: MadeUpRow): BankTransaction => ({
        // A pot's own list repeats a transfer under another ID, from the pot's side.
        providerId: own && row.move ? `${row.id}-again` : row.id, listProviderId: listId, at: row.at, pence: row.move && !own ? -row.pence : row.pence, currency: 'GBP', settledAt: row.at,
        declined: row.declined === true, description: row.description, providerKind: row.move ? 'pot' : 'payment',
        ...row.merchant ? { merchantName: row.merchant } : {}, ...row.by ? { byProviderUserId: row.by } : {}, ...row.move ? { potProviderId: row.move.potId } : {},
      })
      const moves = own ? [] : given.flatMap((row): BankMove[] => row.move && !row.declined ? [{
        providerId: row.id, accountProviderId: row.accountId, potProviderId: row.move.potId, pence: row.pence, at: row.at, label: row.move.label, fromOtherAccount: row.move.fromOtherAccount === true,
        ...row.move.pairId ? { pairId: row.move.pairId } : {}, ...row.move.key ? { key: row.move.key } : {}, ...row.by ? { byProviderUserId: row.by } : {},
      }] : [])
      return {
        transactions: given.map(transaction), moves, potLists: [...new Set(moves.map(move => move.potProviderId))].map(potProviderId => ({ potProviderId, listId: listOf(potProviderId) })),
        ...listed.length > MOST_ROWS ? { next: listed[MOST_ROWS]!.at } : {},
      }
    },
    async renew(tokens) {
      let held: MadeUpBank
      try { held = await bank() } catch { return { refused: 'failed' } }
      held.asked.push('renew')
      const index = held.refuse.findIndex(row => row.what === 'renew')
      if (index >= 0) return { refused: held.refuse.splice(index, 1)[0]!.reason === 'approve-again' ? 'approve-again' : 'failed' }
      return tokens.refresh && (!held.refreshToken || held.refreshToken === tokens.refresh) ? { ...tokens, ...issue(held, now()) } : { refused: 'approve-again' }
    },
  }
}

const ACCESS_LASTS_DAYS = 1.25
/** A refresh token works once, as a real one does. */
function issue(bank: MadeUpBank, at: Date) {
  bank.issued += 1
  bank.refreshToken = `made-up-refresh-${bank.issued}`
  const expiresAt = addDaysTo(at.toISOString(), ACCESS_LASTS_DAYS)
  bank.accessEndsAt = Date.parse(expiresAt)
  return { refresh: bank.refreshToken, expiresAt }
}

/** Approval in the app takes the person a few seconds. */
const APPROVE_AFTER_MS = 5_000

/** Who signs in, by the code in the address. Change it to `made-up-ben` to come back as someone else. */
const PEOPLE: Record<string, string> = { 'made-up': MADE_UP_ADA, [MADE_UP_BEN]: MADE_UP_BEN }

/** What the functions use: sign-in comes straight back, and the access says when that was. */
export function madeUpProvider({ returnAddress, now, bank = () => madeUpBank(now()) }: { returnAddress: string; now: () => Date; bank?: Look }): Provider {
  const approvedAt = (access: string) => new Date(Date.parse(access.slice('made-up '.length)) + APPROVE_AFTER_MS).toISOString()
  return {
    approvalLastsDays: 90,
    approvalAddress: state => `${returnAddress}?${new URLSearchParams({ code: 'made-up', state }).toString()}`,
    exchange: async code => Object.hasOwn(PEOPLE, code)
      ? { tokens: { access: `made-up ${now().toISOString()}`, ...issue(await bank(), now()) }, providerUserId: PEOPLE[code]! } : { refused: 'failed' },
    adapter: access => madeUpAdapter(bank, now, () => approvedAt(access)),
    endAccess: async () => { try { (await bank()).asked.push('end'); return true } catch { return false } },
  }
}
