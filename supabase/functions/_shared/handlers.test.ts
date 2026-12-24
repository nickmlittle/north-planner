import { describe, expect, it } from 'vitest'
import { handleAccounts, handleOpen, type HandlerDeps } from './handlers.ts'
import { NOW, busyMonzo } from './providers/monzo/fixtures.ts'
import { answer } from './providers/monzo/fixtures.ts'
import { monzoProvider } from './providers/monzo/provider.ts'
import { ada, ben, testClock, testDeps } from './testing.ts'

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
  const HOME = `${ORIGIN}/?view=settings&section=connections`
  /** Starts, and comes back from Monzo. `ticket` is what North's page is given. */
  const back = async (made: ReturnType<typeof setup>, body: Record<string, unknown> = { action: 'connect', provider: 'monzo' }, code = 'code-ada') => {
    const { address } = await (await made.post({ ...body, ...made.mine })).json() as { address: string }
    const response = await made.open(`/return?state=${new URL(address).searchParams.get('state')}&code=${code}`)
    return { response, ticket: new URLSearchParams(new URL(response.headers.get('location')!).hash.slice(1)).get('bank-return') }
  }

  it('goes back to North’s Connections screen, with a ticket no server is sent, and nothing connected yet', async () => {
    const made = setup()
    const { response, ticket } = await back(made)
    expect(ticket).toBeTruthy()
    expect(response.status).toBe(303)
    expect(response.headers.get('location')).toBe(`${HOME}#bank-return=${ticket}`)
    expect(response.headers.get('referrer-policy')).toBe('no-referrer')
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(await response.text()).toBe('')
    await made.settle()
    expect([made.bank.tokensIssued, [...made.store.connections.values()][0]!.tokens]).toEqual([0, undefined])
  })

  it('goes to the same screen with nothing when it was refused, unknown or used', async () => {
    const made = setup()
    const { address } = await (await made.post({ action: 'connect', provider: 'monzo', ...made.mine })).json() as { address: string }
    const state = new URL(address).searchParams.get('state')
    for (const path of ['/return?state=nope&code=code-ada', `/return?state=${state}&error=access_denied&error_description=Words`, `/return?state=${state}&code=code-ada`, '/return']) {
      expect((await made.open(path)).headers.get('location')).toBe(HOME)
    }
  })

  it('finishes for the person who started it, and starts reading', async () => {
    const made = setup()
    const { ticket } = await back(made)
    const response = await made.post({ action: 'finish-sign-in', ticket, ...made.mine })
    expect([response.status, await response.json()]).toEqual([200, { signed_in: true }])
    await made.settle()
    expect([...made.store.connections.values()][0]!.state).toBe('catching-up')
    expect((await made.post({ action: 'finish-sign-in', ticket, ...made.mine })).status).toBe(403)
  })

  it('refuses the other adult, someone signed out and a missing ticket', async () => {
    const made = setup()
    const { ticket } = await back(made)
    const finish = { action: 'finish-sign-in', ticket, ...made.mine }
    expect((await made.post(finish, { origin: ORIGIN })).status).toBe(401)
    expect((await made.post({ ...finish, ticket: undefined })).status).toBe(403)
    const asBen = await handleAccounts(new Request('https://functions.example/accounts', { method: 'POST', headers: { authorization: 'Bearer jwt-ben', origin: ORIGIN }, body: JSON.stringify({ ...finish, household_id: ben.householdId, membership_id: ben.membershipId }) }), { ...made.deps, user: async () => ben.userId })
    expect([asBen.status, await asBen.json()]).toEqual([403, { refused: 'unavailable' }])
    await made.settle()
    expect((await made.post(finish)).status).toBe(403)
    expect(made.bank.calls).toEqual([])
  })

  it('says when it was someone else’s sign-in at the bank, and nothing more', async () => {
    const made = setup()
    await made.post({ action: 'finish-sign-in', ticket: (await back(made)).ticket, ...made.mine })
    await made.settle()
    const [connection] = [...made.store.connections.values()]
    const { ticket } = await back(made, { action: 'approve-again', connection_id: connection!.id }, 'code-ben')
    const response = await made.post({ action: 'finish-sign-in', ticket, ...made.mine })
    expect([response.status, await response.json()]).toEqual([200, { refused: 'other-sign-in' }])
  })

  it('never shows a token, a code or the client secret in an answer, a redirect or a log line', async () => {
    const made = setup()
    const seen: string[] = []
    const note = async (response: Response) => { seen.push(JSON.stringify([...response.headers]), await response.text()) }
    const { response, ticket } = await back(made)
    await note(response)
    await note(await made.post({ action: 'finish-sign-in', ticket, ...made.mine }))
    await made.settle()
    await note(await made.open('/nothing-here'))
    expect([...seen, ...made.logged].join('\n')).not.toMatch(/access-\d|refresh-\d|client-secret|shared-secret|code-ada/)
    expect(made.logged.join('\n')).not.toContain(ticket)
  })
})

