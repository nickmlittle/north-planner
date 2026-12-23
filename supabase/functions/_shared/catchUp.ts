import { watchForApproval } from './connect.ts'
import { LOCK_SECONDS, faultCode, type Deps, type Step } from './deps.ts'
import { ProviderRefused, RECENT_DAYS, addDaysTo, type Refusal } from './providers/types.ts'
import { OVERLAP_DAYS, backingOff, currentAccess, earlier, refreshConnection, renewAccess, tomorrow, updateOnce, type RefreshResult } from './refresh.ts'
import type { Connection, Holder, Outcome } from './store.ts'

const WATCH_MS = 10 * 60_000
/** "89 days ago" moves on between two requests. Half a day of that is still well inside what a bank gives at any time. */
const STILL_RECENT_MS = 12 * 3_600_000
/** Far more than years of history need. It stops a chain of requests that would otherwise never end. */
const MOST_BATCHES = 300

/** Where catching up has got to, kept with its update so any later request can carry on. An account with no `from` is done. */
type Place = { startedAt: string; reaches: string; accounts: { sourceAccountId: string; from?: string }[]; batches: number }

/**
 * One request's share of what follows a sign-in: waiting for approval, then one batch at a time of what was missed. A
 * worker may not live long, so each request does a little and starts the next, all under one lock.
 */
export async function carryOn(deps: Deps, step: Step): Promise<'busy' | 'done'> {
  const held = { connectionId: step.connectionId, holder: step.holder ?? deps.random() }
  // A lock that lapsed between two requests is taken again, unless someone else has it by now.
  if (!(step.holder && await deps.store.renewLock(held, LOCK_SECONDS)) && !await deps.store.takeLock(held, LOCK_SECONDS)) return 'busy'
  const until = step.until ?? new Date(deps.now().getTime() + WATCH_MS).toISOString()
  const connection = await deps.store.readConnection(step.connectionId)
  const more = connection?.state === 'catching-up'
    ? await catchUp(deps, held, connection).catch((error: unknown) => { deps.log('fault', faultCode(error)); return false })
    : ['more', 'approved'].includes(await watchForApproval(deps, held, until))
  if (more) await deps.startNext({ ...held, until })
  else if (await deps.store.releaseLock(held)) await refreshConnection(deps, step.connectionId)
  return 'done'
}

/** Refreshes a connection, or carries on with one whose sign-in or catching up was left part-way. */
export async function prompt(deps: Deps, connectionId: string): Promise<RefreshResult> {
  const result = await refreshConnection(deps, connectionId)
  // One look is enough here. The screen asks for the longer wait.
  if (result !== 'waiting') return result
  return await carryOn(deps, { connectionId, until: deps.now().toISOString() }) === 'busy' ? 'busy' : 'waiting'
}

