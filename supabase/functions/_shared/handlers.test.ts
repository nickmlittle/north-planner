import { describe, expect, it } from 'vitest'
import { handleAccounts, handleOpen, type HandlerDeps } from './handlers.ts'
import { NOW, busyMonzo } from './providers/monzo/fixtures.ts'
import { answer } from './providers/monzo/fixtures.ts'
import { monzoProvider } from './providers/monzo/provider.ts'
import { ada, testClock, testDeps } from './testing.ts'

const ORIGIN = 'https://north.example'

function setup() {
  const bank = busyMonzo()
  const clock = testClock(NOW)
  const provider = monzoProvider({ clientId: 'client-north', returnAddress: 'https://functions.example/return', now: clock.now, callWith: access => answer(bank, () => access ?? '') })
  const rest = testDeps(provider, clock, 'monzo')
  const work: Promise<unknown>[] = []
  const deps: HandlerDeps = {
    ...rest.deps, origins: [ORIGIN], northAddress: `${ORIGIN}/?view=settings&section=connections`, sharedSecret: 'shared-secret-value',
    user: async token => token === 'jwt-ada' ? ada.userId : undefined, background: promise => { work.push(promise) },
  }
  const post = (body: unknown, headers: Record<string, string> = { authorization: 'Bearer jwt-ada', origin: ORIGIN }) =>
    handleAccounts(new Request('https://functions.example/accounts', { method: 'POST', headers, body: JSON.stringify(body) }), deps)
  const open = (path: string, init: RequestInit = {}) => handleOpen(new Request(`https://functions.example/accounts-open${path}`, init), deps)
  const mine = { household_id: ada.householdId, membership_id: ada.membershipId }
  return { bank, clock, deps, post, open, mine, settle: async () => { while (work.length) await work.shift() }, ...{ store: rest.store, logged: rest.logged, chained: rest.chained } }
}

describe('the signed-in function', () => {
  it('answers the browser’s preflight for North’s own address only', async () => {
    const { deps } = setup()
    const ask = (origin: string) => handleAccounts(new Request('https://functions.example/accounts', { method: 'OPTIONS', headers: { origin } }), deps)
    expect((await ask(ORIGIN)).headers.get('access-control-allow-origin')).toBe(ORIGIN)
    const other = await ask('https://elsewhere.example')
    expect(other.status).toBe(403)
    expect(other.headers.get('access-control-allow-origin')).toBeNull()
  })

  it('refuses another site, no sign-in and a request it can’t read', async () => {
    const { post, mine, store } = setup()
    const connect = { action: 'connect', provider: 'monzo', ...mine }
    expect((await post(connect, { authorization: 'Bearer jwt-ada', origin: 'https://elsewhere.example' })).status).toBe(403)
    expect((await post(connect, { origin: ORIGIN })).status).toBe(401)
    expect((await post(connect, { authorization: 'Bearer other', origin: ORIGIN })).status).toBe(401)
    expect((await post({ action: 'pay', ...mine })).status).toBe(400)
    expect((await post({ action: 'connect', provider: 'monzo' })).status).toBe(400)
    expect(store.connections.size).toBe(0)
  })

  it('gives the address to approve at', async () => {
    const { post, mine } = setup()
    const response = await post({ action: 'connect', provider: 'monzo', ...mine })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ address: expect.stringContaining('https://auth.monzo.com/') })
  })
})

it('logs only a fault’s code, never its words', async () => {
  const { post, mine, store, logged } = setup()
  store.beginConnection = async () => { throw Object.assign(new Error('insert of access-1 failed'), { code: '55000' }) }
  const response = await post({ action: 'connect', provider: 'monzo', ...mine })
  expect([response.status, await response.json()]).toEqual([500, { refused: 'failed' }])
  store.beginConnection = async () => { throw new Error('no code') }
  await post({ action: 'connect', provider: 'monzo', ...mine })
  expect(logged).toEqual(['fault 55000', 'fault unknown'])
})

describe('coming back', () => {
  it('goes to North’s Connections screen whatever happened, saying nothing of what Monzo said', async () => {
    const { open, post, mine, settle, store } = setup()
    const { address } = await (await post({ action: 'connect', provider: 'monzo', ...mine })).json() as { address: string }
    const good = await open(`/return?state=${new URL(address).searchParams.get('state')}&code=code-ada`)
    const bad = await open('/return?state=nope&code=code-ada&error=access_denied&error_description=Words')
    for (const response of [good, bad]) {
      expect(response.status).toBe(303)
      expect(response.headers.get('location')).toBe(`${ORIGIN}/?view=settings&section=connections`)
      expect(response.headers.get('referrer-policy')).toBe('no-referrer')
      expect(await response.text()).toBe('')
    }
    await settle()
    expect([...store.connections.values()][0]!.state).toBe('catching-up')
  })

  it('never shows a token or the client secret in an answer, a redirect or a log line', async () => {
    const { open, post, mine, settle, logged } = setup()
    const seen: string[] = []
    const note = async (response: Response) => { seen.push(JSON.stringify([...response.headers]), await response.text()) }
    const connected = await post({ action: 'connect', provider: 'monzo', ...mine })
    const { address } = await connected.clone().json() as { address: string }
    await note(connected)
    await note(await open(`/return?state=${new URL(address).searchParams.get('state')}&code=code-ada`))
    await settle()
    await note(await open('/nothing-here'))
    expect([...seen, ...logged].join('\n')).not.toMatch(/access-\d|refresh-\d|client-secret|shared-secret|code-ada/)
  })
})
