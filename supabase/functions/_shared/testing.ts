import type { Connection, FedAccount, Holder, Member, Rows, SourceRows, Store } from './store.ts'
import type { Deps } from './deps.ts'
import type { Provider } from './providers/types.ts'
import { finishSignIn, holdReturn, type ConnectResult } from './connect.ts'

/** The store's rules in memory, for tests. The database's own are proved in supabase/tests/account_connections.test.sql. */
export const ada: Member = { userId: 'user-ada', householdId: 'household', membershipId: 'membership-ada' }
export const ben: Member = { userId: 'user-ben', householdId: 'household', membershipId: 'membership-ben' }

type Made = {
  id: string; membershipId: string; provider: string; state: Connection['state']; approvalEndsOn?: string; reachesBackTo?: string; lastGoodUpdateAt?: string
  stateHash?: string; stateExpiresAt?: string; held?: { code: string; ticketHash: string; expiresAt: string }; providerUserId?: string; tokens?: Connection['tokens']; version: number; webhookKey: string; webhooksDue: boolean
}
type Pot = { id: string; accountId: string; providerId: string; listId?: string; name: string; closed: boolean; spentFromDirectly: boolean; opening?: number; unexplained: number }
type Account = { id: string; connectionId: string; providerId: string; kind: FedAccount['kind']; joint: boolean; closed: boolean; missing?: { from: string; to: string }; readUpTo?: string }

export class MemoryStore implements Store {
  connections = new Map<string, Made>()
  members = new Set([ada.membershipId, ben.membershipId])
  stopped = false
  accounts: Account[] = []
  pots: Pot[] = []
  transactions = new Map<string, Rows['transactions'][number] & { accountId: string }>()
  moves = new Map<string, Rows['moves'][number] & { accountId: string }>()
  readings: (Rows['readings'][number] & { confirmedAt: string })[] = []
  updates: { id: string; connectionId: string; startedAt: string; outcome?: string; finishedAt?: string; reaches?: string; reread?: boolean; place?: unknown }[] = []
  locks = new Map<string, { until: number; holder?: string; wanted: boolean }>()
  /** One wait at a time for each connection, and when its messages last started a refresh. */
  waits = new Map<string, { holder?: string; until: number; started: number[] }>()
  /** Connections the daily run is about to end. */
  idle: string[] = []
  /** Runs before each write of rows, so a test can break one. */
  beforeRows?: () => void
  private made = 0
  private readonly now: () => Date
  constructor(now: () => Date) { this.now = now }

  private id(kind: string) { this.made += 1; return `${kind}-${this.made}` }
  private mayRun(id: string) {
    const made = this.connections.get(id)
    return !!made && made.state !== 'ended' && this.members.has(made.membershipId) && !this.stopped
  }
  private owns(member: Member, id: string) { return this.members.has(member.membershipId) && this.connections.get(id)?.membershipId === member.membershipId }
  private hold({ connectionId, holder }: Holder) {
    const lock = this.locks.get(connectionId)
    if (lock?.holder !== holder || lock.until <= this.now().getTime() || !this.mayRun(connectionId)) throw new Error('The refresh no longer holds this connection')
  }

