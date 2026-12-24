import { describe, expect, it } from 'vitest'
import { BANKS, connected } from './commonBanks.ts'
import { handleOpen, type HandlerDeps } from './handlers.ts'
import { refreshConnection } from './refresh.ts'

const HOUR = 3_600_000

/** Time moves only when everything that could run is waiting, as it would for a real burst. */
async function setup(bankFor: (typeof BANKS)[number][1]) {
  const made = await connected(bankFor)
  const { clock, store, id } = made
  clock.at += HOUR
  const sleeping: { at: number; wake: () => void }[] = []
  const work = new Set<Promise<unknown>>()
  const deps: HandlerDeps = {
    ...made.deps, origins: [], northAddress: 'https://north.example/', sharedSecret: 'shared', user: async () => undefined,
    background: promise => { const tracked = promise.finally(() => work.delete(tracked)); work.add(tracked) },
    sleep: ms => new Promise<void>(wake => { sleeping.push({ at: clock.at + ms, wake }) }),
    startNext: async step => { await open('/catch-up', { method: 'POST', headers: { 'x-accounts-secret': 'shared' }, body: JSON.stringify(step) }) },
  }
  const open = (path: string, init: RequestInit) => handleOpen(new Request(`https://functions.example/accounts-open${path}`, init), deps)
  const still = async () => { for (let turn = 0; turn < 400; turn += 1) await Promise.resolve(); await new Promise(resolve => { setTimeout(resolve, 0) }) }
  /** Lets this much time pass, waking whoever is due on the way. */
  const pass = async (ms: number) => {
    const end = clock.at + ms
    for (;;) {
      await still()
      const next = sleeping.sort((a, b) => a.at - b.at)[0]
      if (!next || next.at > end) break
      sleeping.shift()
      clock.at = Math.max(clock.at, next.at)
      next.wake()
    }
    clock.at = end
    await still()
  }
  const key = store.connections.get(id)!.webhookKey
  const message = () => open(`/webhook/${key}`, { method: 'POST', body: '{"type":"transaction.updated"}' })
  const before = store.updates.length
  const starts = () => store.updates.slice(before).map(row => Date.parse(row.startedAt))
  made.bank.forget()
  return { ...made, deps, open, pass, message, starts, sleeping, work, still }
}

