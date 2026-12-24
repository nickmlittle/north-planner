import { prompt } from './catchUp.ts'
import { LOCK_SECONDS, faultCode, type Deps } from './deps.ts'
import type { Mover, Movers } from './providers/mover.ts'
import { ProviderRefused, addDaysTo, type ProviderAdapter } from './providers/types.ts'
import { readList } from './readList.ts'
import { tomorrow } from './refresh.ts'
import { currentAccess } from './renew.ts'
import type { Holder } from './store.ts'
import type { Half, Job, Reason, Shown, TransferStore } from './transferStore.ts'

export type TransferDeps = Deps & { transfers: TransferStore; mover: Movers }

/** No new move is begun after this. One request may live 150 seconds, and a slow move and its check still have to fit. */
const LONGEST_MS = 60_000
/** A refresh holds the connection for a few seconds. */
const LOCK_TRIES = 30
/** What the bank said longer ago than this may no longer be so. It answers in under a second. */
const SLOWEST_READ_MS = 5_000
/** How long to let the bank's record catch up before each look at it. */
const LOOK_AFTER_MS = [1_000, 6_000, 15_000]

/** `halt`: nothing after it in the list is sent. */
type Ended = { reason?: Reason; halt?: boolean }
type Bank = { adapter: ProviderAdapter; move: Mover }

/** Makes the moves someone has just pressed for, in the order they were listed. Only their own request calls this. */
export async function makeMoves(deps: TransferDeps, jobs: Job[]): Promise<void> {
  const connections = [...new Set(jobs.map(job => job.connectionId))]
  const asked = new Set<string>()
  let halted: Reason | undefined
  // One connection after another, so a stop in one list is a stop in all of it.
  for (const connectionId of connections) halted = await moveThrough(deps, connectionId, jobs.filter(job => job.connectionId === connectionId), halted, asked)
  for (const connectionId of await confirm(deps, jobs)) asked.delete(connectionId)
  for (const connectionId of asked) await prompt(deps, connectionId)
}

/**
 * Holds the connection as a refresh does, so its access isn't renewed under a move and two lists never run at once. Whatever
 * goes wrong, every move is told that nothing more will be sent for it.
 */
async function moveThrough(deps: TransferDeps, connectionId: string, jobs: Job[], halted: Reason | undefined, asked: Set<string>): Promise<Reason | undefined> {
  const held = { connectionId, holder: deps.random() }
  const until = deps.now().getTime() + LONGEST_MS
  const left = new Set(jobs)
  let reason = halted
  try {
    const bank = reason ?? await openBank(deps, held)
    for (const job of jobs) {
      if (typeof bank === 'string') reason = bank
      else if (!reason && deps.now().getTime() >= until) reason = 'not-reached'
      const ended: Ended = reason ? { reason } : await makeMove(deps, held, bank as Bank, job)
      await deps.transfers.endWork(job.id, ended.reason)
      left.delete(job)
      deps.log('transfer', ended.reason ?? 'sent')
      // Read in at once, or the next list would be drawn without it too, and stop for it again.
      if (ended.reason === 'changed') asked.add(job.feederId)
      if (ended.halt) reason = ended.reason === 'turned-off' || ended.reason === 'paused' || ended.reason === 'approve-again' ? ended.reason : 'not-reached'
    }
  } catch (error) {
    deps.log('fault', faultCode(error))
    reason = 'not-reached'
    for (const job of left) await deps.transfers.endWork(job.id, reason).catch((fault: unknown) => { deps.log('fault', faultCode(fault)) })
  }
  // A refresh asked for meanwhile was turned away, so it is made once this list is done.
  if (await deps.store.releaseLock(held).catch((error: unknown) => { deps.log('fault', faultCode(error)) })) asked.add(connectionId)
  return reason
}

const refusalReason = ({ reason }: ProviderRefused): Reason => reason === 'approve-again' || reason === 'not-approved' ? 'approve-again' : 'bank-unreachable'

/** The bank, with access that works, or why it can't be used. */
async function openBank(deps: TransferDeps, held: Holder): Promise<Bank | Reason> {
  for (let tries = 1; !await deps.transfers.tryLock(held, LOCK_SECONDS); tries += 1) {
    if (tries === LOCK_TRIES) return 'not-reached'
    await deps.sleep(1_000)
  }
  const connection = await deps.store.readConnection(held.connectionId)
  if (!connection?.mayRun) return 'turned-off'
  const provider = deps.provider(connection.provider), mover = deps.mover(connection.provider)
  if (!connection.tokens || connection.state !== 'active') return 'approve-again'
  if (!provider || !mover) return 'not-reached'
  try {
    const access = await currentAccess(deps, provider, connection)
    return { adapter: provider.adapter(access), move: mover(access) }
  } catch (error) {
    if (error instanceof ProviderRefused) return refusalReason(error)
    throw error
  }
}