  async beginConnection(member: Member, provider: string, stateHash: string, stateExpiresAt: string) {
    if (!this.members.has(member.membershipId)) return { refused: 'unavailable' as const }
    if (this.stopped) return { refused: 'stopped' as const }
    let made = [...this.connections.values()].find(row => row.membershipId === member.membershipId && row.provider === provider && row.state !== 'ended')
    if (made && made.state !== 'awaiting-approval') return { refused: 'already-connected' as const }
    if (!made) {
      made = { id: this.id('connection'), membershipId: member.membershipId, provider, state: 'awaiting-approval', version: 0, webhookKey: this.id('').slice(1).padStart(64, 'a'), webhooksDue: true }
      this.connections.set(made.id, made)
    }
    Object.assign(made, { stateHash, stateExpiresAt, held: undefined })
    return { connectionId: made.id }
  }
  async beginApprovalAgain(member: Member, connectionId: string, stateHash: string, stateExpiresAt: string) {
    if (!this.owns(member, connectionId)) return { refused: 'unavailable' as const }
    if (!this.mayRun(connectionId)) return { refused: 'stopped' as const }
    const made = this.connections.get(connectionId)!
    Object.assign(made, { stateHash, stateExpiresAt, held: undefined })
    return { connectionId, provider: made.provider }
  }
  async holdCode(stateHash: string, code: string | undefined, ticketHash: string, expiresAt: string) {
    const made = [...this.connections.values()].find(row => row.stateHash === stateHash)
    if (!made) return false
    const live = Date.parse(made.stateExpiresAt!) > this.now().getTime() && this.mayRun(made.id)
    delete made.stateHash
    if (!live || !code) return false
    made.held = { code, ticketHash, expiresAt }
    return true
  }
  async claimCode(member: Member, ticketHash: string) {
    const made = [...this.connections.values()].find(row => row.held?.ticketHash === ticketHash)
    if (!made) return undefined
    const { code, expiresAt } = made.held!
    delete made.held
    const live = Date.parse(expiresAt) > this.now().getTime() && this.mayRun(made.id) && this.owns(member, made.id)
    return live ? { connectionId: made.id, provider: made.provider, code } : undefined
  }
  async saveTokens(connectionId: string, providerUserId: string, tokens: Parameters<Store['saveTokens']>[2]) {
    const made = this.connections.get(connectionId)
    if (!made || !this.mayRun(connectionId) || made.providerUserId && made.providerUserId !== providerUserId) return false
    if ([...this.connections.values()].some(row => row.providerUserId === providerUserId && row.membershipId !== made.membershipId && row.state !== 'ended')) return false
    made.version += 1
    Object.assign(made, { providerUserId, tokens: { ...tokens, version: made.version }, state: 'awaiting-approval' })
    return true
  }
  async renewTokens(connectionId: string, version: number, tokens: Parameters<Store['renewTokens']>[2]) {
    const made = this.connections.get(connectionId)
    if (!made?.tokens || made.state === 'ended' || made.version !== version) return false
    made.version += 1
    made.tokens = { ...tokens, version: made.version }
    return true
  }
  async readConnection(connectionId: string) {
    const made = this.connections.get(connectionId)
    if (!made) return undefined
    const latest = this.updates.filter(row => row.connectionId === connectionId).at(-1)
    const mayRun = this.mayRun(connectionId)
    return {
      connectionId, provider: made.provider, state: made.state, mayRun, lastGoodUpdateAt: made.lastGoodUpdateAt, tokens: mayRun ? made.tokens : undefined,
      ...latest ? { latest: { id: latest.id, outcome: latest.outcome, finishedAt: latest.finishedAt, place: latest.place } } : {},
    } as Connection
  }
  async setState(connectionId: string, state: Connection['state'], { approvalEndsOn, onlyFrom }: { approvalEndsOn?: string; onlyFrom?: Connection['state'] } = {}) {
    const made = this.connections.get(connectionId)
    if (made && made.state !== 'ended' && (!onlyFrom || made.state === onlyFrom)) Object.assign(made, { state }, approvalEndsOn ? { approvalEndsOn } : {})
  }

  async takeLock({ connectionId, holder }: Holder, seconds: number) {
    const lock = this.locks.get(connectionId)
    if (lock && lock.until > this.now().getTime()) { lock.wanted = true; return false }
    this.locks.set(connectionId, { until: this.now().getTime() + seconds * 1_000, holder, wanted: false })
    return true
  }
  async renewLock({ connectionId, holder }: Holder, seconds: number) {
    const lock = this.locks.get(connectionId)
    if (lock?.holder !== holder || lock.until <= this.now().getTime()) return false
    lock.until = this.now().getTime() + seconds * 1_000
    return true
  }
  async releaseLock({ connectionId, holder }: Holder) {
    const lock = this.locks.get(connectionId)
    if (lock?.holder !== holder) return false
    this.locks.set(connectionId, { until: 0, wanted: false })
    return lock.wanted
  }

  async startUpdate(held: Holder) {
    this.hold(held)
    const id = this.id('update')
    this.updates.push({ id, connectionId: held.connectionId, startedAt: this.now().toISOString() })
    return id
  }
  async savePlace(updateId: string, place: unknown) { this.updates.find(row => row.id === updateId)!.place = structuredClone(place) }
  async finishUpdate(updateId: string, outcome: Parameters<Store['finishUpdate']>[1], reaches: string | undefined, reread: boolean) {
    const row = this.updates.find(update => update.id === updateId)!
    if (row.finishedAt) return
    Object.assign(row, { outcome, reaches, reread, finishedAt: this.now().toISOString() })
    if (outcome !== 'good') return
    delete row.place
    const made = this.connections.get(row.connectionId)!
    made.lastGoodUpdateAt = row.startedAt
    if (reaches && (!made.reachesBackTo || reaches < made.reachesBackTo)) made.reachesBackTo = reaches
    if (made.state === 'catching-up' || made.state === 'failed') made.state = 'active'
  }