describe.each(BANKS)('messages from %s', (_, bankFor) => {
  it.each([['4 in 20 ms', 4, 7], ['10 over 0.6 s', 10, 60]])('fold %s into one refresh that starts after the last', async (_name, count, apart) => {
    const { bank, clock, message, pass, starts, store } = await setup(bankFor)
    let moved = ''
    let last = 0
    for (let sent = 0; sent < count; sent += 1) {
      if (sent) await pass(apart)
      await message()
      last = clock.at
      if (sent === count - 1) moved = bank.move(1_100, new Date(clock.at).toISOString())
    }
    await pass(60_000)
    expect(starts()).toHaveLength(1)
    expect(starts()[0]).toBeGreaterThan(last)
    expect(store.moves.has(moved)).toBe(true)
  })

  it('refresh once more for one that comes after that refresh has started', async () => {
    const { bank, clock, message, pass, starts, store } = await setup(bankFor)
    await message()
    await pass(1_200)
    const moved = bank.move(1_100, new Date(clock.at).toISOString())
    await message()
    const last = clock.at
    await pass(60_000)
    expect(starts()).toHaveLength(2)
    expect(starts()[1]).toBeGreaterThan(last)
    expect(starts()[1]! - starts()[0]!).toBe(5_000)
    expect(store.moves.has(moved)).toBe(true)
  })

  it('can’t run refreshes without end, and one that comes at the limit is still picked up within a minute', async () => {
    const { bank, clock, message, pass, starts, store } = await setup(bankFor)
    for (let second = 0; second < 600; second += 2) { await message(); await pass(2_000) }
    // 30 at 5 seconds apart, then one a minute.
    expect(starts().length).toBeLessThanOrEqual(30 + 8)
    const moved = bank.move(1_100, new Date(clock.at).toISOString())
    await message()
    await pass(61_000)
    expect(store.moves.has(moved)).toBe(true)
    await pass(HOUR)
    const settled = starts().length
    await message()
    await pass(1_000)
    expect(starts()).toHaveLength(settled + 1)
  })

  it('wait out the bank’s own limit, then refresh once', async () => {
    const { bank, clock, message, pass, starts, store } = await setup(bankFor)
    bank.refuse('accounts', 'limited')
    await message()
    await pass(2_000)
    const moved = bank.move(1_100, new Date(clock.at).toISOString())
    await message()
    await pass(4 * 60_000)
    expect(starts()).toHaveLength(1)
    await pass(2 * 60_000)
    expect(starts()).toHaveLength(2)
    expect(store.moves.has(moved)).toBe(true)
  })

  it('stop asking when the bank says to slow down twice', async () => {
    const { bank, message, pass, starts } = await setup(bankFor)
    bank.refuse('accounts', 'limited', 9)
    await message()
    await pass(HOUR)
    expect(starts()).toHaveLength(2)
  })

  it('lose nothing asked for while the last of several turns ran', async () => {
    const { bank, clock, deps, id, pass, starts, store } = await setup(bankFor)
    const finish = store.finishUpdate.bind(store)
    let asked = 0
    let moved = ''
    // Someone asks during each of the first five turns, after that turn has read what it reads.
    store.finishUpdate = async (...sent) => {
      await finish(...sent)
      if (asked === 5) return
      asked += 1
      if (asked === 5) moved = bank.move(1_100, new Date(clock.at).toISOString())
      expect(await refreshConnection(deps, id)).toBe('busy')
    }
    expect(await refreshConnection(deps, id)).toBe('good')
    await pass(1_000)
    expect(starts()).toHaveLength(6)
    expect(store.moves.has(moved)).toBe(true)
    expect(store.locks.get(id)!.wanted).toBe(false)
  })

  it('look nothing up for what couldn’t be a key, and never reach the bank or wait for one that isn’t known', async () => {
    const { bank, open, pass, sleeping, store } = await setup(bankFor)
    const looked: string[] = []
    store.connectionForWebhook = async key => { looked.push(key); return undefined }
    for (const key of ['', 'short', 'A'.repeat(64), `${'a'.repeat(64)}b`, 'g'.repeat(64)]) await open(`/webhook/${key}`, { method: 'POST' })
    await pass(1_000)
    expect(looked).toEqual([])
    await open(`/webhook/${'b'.repeat(64)}`, { method: 'POST' })
    await pass(1_000)
    expect(looked).toHaveLength(1)
    expect([bank.asked(), sleeping, store.waits.size]).toEqual([[], [], 0])
  })

  it('are never read', async () => {
    const { deps, store, id } = await setup(bankFor)
    const request = new Request(`https://functions.example/accounts-open/webhook/${store.connections.get(id)!.webhookKey}`, { method: 'POST', body: '{"type":"transaction.created"}' })
    expect((await handleOpen(request, deps)).status).toBe(200)
    expect(request.bodyUsed).toBe(false)
  })

  it('do nothing while everything is stopped, or once the connection has ended', async () => {
    const { bank, id, message, pass, sleeping, store } = await setup(bankFor)
    store.stopped = true
    await message()
    store.stopped = false
    store.connections.get(id)!.state = 'ended'
    await message()
    await pass(10_000)
    expect([bank.asked(), sleeping]).toEqual([[], []])
  })
})

it('accepts only a next step it knows', async () => {
  const { bank, open, pass, id } = await setup(BANKS[1][1])
  const send = (step: Record<string, string>) => open('/catch-up', { method: 'POST', headers: { 'x-accounts-secret': 'shared' }, body: JSON.stringify(step) })
  expect((await send({ connectionId: id, work: 'pay' })).status).toBe(400)
  // A wait nobody holds.
  expect((await send({ connectionId: id, work: 'messages', holder: 'someone', until: 'soon' })).status).toBe(400)
  expect((await send({ connectionId: id, work: 'messages', holder: 'someone', until: '2027-03-10T09:00:00.000Z' })).status).toBe(202)
  await pass(1_000)
  expect(bank.asked()).toEqual([])
  expect((await send({ connectionId: id, work: 'refresh' })).status).toBe(202)
  await pass(1_000)
  expect(bank.asked()).toContain('transactions')
})
