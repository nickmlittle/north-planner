import { readSources } from './connect.ts'
import { LOCK_SECONDS, faultCode, type Deps } from './deps.ts'
import { ProviderRefused, RECENT_DAYS, addDaysTo, type BankTransaction, type Provider, type ProviderAdapter, type SourceAccount } from './providers/types.ts'
import { readList } from './readList.ts'
import type { Connection, FedAccount, Holder, Outcome, Rows } from './store.ts'

/** `waiting`: the person hasn't finished approving, or North is still catching up. */
export type RefreshResult = Outcome | 'busy' | 'stopped' | 'waiting'

const HOUR_MS = 3_600_000
/** Renewed with a day in hand, so the daily refresh always does it before the access lapses. */
const RENEW_WITHIN_MS = 25 * HOUR_MS
/** Read again each time, for anything the bank changed or listed late. */
export const OVERLAP_DAYS = 3
const BACK_OFF_MS = 5 * 60_000
/** A bank can send several messages about one thing. Whatever is left after this waits for the next prompt. */
const MOST_TURNS = 3

/** The provider said to slow down a moment ago. */
export const backingOff = (deps: Deps, { latest }: Connection) =>
  latest?.outcome === 'limited' && !!latest.finishedAt && deps.now().getTime() - Date.parse(latest.finishedAt) < BACK_OFF_MS

/** Refreshes one connection. Safe to call from anywhere, at any time, as often as anyone likes. */
export async function refreshConnection(deps: Deps, connectionId: string): Promise<RefreshResult> {
  const before = await deps.store.readConnection(connectionId)
  if (!before?.mayRun) return 'stopped'
  if (before.state === 'needs-approval') return 'approve-again'
  if (!before.tokens || before.state === 'awaiting-approval' || before.state === 'catching-up') return 'waiting'
  if (backingOff(deps, before)) return 'limited'
  const held = { connectionId, holder: deps.random() }
  let result: RefreshResult = 'busy'
  for (let turn = 0; turn < MOST_TURNS && await deps.store.takeLock(held, LOCK_SECONDS); turn += 1) {
    result = await updateOnce(deps, held)
    // Someone asked while this ran. What they wanted may have come too late for it, so it runs once more.
    if (!await deps.store.releaseLock(held) || result !== 'good') break
  }
  return result
}

/** An update that catching up has begun: where its transactions still have to be read from, and how far back it reaches. */
export type Begun = { updateId: string; since: string; reaches: string }

/** One update under a lock already held. It reads from 3 days before the last good one, unless catching up has begun it. */
export async function updateOnce(deps: Deps, held: Holder, begun?: Begun): Promise<Outcome | 'stopped'> {
  const connection = await deps.store.readConnection(held.connectionId)
  const provider = connection && deps.provider(connection.provider)
  if (!connection?.mayRun || !connection.tokens || !provider) return 'stopped'
  const updateId = begun?.updateId ?? await deps.store.startUpdate(held)
  let reread = false
  const finish = async (outcome: Outcome, reaches?: string) => {
    await deps.store.finishUpdate(updateId, outcome, reaches, reread)
    deps.log('refresh', outcome)
    return outcome
  }
  try {
    const { access, sources } = await openConnection(deps, provider, connection)
    const saved = await deps.store.saveSources(held, sources)
    if ('refused' in saved) {
      await deps.store.setState(held.connectionId, 'needs-approval')
      return await finish('approve-again')
    }
    const from = begun?.since ?? addDaysTo(connection.lastGoodUpdateAt ?? deps.now().toISOString(), connection.lastGoodUpdateAt ? -OVERLAP_DAYS : -RECENT_DAYS)
    let reaches = begun?.reaches ?? from
    let failed = false
    for (const account of saved.accounts) {
      const source = sources.find(row => row.providerId === account.providerId)
      if (account.closed || !source) continue
      try {
        const read = await readAccount(deps, held, provider.adapter(access), source, account, from)
        reread ||= read.reread
        if (!begun && read.reaches > reaches) reaches = read.reaches
      } catch (error) {
        // One account the bank can't answer for doesn't hold up another.
        if (!(error instanceof ProviderRefused) || error.reason !== 'failed') throw error
        failed = true
      }
    }
    return await finish(failed ? 'failed' : 'good', reaches)
  } catch (error) {
    const reason = error instanceof ProviderRefused ? error.reason : undefined
    if (!reason) deps.log('fault', faultCode(error))
    if (reason === 'approve-again' || reason === 'not-approved') {
      await deps.store.setState(held.connectionId, 'needs-approval')
      return await finish('approve-again')
    }
    return await finish(reason === 'limited' ? 'limited' : 'failed')
  }
}

const isDue = (deps: Deps, connection: Connection) => Date.parse(connection.tokens!.expiresAt) - deps.now().getTime() < RENEW_WITHIN_MS

/** The access to use, renewed first when it is due. */
export const currentAccess = async (deps: Deps, provider: Provider, connection: Connection) =>
  isDue(deps, connection) ? renewAccess(deps, provider, connection) : connection.tokens!.access

