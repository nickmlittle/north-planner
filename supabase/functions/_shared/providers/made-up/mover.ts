import type { Mover, PotAnswer, PotCall } from '../mover.ts'
import type { MadeUpBank } from './adapter.ts'

/**
 * What the made-up bank does with the next moves, in order. `lost`: it happens and the answer never comes.
 * `no-answer`: it doesn't happen, and nothing says so.
 */
export type NextAnswer = 'accepted' | 'refused' | 'turned-away' | 'no-answer' | 'lost'
export type MovingBank = Pick<MadeUpBank, 'pots' | 'rows'> & {
  next?: NextAnswer[]
  /** Pots with added security, which can only be taken from in the bank's own app. */
  protected?: string[]
}

const held = (bank: MovingBank, { direction, potProviderId, accountProviderId }: PotCall) => bank.rows.reduce((sum, row) => {
  if (row.declined) return sum
  if (direction === 'withdraw') return row.move?.potId === potProviderId || row.spentFrom === potProviderId ? sum + row.pence : sum
  return row.accountId !== accountProviderId || row.spentFrom ? sum : sum + (row.move ? -row.pence : row.pence)
}, 0)

/** The bank's side. The same key twice is one move. */
export function takeMove(bank: MovingBank, call: PotCall, at: string, by?: string): PotAnswer {
  const next = bank.next?.shift() ?? 'accepted'
  if (next !== 'accepted' && next !== 'lost') return next
  if (!bank.rows.some(row => row.move?.key === call.key)) {
    const pot = bank.pots.find(row => row.id === call.potProviderId && row.accountId === call.accountProviderId && !row.closed)
    if (!pot || (call.direction === 'withdraw' && bank.protected?.includes(pot.id)) || held(bank, call) < call.pence) return 'refused'
    bank.rows.push({ id: `made-${call.key}`, accountId: pot.accountId, at, pence: call.direction === 'deposit' ? call.pence : -call.pence, description: pot.id, ...by ? { by } : {}, move: { potId: pot.id, label: 'person', key: call.key } })
  }
  return next === 'lost' ? 'no-answer' : 'accepted'
}

const ANSWERS: readonly PotAnswer[] = ['accepted', 'refused', 'turned-away', 'no-answer']

/** Asks a bank kept at an address, as the reading side does. */
export function keptMover(ask: (address: string, init: RequestInit) => Promise<Response>, address: string): Mover {
  return async call => {
    try {
      const response = await ask(new URL('move', address).href, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(call) })
      const { answer } = await response.json() as { answer?: unknown }
      return ANSWERS.find(known => known === answer) ?? 'no-answer'
    } catch { return 'no-answer' }
  }
}
