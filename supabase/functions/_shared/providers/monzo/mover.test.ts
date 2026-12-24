import { describe, expect, it, vi } from 'vitest'
import type { PotCall } from '../mover.ts'
import { monzoCall } from './calls.ts'
import { monzoMover } from './mover.ts'

const KEY = 'north-0b9d1a52-3c4e-4f60-8a7b-112233445566-1'
const call: PotCall = { direction: 'deposit', potProviderId: 'pot_bills', accountProviderId: 'acc_joint', pence: 1_250, key: KEY }
const setup = (response: Response | Error = Response.json({ id: 'pot_bills', balance: 9_000 })) => {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => { if (response instanceof Error) throw response; return response.clone() })
  return { fetch, move: monzoMover({ fetch, access: 'made-up-access' }) }
}

describe('the two Monzo calls that move money', () => {
  it.each([['deposit', 'source_account_id'], ['withdraw', 'destination_account_id']] as const)('makes a %s with the key and nothing more', async (direction, field) => {
    const { fetch, move } = setup()
    expect(await move({ ...call, direction })).toBe('accepted')
    const [address, init] = fetch.mock.calls[0]!
    expect(address).toBe(`https://api.monzo.com/pots/pot_bills/${direction}`)
    expect(init).toMatchObject({ method: 'PUT', redirect: 'manual', headers: { authorization: 'Bearer made-up-access' } })
    expect(Object.fromEntries(new URLSearchParams(String(init!.body)))).toEqual({ [field]: 'acc_joint', amount: '1250', dedupe_id: KEY })
  })

  it.each<[string, Partial<Record<keyof PotCall, unknown>>]>([
    ['another call', { direction: 'pay' }], ['an inherited one', { direction: 'constructor' }], ['a path in the pot', { potProviderId: 'pot_x/../../feed' }], ['no pot', { potProviderId: '' }],
    ['a line after the pot', { potProviderId: 'pot_x\n' }], ['a person', { accountProviderId: 'user_ben' }], ['nothing', { pence: 0 }], ['less than nothing', { pence: -1 }], ['part of a penny', { pence: 1.5 }],
    ['no key', { key: '' }], ['a key with a colon', { key: `a:${KEY}` }], ['a key of another shape', { key: 'north-1' }],
  ])('refuses %s before anything is sent', async (_, wrong) => {
    const { fetch, move } = setup()
    await expect(move({ ...call, ...wrong } as PotCall)).rejects.toThrow('not a move North may make')
    expect(fetch).not.toHaveBeenCalled()
  })

  it.each([
    [400, 'bad_request.anything', 'refused'], [403, 'forbidden.anything', 'refused'], [404, 'not_found', 'refused'],
    [401, 'unauthorized.bad_access_token', 'turned-away'], [403, 'forbidden.insufficient_permissions', 'turned-away'], [403, 'forbidden.verification_required', 'turned-away'], [429, 'too_many', 'turned-away'],
    [500, 'internal', 'no-answer'], [504, 'timeout', 'no-answer'], [408, 'timeout', 'no-answer'], [409, 'conflict', 'no-answer'], [302, '', 'no-answer'], [202, '', 'no-answer'],
  ])('reads %s %s as %s', async (status, code, answer) => {
    expect(await setup(Response.json({ code }, { status })).move(call)).toBe(answer)
  })

  it('takes no answer, and a yes about anything but this pot, as unclear', async () => {
    expect(await setup(new Error('made-up-access leaked by the network')).move(call)).toBe('no-answer')
    for (const response of [Response.json({ id: 'pot_other' }), Response.json({}), Response.json(null), new Response('<html>')]) expect(await setup(response).move(call)).toBe('no-answer')
  })

  it('gives up on a call that never answers', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>((_address, options) => new Promise((_resolve, reject) => { options?.signal?.addEventListener('abort', () => reject(new Error('aborted'))) }))
    await expect(monzoMover({ fetch, access: 'made-up-access', longestMs: 5 })(call)).resolves.toBe('no-answer')
  })
})

it('leaves both refused by the code that reads', async () => {
  const { fetch } = setup()
  const read = monzoCall({ fetch, client: { id: 'client-north', secret: 'made-up-client-secret' }, access: 'made-up-access' })
  for (const [direction, field] of [['deposit', 'source_account_id'], ['withdraw', 'destination_account_id']] as const) {
    await expect(read('PUT', `/pots/pot_bills/${direction}`, {}, { [field]: 'acc_joint', amount: '1', dedupe_id: KEY })).rejects.toThrow('not on the list')
  }
  expect(fetch).not.toHaveBeenCalled()
})
