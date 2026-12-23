import { describe, expect, it } from 'vitest'
import { prompt } from './catchUp.ts'
import { connected, madeUpCommon, monzoCommon } from './commonBanks.ts'
import { approveAgain, disconnect } from './connect.ts'
import { handleOpen, type HandlerDeps } from './handlers.ts'
import { JOINT, PERSONAL, busyMonzo, type FakeMonzo } from './providers/monzo/fixtures.ts'
import { WEBHOOKS, ada, ben } from './testing.ts'

const DAY = 86_400_000

/** Ada's connection to Monzo, active, with its own bank in hand. */
async function setup(change: (bank: FakeMonzo) => void = () => undefined) {
  const monzo = busyMonzo()
  change(monzo)
  const made = await connected(now => monzoCommon(now, monzo))
  const connection = made.store.connections.get(made.id)!
  const address = `${WEBHOOKS}${connection.webhookKey}`
  const work: Promise<unknown>[] = []
  const handler: HandlerDeps = { ...made.deps, origins: [], northAddress: 'https://north.example/', sharedSecret: 'shared', user: async () => undefined, background: promise => { work.push(promise) } }
  const daily = async () => {
    await handleOpen(new Request('https://functions.example/accounts-open/daily', { method: 'POST', headers: { 'x-accounts-secret': 'shared' } }), handler)
    while (work.length) await work.shift()
    await made.settle()
  }
  const registered = () => monzo.webhooks.filter(row => row.url === address).map(row => row.account_id).sort()
  const calls = () => monzo.calls.filter(call => call.path.startsWith('/webhooks')).map(call => call.method)
  monzo.calls.length = 0
  return { ...made, monzo, connection, address, daily, registered, calls }
}

