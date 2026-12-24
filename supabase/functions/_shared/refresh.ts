import { readSources } from './connect.ts'
import { LOCK_SECONDS, faultCode, type Deps } from './deps.ts'
import { ProviderRefused, RECENT_DAYS, addDaysTo, type BankTransaction, type Provider, type ProviderAdapter, type SourceAccount } from './providers/types.ts'
import { readList } from './readList.ts'
import { isDue, renewAccess } from './renew.ts'
import type { Connection, FedAccount, Holder, Outcome, Rows } from './store.ts'
import { keepWebhooks } from './webhooks.ts'

/** `waiting`: the person hasn't finished approving, or North is still catching up. */
export type RefreshResult = Outcome | 'busy' | 'stopped' | 'waiting'

/** Read again each time, for anything the bank changed or listed late. */
export const OVERLAP_DAYS = 3
const BACK_OFF_MS = 5 * 60_000
/** Whoever is waiting for the answer gets it after this. A request of its own does whatever is still wanted. */
const MOST_TURNS = 3

/** How long North still leaves a provider alone after it said to slow down. */
export const backOffLeft = (deps: Deps, { latest }: Connection) =>
  latest?.outcome === 'limited' && latest.finishedAt ? Math.max(0, Date.parse(latest.finishedAt) + BACK_OFF_MS - deps.now().getTime()) : 0
export const backingOff = (deps: Deps, connection: Connection) => backOffLeft(deps, connection) > 0

/** Why it may not refresh now, if it may not. */
function notNow(deps: Deps, connection?: Connection): RefreshResult | undefined {
  if (!connection?.mayRun) return 'stopped'
  if (connection.state === 'needs-approval') return 'approve-again'
  if (!connection.tokens || connection.state === 'awaiting-approval' || connection.state === 'catching-up') return 'waiting'
  return backingOff(deps, connection) ? 'limited' : undefined
}

/** Refreshes one connection. Safe to call from anywhere, at any time, as often as anyone likes. */
export async function refreshConnection(deps: Deps, connectionId: string): Promise<RefreshResult> {
  const held = { connectionId, holder: deps.random() }
  let result: RefreshResult = 'busy'
  for (let turn = 1; ; turn += 1) {
    // Looked at afresh each time: the person may have signed in again while the last turn ran.
    const reason = notNow(deps, await deps.store.readConnection(connectionId))
    if (reason) return reason
    if (!await deps.store.takeLock(held, LOCK_SECONDS)) return result
    result = await updateOnce(deps, held)
    // Someone asked while this ran. What they wanted may have come too late for it, so it runs once more.
    if (!await deps.store.releaseLock(held)) return result
    if (turn === MOST_TURNS) {
      await deps.startNext({ connectionId, work: 'refresh' }).catch((error: unknown) => { deps.log('fault', faultCode(error)) })
      return result
    }
  }
}

/** An update that catching up has begun, and how far back that reaches. */
export type Begun = { updateId: string; reaches: string }

/** Where an account's transactions still have to be read from. Each has its own, because a bank can leave one out for a while. */
export const readFrom = (deps: Deps, { readUpTo }: FedAccount) => addDaysTo(readUpTo ?? deps.now().toISOString(), readUpTo ? -OVERLAP_DAYS : -RECENT_DAYS)

/** One update under a lock already held. */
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
  const needsApproval = () => deps.store.setState(held.connectionId, 'needs-approval', { onlyFrom: connection.state })
  try {
    const open = new Set((await deps.store.fedAccounts(held.connectionId)).filter(row => !row.closed).map(row => row.sourceAccountId))
    const { access, sources } = await openConnection(deps, provider, connection)
    const saved = await deps.store.saveSources(held, sources)
    if ('refused' in saved) {
      await needsApproval()
      return await finish('approve-again')
    }
    let reaches = begun?.reaches
    let failed = false
    for (const account of saved.accounts) {
      const source = sources.find(row => row.providerId === account.providerId)
      if (!source) continue
      if (account.closed) {
        if (open.has(account.sourceAccountId)) await readLast(deps, held, provider.adapter(access), account)
        continue
      }
      try {
        const read = await readAccount(deps, held, provider.adapter(access), source, account)
        reread ||= read.reread
        if (!begun && (!reaches || Date.parse(read.reaches) > Date.parse(reaches))) reaches = read.reaches
      } catch (error) {
        // One account the bank can't answer for doesn't hold up another.
        if (!(error instanceof ProviderRefused) || error.reason !== 'failed') throw error
        failed = true
      }
    }
    const outcome = await finish(failed ? 'failed' : 'good', reaches)
    if (outcome === 'good') await keepWebhooks(deps, held, provider.adapter(access), saved.accounts, !!begun || saved.accounts.some(row => !row.closed && !open.has(row.sourceAccountId)))
    return outcome
  } catch (error) {
    const reason = error instanceof ProviderRefused ? error.reason : undefined
    if (!reason) deps.log('fault', faultCode(error))
    if (reason === 'approve-again' || reason === 'not-approved') {
      await needsApproval()
      return await finish('approve-again')
    }
    return await finish(reason === 'limited' ? 'limited' : 'failed')
  }
}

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

type AccountRead = { reaches: string; reread: boolean }

async function readAccount(deps: Deps, held: Holder, adapter: ProviderAdapter, source: SourceAccount, account: FedAccount): Promise<AccountRead> {
  const read = (from: string) => readAndSave(deps, held, adapter, source, account, from)
  const reaches = await read(readFrom(deps, account))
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
  const rows: Rows = { transactions: [], moves: [], readings: [], potLists: [], readUpTo: deps.now().toISOString() }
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

/** What an account did before it closed. Its bank may no longer say, which holds nothing else up. */
async function readLast(deps: Deps, held: Holder, adapter: ProviderAdapter, account: FedAccount) {
  if (account.kind !== 'current') return
  await keepLock(deps, held)
  const readUpTo = deps.now().toISOString()
  const list = await readList(adapter, account.providerId, readFrom(deps, account), tomorrow(deps), deps.now())
  if (list.refused) return deps.log('refresh', 'closed-account-refused')
  await deps.store.saveRows(held, account.sourceAccountId, { transactions: list.transactions, moves: list.moves, potLists: list.potLists, readings: [], readUpTo, ...list.missing ? { missing: list.missing } : {} })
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