/** Access that works, and the accounts and pots it reaches. */
async function openConnection(deps: Deps, provider: Provider, connection: Connection) {
  const tokens = connection.tokens!
  const due = isDue(deps, connection)
  const access = due ? await renewAccess(deps, provider, connection) : tokens.access
  try {
    return { access, sources: await readSources(provider, access) }
  } catch (error) {
    if (due || !(error instanceof ProviderRefused) || error.reason !== 'signed-out') throw error
    const renewed = await renewAccess(deps, provider, connection)
    return { access: renewed, sources: await readSources(provider, renewed) }
  }
}

/** A refresh token works once, so the new pair is stored before anything else happens. */
export async function renewAccess(deps: Deps, provider: Provider, connection: Connection): Promise<string> {
  const { version, ...tokens } = connection.tokens!
  const renewed = await provider.adapter(tokens.access).renew(tokens)
  deps.log('renew', 'refused' in renewed ? renewed.refused : 'renewed')
  if ('refused' in renewed) throw new ProviderRefused(renewed.refused)
  if (!await deps.store.renewTokens(connection.connectionId, version, renewed)) {
    // Disconnected or approved afresh meanwhile. This pair belongs to neither, so it isn't left working.
    const now = await deps.store.readConnection(connection.connectionId)
    if (now?.state === 'ended') await provider.endAccess(renewed.access)
    throw new ProviderRefused('failed')
  }
  return renewed.access
}

type AccountRead = { reaches: string; reread: boolean }

async function readAccount(deps: Deps, held: Holder, adapter: ProviderAdapter, source: SourceAccount, account: FedAccount, since: string): Promise<AccountRead> {
  const read = (from: string) => readAndSave(deps, held, adapter, source, account, from)
  const reaches = await read(since)
  const unexplained = async () => {
    const rows = await deps.store.potDifferences(held, account.sourceAccountId)
    return rows.filter(row => row.differencePence !== row.recordedPence)
  }
  // An opening figure plus every stored move must equal the reading. If one doesn't, the bank is asked again, a little
  // way back and then as far as it goes. What still can't be explained is recorded, and not looked for until it changes.
  let left = await unexplained()
  const again = left.some(row => row.differencePence !== 0)
  for (const days of again ? [OVERLAP_DAYS, RECENT_DAYS] : []) {
    if (!left.some(row => row.differencePence !== 0)) break
    await read(addDaysTo(deps.now().toISOString(), -days))
    left = await unexplained()
  }
  for (const row of left) await deps.store.recordUnexplained(held, row.sourcePotId, row.differencePence)
  return { reaches, reread: again }
}

/** Reads the transactions, then the balances, and stores them together: a balance never misses a move already stored. */
async function readAndSave(deps: Deps, held: Holder, adapter: ProviderAdapter, source: SourceAccount, account: FedAccount, since: string): Promise<string> {
  await keepLock(deps, held)
  const rows: Rows = { transactions: [], moves: [], readings: [], potLists: [] }
  let reaches = since
  if (account.kind === 'current') {
    const list = await readList(adapter, account.providerId, since, tomorrow(deps), deps.now())
    if (list.refused) throw new ProviderRefused(list.refused)
    Object.assign(rows, { transactions: list.transactions, moves: list.moves, potLists: list.potLists })
    if (list.missing) {
      rows.missing = { from: earlier(list.missing.from, account.missing?.from), to: later(list.missing.to, account.missing?.to) }
      reaches = list.missing.to
    }
    rows.transactions.push(...await spentFromPots(deps, adapter, account, rows.potLists))
  }
  const pots = account.pots.map(pot => ({ providerId: pot.providerId, accountProviderId: account.providerId, name: '', closed: pot.closed, spentFromDirectly: pot.spentFromDirectly }))
  rows.readings = await adapter.balances(source, pots)
  await keepLock(deps, held)
  await deps.store.saveRows(held, account.sourceAccountId, rows)
  return reaches
}

/**
 * Spending straight from a pot is only in the pot's own list. It is read as far back as it goes each time, because
 * nothing else would show that some was missed. Balances don't rest on it, so it may fail without failing the update.
 */
async function spentFromPots(deps: Deps, adapter: ProviderAdapter, account: FedAccount, found: Rows['potLists']): Promise<BankTransaction[]> {
  const spent: BankTransaction[] = []
  for (const pot of account.pots) {
    const listId = found.find(row => row.potProviderId === pot.providerId)?.listId ?? pot.listId
    if (!pot.spentFromDirectly || pot.closed || !listId) continue
    const own = await readList(adapter, listId, addDaysTo(deps.now().toISOString(), -RECENT_DAYS), tomorrow(deps), deps.now())
    if (own.refused === 'limited' || own.refused === 'signed-out') throw new ProviderRefused(own.refused)
    if (own.refused) deps.log('refresh', 'pot-list-refused')
    spent.push(...own.transactions.map(row => ({ ...row, potProviderId: pot.providerId })))
  }
  return spent
}

async function keepLock(deps: Deps, held: Holder) {
  if (!await deps.store.renewLock(held, LOCK_SECONDS)) throw new Error('The lock was lost')
}

/** Past the end of today, so a bank whose clock is ahead of this one leaves nothing out. */
export const tomorrow = (deps: Deps) => addDaysTo(deps.now().toISOString(), 1)
export const earlier = (a: string, b?: string) => b && Date.parse(b) < Date.parse(a) ? b : a
const later = (a: string, b?: string) => b && Date.parse(b) > Date.parse(a) ? b : a