describe('refreshing and leaving', () => {
  const connectedUp = async () => {
    const made = setup()
    const { address } = await (await made.post({ action: 'connect', provider: 'monzo', ...made.mine })).json() as { address: string }
    const { location } = Object.fromEntries((await made.open(`/return?state=${new URL(address).searchParams.get('state')}&code=code-ada`)).headers)
    await made.post({ action: 'finish-sign-in', ticket: new URLSearchParams(new URL(location!).hash.slice(1)).get('bank-return'), ...made.mine })
    await made.settle()
    const secret = { 'x-accounts-secret': 'shared-secret-value' }
    while (made.chained.length) {
      expect((await made.open('/catch-up', { method: 'POST', headers: secret, body: JSON.stringify(made.chained.shift()) })).status).toBe(202)
      await made.settle()
    }
    const [connection] = [...made.store.connections.values()]
    made.clock.at += 3_600_000
    made.bank.calls.length = 0
    const asBen = (body: unknown) => handleAccounts(new Request('https://functions.example/accounts', { method: 'POST', headers: { authorization: 'Bearer jwt-ben', origin: ORIGIN }, body: JSON.stringify(body) }), { ...made.deps, user: async () => ben.userId })
    return { ...made, connection: connection!, secret, asBen, bens: { household_id: ben.householdId, membership_id: ben.membershipId } }
  }

  it('catches up through its own requests', async () => {
    expect((await connectedUp()).connection.state).toBe('active')
  })

  it('refreshes for either adult when it feeds a joint account', async () => {
    const { asBen, bens, connection, store } = await connectedUp()
    expect(await (await asBen({ action: 'refresh', ...bens })).json()).toEqual({ outcomes: [{ connection_id: connection.id, outcome: 'good' }] })
    store.accounts = store.accounts.filter(row => !row.joint)
    expect(await (await asBen({ action: 'refresh', ...bens })).json()).toEqual({ outcomes: [] })
  })

  it('answers a webhook the same whether or not it knows the key, and refreshes only for a right one', async () => {
    const { bank, connection, open, settle } = await connectedUp()
    const message = { method: 'POST', body: JSON.stringify({ type: 'transaction.created', data: { amount: -123_456 } }) }
    const described = async (response: Response) => [response.status, await response.text(), JSON.stringify([...response.headers])]
    const wrong = await open('/webhook/not-a-key', message)
    await settle()
    expect(bank.calls).toEqual([])
    expect(await described(await open(`/webhook/${connection.webhookKey}`, message))).toEqual(await described(wrong))
    await settle()
    expect(bank.calls.length).toBeGreaterThan(0)
  })

  it('runs the daily refresh and the next piece only for the shared secret', async () => {
    const { bank, open, settle, secret, connection } = await connectedUp()
    for (const path of ['/daily', '/catch-up']) {
      for (const headers of [{}, { 'x-accounts-secret': 'shared-secret-valuf' }, { 'x-accounts-secret': '' }] as Record<string, string>[]) {
        expect((await open(path, { method: 'POST', headers, body: JSON.stringify({ connectionId: connection.id }) })).status).toBe(401)
      }
    }
    await settle()
    expect(bank.calls).toEqual([])
    expect((await open('/daily', { method: 'POST', headers: secret })).status).toBe(202)
    await settle()
    expect(bank.calls.length).toBeGreaterThan(0)
  })

  it.each(['a removed member', 'a stopped household'])('reads nothing for %s, whoever asks', async who => {
    const { bank, connection, mine, open, post, secret, settle, store } = await connectedUp()
    if (who === 'a removed member') store.members.delete(ada.membershipId)
    else expect(await (await post({ action: 'stop', ...mine })).json()).toEqual({ stopped: true })
    await post({ action: 'refresh', ...mine })
    await post({ action: 'check', connection_id: connection.id, ...mine })
    await post({ action: 'approve-again', connection_id: connection.id, ...mine })
    await open(`/webhook/${connection.webhookKey}`, { method: 'POST' })
    await open('/daily', { method: 'POST', headers: secret })
    await open('/catch-up', { method: 'POST', headers: secret, body: JSON.stringify({ connectionId: connection.id }) })
    await settle()
    await post({ action: 'disconnect', connection_id: connection.id, ...mine })
    await settle()
    // Disconnecting is the one thing still said while stopped: it removes North's webhooks, ends the access, and reads no money.
    expect([...new Set(bank.calls.map(call => call.path.replace(/webhook_.*/, 'one')))]).toEqual(who === 'a removed member' ? [] : ['/webhooks', '/webhooks/one', '/oauth2/logout'])
  })

  it('starts again when either adult resumes', async () => {
    const { asBen, bens, mine, post } = await connectedUp()
    await post({ action: 'stop', ...mine })
    expect(await (await asBen({ action: 'resume', ...bens })).json()).toEqual({ stopped: false })
    expect(await (await post({ action: 'refresh', ...mine })).json()).toMatchObject({ outcomes: [{ outcome: 'good' }] })
  })

  it('refuses to disconnect for the other adult, and for its owner ends the access once and deletes the tokens', async () => {
    const { asBen, bank, bens, connection, mine, post, store } = await connectedUp()
    expect((await asBen({ action: 'disconnect', connection_id: connection.id, ...bens })).status).toBe(403)
    expect(connection.tokens).toBeDefined()
    expect(await (await post({ action: 'disconnect', connection_id: connection.id, ...mine })).json()).toEqual({ ended: true, access_ended: true, data_deleted: false })
    expect(bank.calls.filter(call => call.path === '/oauth2/logout')).toHaveLength(1)
    expect(connection).toMatchObject({ state: 'ended' })
    expect(connection.tokens).toBeUndefined()
    expect(store.moves.size).toBeGreaterThan(0)
  })

  it('deletes the fetched data when asked, and says when the bank didn’t confirm the access ended', async () => {
    const { bank, connection, mine, post, store } = await connectedUp()
    bank.interrupt.push({ path: '/oauth2/logout', status: 500 }, { path: '/oauth2/logout', status: 500 })
    expect(await (await post({ action: 'disconnect', connection_id: connection.id, delete_data: true, ...mine })).json()).toEqual({ ended: true, access_ended: false, data_deleted: true })
    expect([store.moves.size, store.transactions.size]).toEqual([0, 0])
  })
})
