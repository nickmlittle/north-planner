import { describe, expect, it } from 'vitest'
import { carryOn, prompt } from './catchUp.ts'
import { BANKS, connected } from './commonBanks.ts'
import { approveAgain } from './connect.ts'
import { takeStep } from './messages.ts'
import { NOW } from './providers/monzo/fixtures.ts'
import { addDaysTo } from './providers/types.ts'
import { ada } from './testing.ts'

const DAY = 86_400_000

describe.each(BANKS)('catching up with %s', (_, bankFor) => {
  const setup = async () => {
    const made = await connected(bankFor)
    const pot = () => made.store.pots.find(row => row.providerId === made.bank.potId)!
    const connection = () => made.store.connections.get(made.id)!
    const reading = () => made.store.readings.filter(row => row.of.providerId === made.bank.potId).at(-1)!.pence
    const moved = () => [...made.store.moves.values()].filter(row => row.potProviderId === made.bank.potId).reduce((sum, row) => sum + row.pence, 0)
    /** Time away, with a move every day, then a new approval. The first request only sees that it was approved. */
    const away = async (days: number) => {
      const ids: string[] = []
      for (let day = 1; day <= days; day += 1) ids.push(made.bank.move(day, new Date(made.clock.at + day * DAY - 60_000).toISOString()))
      made.clock.at += days * DAY
      made.bank.approveAt(new Date(made.clock.at).toISOString())
      await made.store.setState(made.id, 'needs-approval')
      made.bank.forget()
      await made.approve(await approveAgain(made.deps, ada, made.id))
      return ids
    }
    return { ...made, pot, connection, reading, moved, away }
  }
  const complete = (made: Awaited<ReturnType<typeof setup>>) => made.pot().opening! + made.moved() === made.reading()

  it('stores 89 days once at the first approval and asks for nothing older', async () => {
    const made = await setup()
    expect(made.connection()).toMatchObject({ state: 'active', reachesBackTo: addDaysTo(NOW, -89), lastGoodUpdateAt: NOW })
    expect(made.bank.oldestAsked()).toBe(addDaysTo(NOW, -89))
    expect([...made.store.transactions.values()].every(row => Date.parse(row.at) >= Date.parse(addDaysTo(NOW, -89)))).toBe(true)
    expect(made.moved()).not.toBe(0)
    expect(complete(made)).toBe(true)
    expect(made.store.updates.map(row => row.outcome)).toEqual(['good'])
  })

  it.each([5, 120])('leaves every move of %i days away stored once', async days => {
    const made = await setup()
    const ids = await made.away(days)
    await made.settle()
    expect(ids.map(id => made.store.moves.get(id)?.pence)).toEqual(ids.map((_id, index) => index + 1))
    expect(made.connection().state).toBe('active')
    expect(made.store.accounts.every(row => !row.missing)).toBe(true)
    expect([complete(made), made.pot().unexplained]).toEqual([true, 0])
  })

  it('takes the oldest part of every account first, because the window is short', async () => {
    const made = await setup()
    await made.away(120)
    made.bank.forget()
    const starts: string[] = []
    while (made.chained.length) {
      await takeStep(made.deps, made.chained.shift()!)
      if (made.chained.length) starts.push(made.bank.oldestAsked())
      made.bank.forget()
    }
    expect(starts).toEqual([...starts].sort())
    expect(starts[0]).toBe(addDaysTo(NOW, -3))
    expect(starts[1]).toBe(addDaysTo(NOW, -3))
  })

  it('keeps what arrived when the window closes, records what is missing, and still finishes', async () => {
    const made = await setup()
    const ids = await made.away(120)
    // One account's old part arrives. Then five minutes pass.
    await takeStep(made.deps, made.chained.shift()!)
    made.clock.at += 5 * 60_000
    await made.settle()
    const recent = addDaysTo(new Date(made.clock.at).toISOString(), -89)
    expect(made.connection().state).toBe('active')
    const missing = made.store.accounts.filter(row => row.missing)
    expect(missing.map(row => row.missing!.from)).toEqual([addDaysTo(NOW, -3)])
    expect(Math.abs(Date.parse(missing[0]!.missing!.to) - Date.parse(recent))).toBeLessThan(60_000)
    expect(made.store.moves.has(ids.at(-1)!)).toBe(true)
    expect(made.reading()).toBe(made.bank.potPence())
  })

  it('reads a missing part at the next approval', async () => {
    const made = await setup()
    const ids = await made.away(120)
    made.clock.at += 5 * 60_000
    await made.settle()
    expect(made.store.moves.has(ids[0]!)).toBe(false)
    expect(made.pot().unexplained).not.toBe(0)
    await made.away(1)
    await made.settle()
    expect(ids.every(id => made.store.moves.has(id))).toBe(true)
    expect(made.store.accounts.every(row => !row.missing)).toBe(true)
    expect(made.pot().unexplained).toBe(0)
  })

  it('retries a piece that fails once, then stops and carries on from there next time', async () => {
    const made = await setup()
    const ids = await made.away(120)
    made.bank.refuse('transactions', 'failed')
    await takeStep(made.deps, made.chained.shift()!)
    expect(made.chained).toHaveLength(1)
    made.bank.refuse('transactions', 'failed', 4)
    await made.settle()
    expect(made.connection().state).toBe('catching-up')
    expect(made.store.updates.at(-1)).toMatchObject({ outcome: 'failed', place: { accounts: expect.any(Array) } })
    made.bank.refuse('accounts', 'failed', 0)
    // Whatever refusals are left are used up here, as an ordinary prompt would.
    for (let turn = 0; turn < 4 && made.connection().state !== 'active'; turn += 1) { await prompt(made.deps, made.id); await made.settle() }
    expect(made.connection().state).toBe('active')
    expect(ids.every(id => made.store.moves.has(id))).toBe(true)
  })

  it('tells an ordinary refresh it is busy, and refreshes again when it has finished', async () => {
    const made = await setup()
    await made.away(5)
    expect(await prompt(made.deps, made.id)).toBe('busy')
    expect(made.store.locks.get(made.id)!.wanted).toBe(true)
    const before = made.store.updates.length - 1
    await made.settle()
    expect(made.store.updates.slice(before).map(row => row.outcome)).toEqual(['good', 'good'])
  })

  it('shows no balance older than the moves beside it once it has finished', async () => {
    const made = await setup()
    await made.away(5)
    await made.settle()
    expect(made.reading()).toBe(made.bank.potPence())
  })

  it('stops, and keeps its place, when the household is stopped part-way', async () => {
    const made = await setup()
    await made.away(120)
    await takeStep(made.deps, made.chained.shift()!)
    made.bank.forget()
    made.store.stopped = true
    await made.settle()
    expect(made.bank.asked()).toEqual([])
    made.store.stopped = false
    made.clock.at += 121_000
    await prompt(made.deps, made.id)
    await made.settle()
    expect(made.connection().state).toBe('active')
    expect(made.store.accounts.every(row => !row.missing)).toBe(true)
  })

  it('starts afresh at a new approval, so a gap left by a catch-up that failed is asked for again', async () => {
    const made = await setup()
    const ids = await made.away(120)
    made.clock.at += 5 * 60_000
    // Every old part is refused, then the recent ones fail, so this catch-up ends with its place kept.
    while (!made.store.accounts.some(row => row.missing)) await takeStep(made.deps, made.chained.shift()!)
    made.bank.refuse('transactions', 'failed', 2)
    await made.settle()
    expect(made.store.updates.at(-1)!.outcome).toBe('failed')
    await made.away(1)
    await made.settle()
    expect(ids.every(id => made.store.moves.has(id))).toBe(true)
    expect(made.store.accounts.every(row => !row.missing)).toBe(true)
  })

  it('makes no call for five minutes after being limited, then carries on', async () => {
    const made = await setup()
    await made.away(5)
    made.bank.refuse('transactions', 'limited')
    await made.settle()
    expect(made.store.updates.at(-1)!.outcome).toBe('limited')
    made.bank.forget()
    await prompt(made.deps, made.id)
    await carryOn(made.deps, { connectionId: made.id })
    expect([made.bank.asked(), made.chained]).toEqual([[], []])
    made.clock.at += 5 * 60_000
    await prompt(made.deps, made.id)
    await made.settle()
    expect(made.connection().state).toBe('active')
  })

  it('renews and tries again when the access stops working part-way', async () => {
    const made = await setup()
    await made.away(5)
    made.bank.forget()
    made.bank.refuse('transactions', 'signed-out')
    await made.settle()
    expect(made.connection().state).toBe('active')
    expect(made.bank.asked().filter(what => what === 'renew')).toHaveLength(1)
  })

  /** Runs the chain as the server does, with time passing between requests. Stops counting well before a runaway would. */
  const settleInTime = async (made: Awaited<ReturnType<typeof setup>>, most = 60) => {
    let requests = 0
    while (made.chained.length && requests < most) {
      requests += 1
      made.clock.at += 700
      await takeStep(made.deps, made.chained.shift()!)
    }
    return requests
  }

  it.each([5, 88, 120])('finishes in a few requests after %i days while time passes', async days => {
    const made = await setup()
    const ids = await made.away(days)
    expect(await settleInTime(made)).toBeLessThan(8)
    expect(made.connection().state).toBe('active')
    expect(ids.every(id => made.store.moves.has(id))).toBe(true)
  })

  it('finishes a first approval in a few requests while time passes', async () => {
    const made = await setup()
    // As if nothing had ever been read.
    Object.assign(made.connection(), { lastGoodUpdateAt: undefined, reachesBackTo: undefined })
    made.bank.approveAt(new Date(made.clock.at).toISOString())
    await made.approve(await approveAgain(made.deps, ada, made.id))
    expect(await settleInTime(made)).toBeLessThan(6)
    expect(made.connection().state).toBe('active')
  })

  it('gives up on a bank that never reaches the end, and can start again', async () => {
    const made = await setup()
    await made.away(5)
    const read = made.bank.provider.adapter
    made.bank.provider.adapter = access => ({ ...read(access), transactions: async (_list, since) => ({ transactions: [], moves: [], potLists: [], next: new Date(Date.parse(since) + 1).toISOString() }) })
    expect(await settleInTime(made, 1_000)).toBeLessThan(400)
    expect(made.store.updates.at(-1)!.outcome).toBe('failed')
    made.bank.provider.adapter = read
    await prompt(made.deps, made.id)
    await settleInTime(made)
    expect(made.connection().state).toBe('active')
  })

  it('uses a refresh token once when a read fails just after renewing', async () => {
    const made = await setup()
    await made.away(120)
    made.store.stopped = true
    await made.settle()
    made.store.stopped = false
    made.clock.at += 6 * 3_600_000
    made.bank.refuse('transactions', 'failed')
    made.bank.forget()
    await prompt(made.deps, made.id)
    await made.settle()
    expect(made.bank.asked().filter(what => what === 'renew')).toHaveLength(1)
    expect(made.connection().state).toBe('active')
  })

  it('doesn’t call a stretch missing because renewing was refused', async () => {
    const made = await setup()
    await made.away(120)
    made.connection().tokens!.expiresAt = new Date(made.clock.at + 3_600_000).toISOString()
    made.bank.refuse('renew', 'approve-again')
    await made.settle()
    expect(made.connection().state).toBe('needs-approval')
    expect(made.store.accounts.every(row => !row.missing)).toBe(true)
  })

  it('notices an approval given after the access lapsed', async () => {
    const made = await setup()
    made.bank.approveAt('2099-01-01T00:00:00Z')
    await made.store.setState(made.id, 'needs-approval')
    await made.approve(await approveAgain(made.deps, ada, made.id))
    made.chained.length = 0
    made.clock.at += 31 * 3_600_000
    made.bank.approveAt(new Date(made.clock.at - 60_000).toISOString())
    await carryOn(made.deps, { connectionId: made.id })
    await made.settle()
    expect(made.connection().state).toBe('active')
  })

  it('asks less often for an approval when told to slow down', async () => {
    const made = await setup()
    made.bank.approveAt('2099-01-01T00:00:00Z')
    await made.store.setState(made.id, 'needs-approval')
    made.bank.refuse('accounts', 'limited', 100)
    made.bank.forget()
    await made.approve(await approveAgain(made.deps, ada, made.id))
    expect(made.bank.asked().filter(what => what === 'accounts').length).toBeLessThan(6)
  })
})