/** One batch. True when there is more to do. */
async function catchUp(deps: Deps, held: Holder, connection: Connection): Promise<boolean> {
  const provider = deps.provider(connection.provider)
  if (!connection.tokens || !provider || backingOff(deps, connection)) return false
  const { updateId, place } = await findPlace(deps, held, connection)
  const next = place.accounts.filter(row => row.from).sort((a, b) => Date.parse(a.from!) - Date.parse(b.from!))[0]
  if (!next) {
    // Everything missed is stored. An ordinary update reads the last days again and the balances, and makes it active.
    await updateOnce(deps, held, { updateId, since: addDaysTo(place.startedAt, -OVERLAP_DAYS), reaches: place.reaches })
    return false
  }

  if (place.batches > MOST_BATCHES) {
    await deps.store.finishUpdate(updateId, 'failed', undefined, false)
    deps.log('catch-up', 'too-many')
    return false
  }

  const fed = (await deps.store.fedAccounts(held.connectionId)).find(row => row.sourceAccountId === next.sourceAccountId)
  const from = next.from!
  const recent = addDaysTo(deps.now().toISOString(), -RECENT_DAYS)
  // The part only a fresh approval opens is asked for by itself, and comes first because its time is short.
  const old = Date.parse(from) < Date.parse(recent) - STILL_RECENT_MS
  const before = old ? recent : tomorrow(deps)
  const batch = fed ? await askTwice(async renew => provider.adapter(await (renew ? renewAccess : currentAccess)(deps, provider, connection)).transactions(fed.providerId, from, before)) : undefined
  const save = (rows: { missing?: { from: string; to: string } | null }) =>
    deps.store.saveRows(held, next.sourceAccountId, { transactions: [], moves: [], potLists: [], readings: [], ...rows })

  if (!fed || !batch) delete next.from
  else if ('refused' in batch) {
    if (batch.refused === 'approve-again' && old) {
      await save({ missing: { from: earlier(from, fed.missing?.from), to: recent } })
      next.from = recent
      place.reaches = recent
    } else {
      const outcome: Outcome = batch.refused === 'limited' ? 'limited' : batch.refused === 'failed' || batch.refused === 'signed-out' ? 'failed' : 'approve-again'
      if (outcome === 'approve-again') await deps.store.setState(held.connectionId, 'needs-approval')
      await deps.store.savePlace(updateId, place)
      await deps.store.finishUpdate(updateId, outcome, undefined, false)
      deps.log('catch-up', outcome)
      return false
    }
  } else {
    const read = { transactions: batch.transactions, moves: batch.moves, potLists: batch.potLists, readings: [] }
    const filled = old && !batch.next && fed.missing
    await deps.store.saveRows(held, next.sourceAccountId, { ...read, ...filled ? { missing: null } : {} })
    if (batch.next && Date.parse(batch.next) > Date.parse(from)) next.from = batch.next
    else if (old) next.from = before
    else delete next.from
  }
  await deps.store.savePlace(updateId, place)
  return true
}

/** The place an earlier request reached, or a new one from what each account last had. */
async function findPlace(deps: Deps, held: Holder, connection: Connection): Promise<{ updateId: string; place: Place }> {
  const latest = connection.latest
  const known = latest?.outcome === 'good' ? undefined : latest?.place as Place | undefined
  const unfinished = latest && !latest.outcome ? latest.id : undefined
  if (known && unfinished) return { updateId: unfinished, place: { ...known, batches: known.batches + 1 } }
  const now = deps.now().toISOString()
  const since = connection.lastGoodUpdateAt ? addDaysTo(connection.lastGoodUpdateAt, -OVERLAP_DAYS) : addDaysTo(now, -RECENT_DAYS)
  const accounts = await deps.store.fedAccounts(held.connectionId)
  const place = known ? { ...known, batches: 0 } : {
    startedAt: now, batches: 0, reaches: since,
    // An earlier gap is asked for again at each approval, because that is the only time it can be filled.
    accounts: accounts.filter(row => !row.closed && row.kind === 'current').map(row => ({ sourceAccountId: row.sourceAccountId, from: earlier(since, row.missing?.from) })),
  }
  const updateId = unfinished ?? await deps.store.startUpdate(held)
  await deps.store.savePlace(updateId, place)
  return { updateId, place }
}

type Batch = Awaited<ReturnType<ReturnType<NonNullable<ReturnType<Deps['provider']>>['adapter']>['transactions']>>

/** A refusal that may pass is tried once more, with renewed access if that is what was refused. */
async function askTwice(ask: (renew: boolean) => Promise<Batch>): Promise<Batch> {
  const asked = (renew: boolean) => ask(renew).catch((error: unknown): { refused: Refusal } => {
    if (error instanceof ProviderRefused) return { refused: error.reason }
    throw error
  })
  const first = await asked(false)
  return 'refused' in first && (first.refused === 'failed' || first.refused === 'signed-out') ? asked(first.refused === 'signed-out') : first
}