describe('North’s own webhooks', () => {
  it('registers one for each open account once the connection is active, and doesn’t ask again at each refresh', async () => {
    const { calls, clock, deps, id, registered, connection } = await setup()
    expect(connection.state).toBe('active')
    expect(registered()).toEqual([PERSONAL, JOINT].sort())
    clock.at += 3_600_000
    expect(await prompt(deps, id)).toBe('good')
    expect(calls()).toEqual([])
  })

  it('registers none for a closed account', async () => {
    const { registered } = await setup(bank => { bank.accounts[1]!.closed = true })
    expect(registered()).toEqual([PERSONAL])
  })

  it('adds nothing when the daily run finds them there, and puts back one that has gone', async () => {
    const { calls, clock, daily, monzo, registered } = await setup()
    clock.at += DAY
    await daily()
    expect(calls()).toEqual(['GET', 'GET'])
    monzo.webhooks.shift()
    clock.at += DAY
    await daily()
    expect(registered()).toEqual([PERSONAL, JOINT].sort())
  })

  it('leaves one of several the same, and never touches anyone else’s', async () => {
    const { address, clock, daily, monzo, registered } = await setup()
    const others = [
      { id: 'webhook_a', account_id: JOINT, url: 'https://elsewhere.example/hook' }, { id: 'webhook_b', account_id: JOINT, url: `${WEBHOOKS}${'b'.repeat(64)}` },
      { id: 'webhook_c', account_id: JOINT, url: `${address}/more` },
    ]
    monzo.webhooks.unshift(...others)
    monzo.webhooks.push({ id: 'webhook_d', account_id: JOINT, url: address }, { id: 'webhook_e', account_id: JOINT, url: address })
    clock.at += DAY
    await daily()
    expect(registered()).toEqual([PERSONAL, JOINT].sort())
    expect(monzo.webhooks).toEqual(expect.arrayContaining(others))
  })

  it('registers an account that appears later at the refresh that finds it', async () => {
    const { bank, clock, deps, id, registered, monzo } = await setup(held => { held.accounts = held.accounts.slice(0, 1) })
    expect(registered()).toEqual([PERSONAL])
    monzo.accounts = [...monzo.accounts, busyMonzo().accounts[1]!]
    bank.forget()
    clock.at += 3_600_000
    expect(await prompt(deps, id)).toBe('good')
    expect(registered()).toEqual([PERSONAL, JOINT].sort())
  })

  it.each([['/webhooks', 500], ['/webhooks', 429], ['/webhooks', 401]])('is still connected and refreshed when registering fails (%s %i), and tries again at the next refresh', async (path, status) => {
    const { clock, connection, deps, id, logged, registered, store } = await setup(bank => { for (let left = 2; left; left -= 1) bank.interrupt.push({ path, status }) })
    expect(connection.state).toBe('active')
    expect(store.updates.at(-1)!.outcome).toBe('good')
    expect(registered()).toEqual([])
    expect(logged).toContain('webhooks failed')
    clock.at += 60_000
    expect(await prompt(deps, id)).toBe('good')
    expect(registered()).toEqual([PERSONAL, JOINT].sort())
  })

  it('has no more after signing in again, stopping everything and starting again', async () => {
    const { approve, bank, clock, connection, daily, deps, id, monzo, registered, settle, store, calls } = await setup()
    clock.at += DAY / 24
    bank.approveAt(new Date(clock.at).toISOString())
    await store.setState(id, 'needs-approval')
    await approve(await approveAgain(deps, ada, id))
    await settle()
    expect(connection.state).toBe('active')
    expect(monzo.webhooks).toHaveLength(2)
    monzo.calls.length = 0
    await store.stopSync(ben)
    await daily()
    expect(calls()).toEqual([])
    await store.resumeSync(ben)
    await daily()
    expect(registered()).toEqual([PERSONAL, JOINT].sort())
    expect(monzo.webhooks).toHaveLength(2)
  })

  it.each([false, true])('removes its own on disconnect, before the access ends, though everything is stopped: %s', async stopped => {
    const { deps, id, monzo, registered, store } = await setup()
    const other = { id: 'webhook_a', account_id: JOINT, url: `${WEBHOOKS}${'b'.repeat(64)}` }
    monzo.webhooks.push(other)
    if (stopped) await store.stopSync(ada)
    expect(await disconnect(deps, ada, id, true)).toEqual({ ended: true, access_ended: true, data_deleted: true })
    expect(registered()).toEqual([])
    expect(monzo.webhooks).toEqual([other])
    expect(monzo.calls.at(-1)!.path).toBe('/oauth2/logout')
  })

  it('still disconnects when they can’t be removed', async () => {
    const { deps, id, monzo } = await setup()
    monzo.interrupt.push({ path: '/webhooks', status: 500 }, { path: '/webhooks', status: 500 })
    expect(await disconnect(deps, ada, id, false)).toMatchObject({ ended: true, access_ended: true })
  })

  it('removes them when the daily run ends a connection nobody finished setting up', async () => {
    const { connection, daily, id, monzo, store } = await setup()
    store.idle.push(id)
    await daily()
    expect(connection.state).toBe('ended')
    expect(monzo.webhooks).toEqual([])
  })

  it('leaves none behind when the connection ends while one is being registered', async () => {
    const { clock, daily, id, monzo, store } = await setup()
    monzo.webhooks = []
    const push = monzo.webhooks.push.bind(monzo.webhooks)
    monzo.webhooks.push = (...rows) => { void store.endConnection(ada, id); return push(...rows) }
    clock.at += DAY
    await daily()
    expect(monzo.webhooks).toHaveLength(0)
  })

  it('never logs the address or its key', async () => {
    const { connection, deps, id, logged } = await setup()
    await disconnect(deps, ada, id, false)
    expect(logged).toEqual(expect.arrayContaining(['webhooks registered', 'webhooks removed']))
    expect(logged.join('\n')).not.toMatch(new RegExp(`${connection.webhookKey}|functions\\.example|webhook_`))
  })

  it('registers nothing when North has no address a bank could reach', async () => {
    const { calls, clock, deps, id, monzo, store } = await setup()
    monzo.webhooks = []
    await store.setWebhooksDue(id, true)
    delete deps.webhookAddress
    clock.at += DAY
    expect(await prompt(deps, id)).toBe('good')
    expect(calls()).toEqual([])
  })

  it('works with a bank that sends no messages', async () => {
    const made = await connected(madeUpCommon)
    expect(made.store.connections.get(made.id)!.state).toBe('active')
    expect(made.logged.filter(line => line.startsWith('webhooks'))).toEqual([])
    expect(await disconnect(made.deps, ada, made.id, false)).toMatchObject({ ended: true })
  })
})
