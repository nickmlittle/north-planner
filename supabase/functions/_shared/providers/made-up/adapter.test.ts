import { describe, expect, it } from 'vitest'
import { keptBank, madeUpBank, madeUpProvider } from './adapter.ts'

const now = () => new Date('2026-12-17T09:12:00Z')
const access = 'made-up 2026-12-17T09:00:00.000Z'
const ADDRESS = 'http://bank.example/bank.json'

/** What a rehearsal keeps, and the provider reading it. */
function kept(reply?: () => Response | Promise<Response>) {
  const { accounts, pots, rows } = madeUpBank(now()), asked: string[] = []
  const held: Record<string, unknown> & { rows: typeof rows } = { accounts, pots, rows }
  const bank = keptBank(async address => { asked.push(String(address)); return reply ? reply() : Response.json(held) }, ADDRESS)
  const provider = madeUpProvider({ returnAddress: 'http://north.example/return', now, bank }), adapter = provider.adapter(access)
  const joint = async () => (await adapter.accounts()).find(row => row.joint)!
  const holds = async (id: string) => { const account = await joint(); return (await adapter.balances(account, await adapter.pots(account))).find(row => row.of.providerId === id)!.pence }
  return { held, asked, provider, adapter, joint, holds }
}

describe('a made-up bank kept somewhere else', () => {
  it('shows a move made since the last look, in the list and in the balance', async () => {
    const { held, asked, adapter, holds } = kept()
    const before = await holds('made-up-meals')
    held.rows.push({ id: 'new', accountId: 'made-up-joint', at: '2026-12-17T09:10:00Z', pence: 1_500, description: 'made-up-meals', move: { potId: 'made-up-meals', label: 'person' } })
    expect(await holds('made-up-meals')).toBe(before + 1_500)
    const read = await adapter.transactions('made-up-joint', '2026-12-17T00:00:00Z', '2026-12-18T00:00:00Z')
    expect('moves' in read && read.moves.map(row => [row.providerId, row.pence])).toEqual([['new', 1_500]])
    expect(new Set(asked)).toEqual(new Set([ADDRESS]))
  })

  it('goes on refusing for as long as it is told to', async () => {
    const { held, adapter } = kept()
    held.refuse = [{ what: 'accounts', reason: 'approve-again' }]
    for (let time = 0; time < 2; time += 1) await expect(adapter.accounts()).rejects.toMatchObject({ reason: 'approve-again' })
    delete held.refuse
    expect(await adapter.accounts()).toHaveLength(3)
  })

  it.each([
    ['isn’t there', () => Promise.reject(new TypeError('refused'))],
    ['answers with an error', () => new Response('', { status: 500 })],
    ['answers with something else', () => new Response('<p>')],
  ])('is a bank that can’t be reached when it %s', async (_, reply) => {
    const { adapter, provider } = kept(reply)
    await expect(adapter.accounts()).rejects.toMatchObject({ reason: 'failed' })
    expect(await adapter.transactions('made-up-joint', '2026-12-17T00:00:00Z', '2026-12-18T00:00:00Z')).toEqual({ refused: 'failed' })
    expect(await adapter.renew({ access, expiresAt: '2026-12-18T00:00:00Z' })).toEqual({ refused: 'failed' })
    expect(await provider.endAccess(access)).toBe(false)
  })
})
