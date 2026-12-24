import { describe, expect, it } from 'vitest'
import type { PotCall } from '../mover.ts'
import { madeUpBank } from './adapter.ts'
import { keptMover, takeMove, type MovingBank } from './mover.ts'

const NOW = '2027-03-10T09:00:00.000Z'
const call: PotCall = { direction: 'withdraw', potProviderId: 'made-up-trip', accountProviderId: 'made-up-current', pence: 100, key: 'north-0b9d1a52-3c4e-4f60-8a7b-112233445566-1' }
const setup = (more: Partial<MovingBank> = {}) => {
  const bank: MovingBank = { ...madeUpBank(new Date(NOW)), ...more }
  return { bank, made: () => bank.rows.filter(row => row.move?.key).map(row => row.pence), take: (change: Partial<PotCall> = {}) => takeMove(bank, { ...call, ...change }, NOW) }
}

describe('the made-up bank', () => {
  it('makes one move for a key, however often it’s sent', () => {
    const { made, take } = setup()
    expect([take(), take(), made()]).toEqual(['accepted', 'accepted', [-100]])
  })

  it('refuses too much, a protected pot and another account’s', () => {
    const { made, take } = setup({ protected: ['made-up-coffee'] })
    expect(take({ pence: 99_999_999 })).toBe('refused')
    expect(take({ direction: 'deposit', pence: 999_999_999 })).toBe('refused')
    expect(take({ potProviderId: 'made-up-coffee' })).toBe('refused')
    expect(take({ accountProviderId: 'made-up-joint' })).toBe('refused')
    expect(made()).toEqual([])
  })

  it('answers as it was told to, once each', () => {
    const { made, take } = setup({ next: ['no-answer', 'refused', 'lost'] })
    expect([take(), take(), made()]).toEqual(['no-answer', 'refused', []])
    expect([take(), made(), take(), made()]).toEqual(['no-answer', [-100], 'accepted', [-100]])
  })

  it('is asked at its address, and anything unclear is no answer', async () => {
    const asked: string[] = []
    const mover = (answer: () => Response) => keptMover(async (address, init) => { asked.push(`${init.method} ${address}`); return answer() }, 'http://bank.example/')
    expect(await mover(() => Response.json({ answer: 'accepted' }))(call)).toBe('accepted')
    expect(asked).toEqual(['POST http://bank.example/move'])
    for (const answer of [() => Response.json({ answer: 'yes' }), () => new Response('x'), () => { throw new Error('gone') }]) expect(await mover(answer)(call)).toBe('no-answer')
  })
})