  async saveSources(held: Holder, listed: SourceRows[]) {
    this.hold(held)
    const fed = this.accounts.filter(row => row.connectionId === held.connectionId)
    if (fed.length && !listed.some(row => fed.some(known => known.providerId === row.providerId))) return { refused: 'other-accounts' as const }
    for (const row of listed) {
      let account = fed.find(known => known.providerId === row.providerId)
      if (!account) this.accounts.push(account = { id: this.id('account'), connectionId: held.connectionId, providerId: row.providerId, kind: row.kind, joint: row.joint, closed: row.closed })
      account.closed = row.closed
      for (const given of row.pots ?? []) {
        const pot = this.pot(account.id, given.providerId)
        if (pot.spentFromDirectly && !given.spentFromDirectly) delete pot.opening
        Object.assign(pot, { name: given.name, closed: given.closed, spentFromDirectly: given.spentFromDirectly })
      }
      if (row.pots) for (const pot of this.pots) if (pot.accountId === account.id && !row.pots.some(given => given.providerId === pot.providerId)) pot.closed = true
    }
    for (const account of fed) if (!listed.some(row => row.providerId === account.providerId)) account.closed = true
    return { accounts: await this.fedAccounts(held.connectionId) }
  }
  private pot(accountId: string, providerId: string) {
    let pot = this.pots.find(row => row.accountId === accountId && row.providerId === providerId)
    if (!pot) this.pots.push(pot = { id: this.id('pot'), accountId, providerId, name: '', closed: true, spentFromDirectly: false, unexplained: 0 })
    return pot
  }
  async fedAccounts(connectionId: string): Promise<FedAccount[]> {
    return this.accounts.filter(row => row.connectionId === connectionId).map(row => ({
      sourceAccountId: row.id, providerId: row.providerId, kind: row.kind, currency: 'GBP', joint: row.joint, closed: row.closed, missing: row.missing, readUpTo: row.readUpTo,
      pots: this.pots.filter(pot => pot.accountId === row.id).map(pot => ({ sourcePotId: pot.id, providerId: pot.providerId, listId: pot.listId, closed: pot.closed, spentFromDirectly: pot.spentFromDirectly })),
    }))
  }
  async saveRows(held: Holder, accountId: string, rows: Rows) {
    this.hold(held)
    this.beforeRows?.()
    for (const list of rows.potLists) this.pot(accountId, list.potProviderId).listId = list.listId
    for (const row of rows.transactions) this.transactions.set(row.providerId, { ...row, accountId })
    for (const row of rows.moves) { this.pot(accountId, row.potProviderId); this.moves.set(row.providerId, { ...row, accountId }) }
    for (const row of rows.readings) {
      const latest = this.readings.filter(known => known.of.providerId === row.of.providerId).at(-1)
      if (latest?.pence === row.pence) latest.confirmedAt = row.trueAt
      else this.readings.push({ ...row, confirmedAt: row.trueAt })
    }
    const account = this.accounts.find(row => row.id === accountId)!
    if (rows.readUpTo && (!account.readUpTo || rows.readUpTo > account.readUpTo)) account.readUpTo = rows.readUpTo
    for (const row of rows.transactions) if (row.declined) this.moves.delete(row.providerId)
    if ('missing' in rows) this.accounts.find(row => row.id === accountId)!.missing = rows.missing ?? undefined
  }
  async potDifferences(_: Holder, accountId: string) {
    return this.pots.filter(pot => pot.accountId === accountId && !pot.closed && !pot.spentFromDirectly).map(pot => {
      const moved = [...this.moves.values()].filter(move => move.potProviderId === pot.providerId).reduce((sum, move) => sum + move.pence, 0)
      const reading = this.readings.filter(row => row.of.providerId === pot.providerId).at(-1)?.pence ?? 0
      pot.opening ??= reading - moved
      return { sourcePotId: pot.id, differencePence: reading - moved - pot.opening, recordedPence: pot.unexplained }
    })
  }
  async recordUnexplained(held: Holder, potId: string, pence: number) { this.hold(held); this.pots.find(pot => pot.id === potId)!.unexplained = pence }

