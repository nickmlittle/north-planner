import { MADE_UP_ADA, madeUpBank, madeUpProvider } from './providers/made-up/adapter.ts'
import { JOINT, NOW, answer, busyMonzo, moveToPot, pay } from './providers/monzo/fixtures.ts'
import { monzoProvider } from './providers/monzo/provider.ts'
import type { Provider } from './providers/types.ts'
import { ada, testClock, testDeps } from './testing.ts'
import { completeReturn, connect } from './connect.ts'
import { takeStep } from './messages.ts'
import { carryOn } from './catchUp.ts'

/** What the common tests can do to any bank. Every provider has to pass the same ones. */
export type CommonBank = {
  provider: Provider
  /** A pot that can only be moved into and out of. */
  potId: string
  /** The bank's own figure for that pot. */
  potPence(): number
  /** Moves money into that pot, and returns the move's ID. */
  move(pence: number, at: string): string
  /** Money added to that pot and never listed. */
  unlisted(pence: number): void
  hide(id: string, answers: number): void
  refuse(what: 'accounts' | 'transactions' | 'balances' | 'renew', reason: 'limited' | 'failed' | 'approve-again' | 'signed-out', times?: number): void
  dropPot(): void
  /** Leaves the pot's account out of the list of accounts, or puts it back. */
  away(gone: boolean): void
  /** Marks the pot's account closed. */
  close(): void
  /** Spends from the pot's account, and returns the payment's ID. */
  spend(pence: number, at: string): string
  /** The questions asked since last cleared, in order. */
  asked(): string[]
  forget(): void
  /** The earliest start asked for since last cleared. */
  oldestAsked(): string
  /** The person approves the next sign-in at this time. */
  approveAt(at: string): void
}

const STATUS = { limited: [429, 'too_many_requests'], failed: [500, 'internal'], 'approve-again': [401, 'unauthorized.bad_refresh_token'], 'signed-out': [401, 'unauthorized.bad_access_token'] } as const
const PATHS = { accounts: '/accounts', transactions: '/transactions', balances: '/balance', renew: '/oauth2/token' } as const

export function monzoCommon(now: () => Date, bank = busyMonzo()): CommonBank {
  const accounts = bank.accounts
  const answering = (access?: string) => { const ask = answer(bank, () => access ?? ''); return ((...sent: Parameters<typeof ask>) => { bank.now = now().toISOString(); return ask(...sent) }) as typeof ask }
  const pot = () => bank.pots.find(row => row.id === 'pot_bills')!
  return {
    provider: monzoProvider({ clientId: 'client-north', returnAddress: 'https://functions.example/return', now, callWith: answering }),
    potId: 'pot_bills', potPence: () => pot().balance,
    move: (pence, at) => moveToPot(bank, 'pot_bills', pence, at).id,
    unlisted: pence => { pot().balance += pence },
    hide: (id, answers) => { bank.hidden.set(id, answers) },
    refuse: (what, reason, times = 1) => { for (let left = times; left; left -= 1) bank.interrupt.push({ path: PATHS[what], status: STATUS[reason][0], code: STATUS[reason][1] }) },
    dropPot: () => { bank.pots = bank.pots.filter(row => row.id !== 'pot_bills') },
    away: gone => { bank.accounts = accounts.filter(row => !gone || row.id !== JOINT) },
    close: () => { bank.accounts = accounts.map(row => row.id === JOINT ? { ...row, closed: true } : row) },
    spend: (pence, at) => pay(bank, JOINT, -pence, at).id,
    asked: () => bank.calls.flatMap(call => call.path === '/oauth2/logout' ? ['end'] : call.query.account_id && call.query.account_id !== JOINT && call.path !== '/balance' ? [] : Object.entries(PATHS).filter(([, path]) => path === call.path).map(([what]) => what)),
    forget: () => { bank.calls.length = 0 },
    oldestAsked: () => bank.calls.flatMap(call => call.query.since ? [new Date(call.query.since).toISOString()] : []).sort()[0]!,
    approveAt: at => { Object.defineProperty(bank, 'approvedAt', { configurable: true, get: () => now().getTime() >= Date.parse(at) ? at : undefined }) },
  }
}

export function madeUpCommon(now: () => Date): CommonBank {
  const bank = madeUpBank(now())
  const accounts = bank.accounts
  let approvedAt: string | undefined
  const potId = 'made-up-home'
  let made = 0
  const provider = madeUpProvider({ returnAddress: 'https://functions.example/return', now, bank: () => bank })
  const past = () => bank.rows.filter(row => Date.parse(row.at) <= now().getTime() && row.move?.potId === potId)
  return {
    // Approval is moved by moving the time in the access: five seconds after signing in is when it is given.
    provider: { ...provider, adapter: access => provider.adapter(approvedAt ? `made-up ${new Date(Date.parse(approvedAt) - 5_000).toISOString()}` : access) },
    potId, potPence: () => past().reduce((sum, row) => sum + row.pence, bank.unlisted[potId] ?? 0),
    move: (pence, at) => { made += 1; const id = `extra-${made}`; bank.rows.push({ id, accountId: 'made-up-joint', at, pence, description: potId, by: MADE_UP_ADA, move: { potId, label: 'person' } }); return id },
    unlisted: pence => { bank.unlisted[potId] = (bank.unlisted[potId] ?? 0) + pence },
    hide: (id, answers) => { bank.hidden.set(id, answers) },
    refuse: (what, reason, times = 1) => { for (let left = times; left; left -= 1) bank.refuse.push({ what, reason }) },
    dropPot: () => { bank.pots = bank.pots.filter(row => row.id !== potId) },
    away: gone => { bank.accounts = accounts.filter(row => !gone || row.id !== 'made-up-joint') },
    close: () => { bank.accounts = accounts.map(row => row.id === 'made-up-joint' ? { ...row, closed: true } : row) },
    spend: (pence, at) => { made += 1; const id = `spent-${made}`; bank.rows.push({ id, accountId: 'made-up-joint', at, pence: -pence, description: 'Shop', by: MADE_UP_ADA }); return id },
    asked: () => bank.asked, forget: () => { bank.asked.length = 0; bank.since.length = 0 }, oldestAsked: () => bank.since.map(at => new Date(at).toISOString()).sort()[0]!,
    approveAt: at => { approvedAt = at },
  }
}

/** A connection that Ada has made and approved, and that has caught up. */
export async function connected(bankFor: (now: () => Date) => CommonBank) {
  const clock = testClock(NOW)
  const bank = bankFor(clock.now)
  const rest = testDeps(bank.provider, clock, 'bank')
  bank.approveAt(NOW)
  /** Runs the chain of requests to its end, as the server does. */
  const settle = async () => { while (rest.chained.length) await takeStep(rest.deps, rest.chained.shift()!) }
  const approve = async (address: { address: string } | { refused: string }) => {
    if ('refused' in address) throw new Error(address.refused)
    const code = bank.potId.startsWith('made-up') ? 'made-up' : 'code-ada'
    const { connectionId: id } = await completeReturn(rest.deps, { state: new URL(address.address).searchParams.get('state')!, code })
    if (!id) throw new Error('refused')
    await carryOn(rest.deps, { connectionId: id })
    return id
  }
  const id = await approve(await connect(rest.deps, ada, 'bank'))
  await settle()
  return { bank, clock, id, approve, settle, ...rest }
}

export const BANKS = [['Monzo', monzoCommon], ['the made-up provider', madeUpCommon]] as const
