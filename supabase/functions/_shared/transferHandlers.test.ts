import { describe, expect, it, vi } from 'vitest'
import { madeUpProvider } from './providers/made-up/adapter.ts'
import { NOW } from './providers/monzo/fixtures.ts'
import { handleTransfers, signedInAt, type TransferHandlerDeps } from './transferHandlers.ts'
import type { TransferStore } from './transferStore.ts'
import { ada, testClock, testDeps } from './testing.ts'

const ORIGIN = 'https://north.example'
const ID = '0b9d1a52-3c4e-4f60-8a7b-112233445566'
const drawn = { seen: 3, record: 'r1', budget_revision: 7 }
const seconds = Date.parse(NOW) / 1_000
const token = (claims: unknown) => `head.${btoa(JSON.stringify(claims)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')}.sign`
const justNow = token({ amr: [{ method: 'oauth', timestamp: seconds - 60 }] })

/** The rules are the database's, and are proved in scripts/transfer-stories.mjs. */
function setup() {
  const clock = testClock(NOW), { deps, logged } = testDeps(madeUpProvider({ returnAddress: 'https://functions.example/return', now: clock.now }), clock)
  const transfers = {
    turnOn: vi.fn<TransferStore['turnOn']>(async () => ({ on: true })), turnOff: vi.fn(async () => true), begin: vi.fn(async () => ({ again: true as const })), beginAgain: vi.fn(async () => ({ refused: 'off' })),
    leave: vi.fn(async () => ({ left: true as const })), pause: vi.fn(async () => true), tryLock: vi.fn(async () => true), claim: vi.fn(), noteAnswer: vi.fn(), endWork: vi.fn(), waiting: vi.fn(async () => false),
  } satisfies Record<keyof TransferStore, unknown>
  const all: TransferHandlerDeps = {
    ...deps, transfers, mover: () => undefined, origins: [ORIGIN], northAddress: ORIGIN, sharedSecret: 'secret', user: async given => given.startsWith('head.') ? ada.userId : undefined, background: () => undefined,
  }
  const ask = async (body: Record<string, unknown>, authorization = `Bearer ${justNow}`, origin = ORIGIN) => {
    const response = await handleTransfers(new Request('https://functions.example/transfers', { method: 'POST', headers: { authorization, origin }, body: JSON.stringify({ household_id: ada.householdId, membership_id: ada.membershipId, ...body }) }), all)
    return [response.status, await response.json().catch(() => null)]
  }
  return { transfers, logged, ask }
}

describe('the function that can move money', () => {
  it('is asked only by North’s own page, for someone signed in, and only what it knows', async () => {
    const { ask, transfers } = setup()
    expect((await ask({ action: 'turn-on' }, undefined, 'https://elsewhere.example'))[0]).toBe(403)
    expect((await ask({ action: 'turn-on' }, 'Bearer other'))[0]).toBe(401)
    expect((await ask({ action: 'turn-on' }, 'x-accounts-secret secret'))[0]).toBe(401)
    for (const action of ['pay', 'constructor', 'refresh', undefined]) expect((await ask({ action }))[0]).toBe(400)
    expect(transfers.turnOn).not.toHaveBeenCalled()
  })

  it('is turned on only by someone who signed in within ten minutes', async () => {
    const { ask, transfers } = setup()
    for (const claims of [{}, { amr: [] }, { amr: 'oauth' }, { iat: seconds }, { amr: [{ method: 'oauth', timestamp: seconds - 601 }], iat: seconds }]) {
      expect(await ask({ action: 'turn-on' }, `Bearer ${token(claims)}`)).toEqual([200, { refused: 'sign-in-again' }])
    }
    expect(transfers.turnOn).not.toHaveBeenCalled()
    expect(await ask({ action: 'turn-on' })).toEqual([200, { on: true }])
    transfers.turnOn.mockResolvedValueOnce({ refused: 'not-connected' })
    expect(await ask({ action: 'turn-on' })).toEqual([200, { refused: 'not-connected' }])
  })

  it('tells turning it off for one from stopping it for both', async () => {
    const { ask, transfers } = setup()
    expect(await ask({ action: 'turn-off' })).toEqual([200, { on: false }])
    expect(await ask({ action: 'stop' })).toEqual([200, { stopped: true }])
    expect(transfers.turnOff.mock.calls).toEqual([[ada, false], [ada, true]])
  })

  it('hands on a list exactly as it was sent', async () => {
    const { ask, transfers } = setup()
    const move = { id: ID, from: { kind: 'account', source_id: ID }, to: { kind: 'pot', source_id: ID }, pence: 125 }
    expect(await ask({ action: 'send', process: 'amex', ...drawn, moves: [move] })).toEqual([200, { started: true }])
    expect(transfers.begin).toHaveBeenCalledWith(ada, 'amex', { seen: 3, record: 'r1', budgetRevision: 7 }, [{ id: ID, from: { kind: 'account', sourceId: ID }, to: { kind: 'pot', sourceId: ID }, pence: 125 }])
    for (const more of [{ record: undefined }, { record: 5 }, { record: 'r'.repeat(65) }, { budget_revision: undefined }, { budget_revision: 1.5 }, { seen: undefined }, { seen: '3' }, { process: undefined }, { moves: undefined }, { moves: [move, { ...move, pence: null }] }]) {
      expect(await ask({ action: 'send', process: 'amex', ...drawn, moves: [move], ...more })).toEqual([200, { refused: 'invalid' }])
    }
    expect(transfers.begin).toHaveBeenCalledOnce()
  })

  it('refuses a move it can’t name and a process it doesn’t know', async () => {
    const { ask, logged } = setup()
    for (const body of [{ action: 'retry', ...drawn }, { action: 'retry', transfer_id: ID }, { action: 'leave', transfer_id: `${ID}\n` }, { action: 'pause', process: 'all' }]) expect(await ask(body)).toEqual([200, { refused: 'invalid' }])
    expect(await ask({ action: 'retry', transfer_id: ID, ...drawn })).toEqual([200, { refused: 'off' }])
    expect(logged).toEqual([])
  })
})

it('goes by the latest time someone proved who they are', () => {
  expect(signedInAt(token({ amr: [{ method: 'otp', timestamp: 100 }, { method: 'totp', timestamp: 200 }] }))).toBe(200_000)
  for (const wrong of ['', 'x', 'a.b.c', `a.${btoa('null')}.c`]) expect(signedInAt(wrong)).toBeUndefined()
})