  async connectionsToRefresh(member: Member) {
    if (!this.members.has(member.membershipId)) return undefined
    return [...this.connections.values()].filter(row => this.mayRun(row.id) && (row.membershipId === member.membershipId || this.accounts.some(account => account.connectionId === row.id && account.joint))).map(row => row.id)
  }
  async connectionsDue() { return [...this.connections.keys()].filter(id => this.mayRun(id)) }
  async connectionForWebhook(key: string) { return [...this.connections.values()].find(row => row.webhookKey === key)?.id }
  async ownsConnection(member: Member, connectionId: string) { return this.owns(member, connectionId) }
  async stopSync(member: Member) { if (!this.members.has(member.membershipId)) return false; this.stopped = true; return true }
  async resumeSync(member: Member) { if (!this.members.has(member.membershipId)) return false; this.stopped = false; return true }
  async endConnection(member: Member, connectionId: string) {
    if (!this.owns(member, connectionId)) return undefined
    const made = this.connections.get(connectionId)!
    const ended = { provider: made.provider, access: made.tokens?.access }
    delete made.tokens
    delete made.held
    made.version += 1
    made.state = 'ended'
    return ended
  }
  async deleteData(member: Member, connectionId: string) {
    if (!this.owns(member, connectionId) || this.connections.get(connectionId)!.state !== 'ended') return false
    const gone = new Set(this.accounts.filter(row => row.connectionId === connectionId).map(row => row.id))
    for (const [id, row] of this.transactions) if (gone.has(row.accountId)) this.transactions.delete(id)
    for (const [id, row] of this.moves) if (gone.has(row.accountId)) this.moves.delete(id)
    this.accounts = this.accounts.filter(row => !gone.has(row.id))
    return true
  }
  async waitForMessages({ connectionId, holder }: Holder, atLeastMs: number) {
    const now = this.now().getTime()
    const wait = this.waits.get(connectionId) ?? { until: 0, started: [] }
    if (wait.until > now || !this.mayRun(connectionId)) return undefined
    const started = wait.started.filter(at => at > now - 3_600_000)
    const startsAt = Math.max(now + atLeastMs, (started.at(-1) ?? 0) + (started.length < 30 ? 5_000 : 60_000))
    this.waits.set(connectionId, { holder, until: startsAt + 30_000, started })
    return startsAt - now
  }
  async endMessageWait({ connectionId, holder }: Holder) {
    const wait = this.waits.get(connectionId)
    if (!wait || wait.holder !== holder) return false
    this.waits.set(connectionId, { until: 0, started: [...wait.started, this.now().getTime()] })
    return true
  }
  async readWebhooks(connectionId: string) {
    const made = this.connections.get(connectionId)
    return made && { key: made.webhookKey, due: made.webhooksDue }
  }
  async setWebhooksDue(connectionId: string, due: boolean) { this.connections.get(connectionId)!.webhooksDue = due }
  async idleConnections() { return this.idle }
  async endIdle() {
    for (const id of this.idle) { const made = this.connections.get(id)!; delete made.tokens; made.state = 'ended' }
    return this.idle.splice(0).length
  }
}

/** Comes back from the provider and finishes, as the browser does for whoever is signed in to North. */
export async function comeBack(deps: Deps, member: Member, asked: ConnectResult, code = 'code-ada') {
  const ticket = await holdReturn(deps, { state: 'address' in asked ? new URL(asked.address).searchParams.get('state')! : undefined, code })
  return ticket ? finishSignIn(deps, member, ticket) : { refused: 'unavailable' as const }
}

/** Where the functions answer in tests. */
export const WEBHOOKS = 'https://functions.example/accounts-open/webhook/'

export type TestClock = { at: number; now: () => Date }
export const testClock = (start: string): TestClock => { const clock: TestClock = { at: Date.parse(start), now: () => new Date(clock.at) }; return clock }

/** Everything a function is given, with time that only moves when something waits. */
export function testDeps(provider: Provider, clock: TestClock, name = 'made-up') {
  const store = new MemoryStore(clock.now)
  const logged: string[] = []
  const chained: Parameters<Deps['startNext']>[0][] = []
  let made = 0
  const deps: Deps = {
    store, now: clock.now, provider: asked => asked === name ? provider : undefined,
    random: () => { made += 1; return `random-${made}` },
    webhookAddress: key => `${WEBHOOKS}${key}`,
    sleep: async ms => { clock.at += ms },
    log: (event, outcome) => { logged.push(`${event} ${outcome}`) },
    startNext: async step => { chained.push(step) },
  }
  return { deps, store, logged, chained }
}