async function makeMove(deps: TransferDeps, held: Holder, bank: Bank, job: Job): Promise<Ended> {
  for (const [index, half] of job.halves.entries()) {
    // Once money has left the first pot, whatever stops the second is for someone to look at before anything else is sent.
    const second = half.half === 2
    if (!await deps.store.renewLock(held, LOCK_SECONDS)) return { reason: 'not-reached', halt: true }
    let enough: boolean, shown: Shown[] = []
    try {
      enough = await hasEnough(bank.adapter, job, half)
      // Read last, so as little as possible can happen between it and the call.
      if (enough) shown = await listed(deps, bank.adapter, job, index ? half.potProviderId : undefined)
    } catch (error) {
      if (error instanceof ProviderRefused) return { reason: refusalReason(error), halt: true }
      throw error
    }
    if (!enough) return { reason: 'too-little-money', halt: second }
    const claimed = await deps.transfers.claim(held, job.id, half.half, shown)
    if ('refused' in claimed) return { reason: claimed.refused, halt: second || claimed.refused !== 'not-linked' }
    const answer = await bank.move({ direction: half.direction, potProviderId: half.potProviderId, accountProviderId: job.accountProviderId, pence: job.pence, key: claimed.key })
    await deps.transfers.noteAnswer(job.id, half.half, claimed.attempt, answer === 'turned-away' ? 'refused' : answer)
    if (answer === 'accepted') continue
    return answer === 'no-answer' ? { reason: 'no-answer', halt: true } : { reason: 'bank-refused', halt: second || answer === 'turned-away' }
  }
  return {}
}

/**
 * What the bank now lists on the account's pots. Someone may have moved the money by hand since the list was drawn, or put it
 * back in a pot this move doesn't touch. Half-way between two pots, only two things can still say no: a move on the pot it's going
 * to, and the money going back where it came from.
 */
async function listed(deps: TransferDeps, adapter: ProviderAdapter, job: Job, goingTo?: string): Promise<Shown[]> {
  const asked = deps.now().getTime()
  const list = await readList(adapter, job.accountProviderId, addDaysTo(deps.now().toISOString(), -1), tomorrow(deps), deps.now())
  if (list.refused || list.missing) throw new ProviderRefused(list.refused ?? 'failed')
  if (deps.now().getTime() - asked > SLOWEST_READ_MS) throw new ProviderRefused('failed')
  return list.moves.filter(move => !goingTo || move.potProviderId === goingTo || move.pence === job.pence)
}

/** Asked of the bank just before each half. */
async function hasEnough({ balances }: ProviderAdapter, job: Job, { direction, potProviderId }: Half): Promise<boolean> {
  const account = { providerId: job.accountProviderId, kind: 'current' as const, currency: 'GBP', joint: false, closed: false, ownerProviderIds: [] }
  const taking = direction === 'withdraw'
  const readings = await balances(account, taking ? [{ providerId: potProviderId, accountProviderId: job.accountProviderId, name: '', closed: false, spentFromDirectly: false }] : [])
  const of = (kind: 'account' | 'pot') => readings.find(row => row.of.kind === kind && row.currency === 'GBP')?.pence ?? 0
  if (!taking) return of('account') >= job.pence
  // Passing through a main balance that is overdrawn would leave too little to go on with.
  return of('pot') >= job.pence && (job.halves.length === 1 || of('account') >= 0)
}

/** The bank's yes isn't enough: a move is done once a refresh finds it in the bank's record. A later refresh does as well. Returns what it refreshed. */
async function confirm(deps: TransferDeps, jobs: Job[]): Promise<string[]> {
  const ids = jobs.map(job => job.id), feeders = [...new Set(jobs.map(job => job.feederId))]
  for (const [index, ms] of LOOK_AFTER_MS.entries()) {
    if (!await deps.transfers.waiting(ids)) return index ? feeders : []
    await deps.sleep(ms)
    for (const feederId of feeders) await prompt(deps, feederId)
  }
  if (await deps.transfers.waiting(ids)) deps.log('transfer', 'still-waiting')
  return feeders
}
