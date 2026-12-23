import { describe, expect, it } from 'vitest'
import { BANKS, connected } from './commonBanks.ts'
import { carryOn, prompt } from './catchUp.ts'
import { approveAgain, completeReturn } from './connect.ts'
import { refreshConnection } from './refresh.ts'
import { ada, ben } from './testing.ts'

const HOUR = 3_600_000
const DAY = 24 * HOUR

describe.each(BANKS)('refreshing a connection to %s', (_, bankFor) => {
  const setup = async () => {
    const made = await connected(bankFor)
    const reading = () => made.store.readings.filter(row => row.of.providerId === made.bank.potId).at(-1)
    const pot = () => made.store.pots.find(row => row.providerId === made.bank.potId)!
    const minutesAgo = (minutes: number) => new Date(made.clock.at - minutes * 60_000).toISOString()
    made.clock.at += HOUR
    made.bank.forget()
    return { ...made, reading, pot, minutesAgo, refresh: () => refreshConnection(made.deps, made.id) }
  }

  it('renews once when two start together, and the second is told it is busy', async () => {
    const { bank, clock, refresh, store } = await setup()
    clock.at += 6 * HOUR
    expect((await Promise.all([refresh(), refresh()])).sort()).toEqual(['busy', 'good'])
    // The second one asked for another refresh, which found nothing to renew.
    expect(bank.asked().filter(what => what === 'renew')).toHaveLength(1)
    expect(store.updates.at(-1)!.outcome).toBe('good')
  })

  it('renews before anything else when less than 25 hours are left, and not sooner', async () => {
    const { bank, clock, id, refresh, store } = await setup()
    await refresh()
    expect(bank.asked()).not.toContain('renew')
    clock.at = Date.parse(store.connections.get(id)!.tokens!.expiresAt) - 25 * HOUR + 1
    bank.forget()
    await refresh()
    expect(bank.asked()[0]).toBe('renew')
    expect(Date.parse(store.connections.get(id)!.tokens!.expiresAt) - clock.at).toBeGreaterThan(29 * HOUR)
  })

  it('leaves a lock that expires when it dies holding it, and the next one works', async () => {
    const { clock, refresh, store } = await setup()
    const release = store.releaseLock
    store.releaseLock = async () => { throw new Error('gone') }
    store.finishUpdate = (finish => async (...sent: Parameters<typeof finish>) => { store.finishUpdate = finish; void sent; throw new Error('gone') })(store.finishUpdate.bind(store))
    await refresh().catch(() => undefined)
    store.releaseLock = release
    expect(await refresh()).toBe('busy')
    clock.at += 121_000
    expect(await refresh()).toBe('good')
  })

  it('needs approval once renewing is refused, keeps the last readings and asks nothing more', async () => {
    const { bank, clock, id, reading, refresh, store } = await setup()
    clock.at += 6 * HOUR
    const before = structuredClone(reading())
    bank.refuse('renew', 'approve-again')
    expect(await refresh()).toBe('approve-again')
    expect(store.connections.get(id)!.state).toBe('needs-approval')
    expect(bank.asked()).toEqual(['renew'])
    expect(await refresh()).toBe('approve-again')
    expect(bank.asked()).toEqual(['renew'])
    expect(reading()).toEqual(before)
  })

  it('renews and tries again when the access has stopped working early', async () => {
    const { bank, refresh } = await setup()
    bank.refuse('accounts', 'signed-out')
    expect(await refresh()).toBe('good')
    expect(bank.asked().filter(what => what === 'renew')).toHaveLength(1)
  })

  it('flags a pot the bank no longer lists as closed, and keeps its rows', async () => {
    const { bank, pot, refresh, store } = await setup()
    const moves = store.moves.size
    bank.dropPot()
    expect(await refresh()).toBe('good')
    expect(pot().closed).toBe(true)
    expect(store.moves.size).toBe(moves)
  })

  it('leaves the same rows when run twice', async () => {
    const { bank, minutesAgo, refresh, store } = await setup()
    bank.move(1_100, minutesAgo(5))
    await refresh()
    const rows = () => structuredClone([store.accounts, store.pots, [...store.transactions], [...store.moves], store.readings.map(row => [row.of, row.pence, row.trueAt])])
    const before = rows()
    await refresh()
    expect(rows()).toEqual(before)
  })

  it('asks for balances after the transactions they must include', async () => {
    const { bank, refresh } = await setup()
    await refresh()
    const asked = bank.asked()
    expect(asked.lastIndexOf('balances')).toBeGreaterThan(asked.lastIndexOf('transactions'))
  })

  it.each(['transactions', 'balances'] as const)('stores neither a new move nor a new balance when %s fail', async what => {
    const { bank, minutesAgo, reading, refresh, store } = await setup()
    const before = structuredClone(reading())
    const id = bank.move(1_100, minutesAgo(5))
    // Every account's, so it doesn't matter which is read first.
    bank.refuse(what, 'failed', 5)
    expect(await refresh()).toBe('failed')
    expect(store.moves.has(id)).toBe(false)
    expect(reading()).toEqual(before)
  })

  it('passes a move made a second ago', async () => {
    const { bank, clock, pot, reading, refresh, store } = await setup()
    const id = bank.move(1_100, new Date(clock.at - 1_000).toISOString())
    await refresh()
    expect(store.moves.get(id)!.pence).toBe(1_100)
    expect(reading()!.pence).toBe(bank.potPence())
    expect([pot().unexplained, store.updates.at(-1)!.reread]).toEqual([0, false])
  })

  it('looks back once for money the bank never lists, records it, and looks again only when it changes', async () => {
    const { bank, pot, refresh, store } = await setup()
    bank.unlisted(200)
    await refresh()
    expect([pot().unexplained, store.updates.at(-1)!.reread]).toEqual([200, true])
    await refresh()
    expect([pot().unexplained, store.updates.at(-1)!.reread]).toEqual([200, false])
    bank.unlisted(50)
    await refresh()
    expect([pot().unexplained, store.updates.at(-1)!.reread]).toEqual([250, true])
  })

  it('finds a move missing from one answer in the next, with nobody asking', async () => {
    const { bank, minutesAgo, pot, refresh, store } = await setup()
    const id = bank.move(1_100, minutesAgo(5))
    bank.hide(id, 1)
    expect(await refresh()).toBe('good')
    expect(store.moves.has(id)).toBe(true)
    expect([pot().unexplained, store.updates.at(-1)!.reread]).toEqual([0, true])
  })

  it('clears what was unexplained once the move turns up', async () => {
    const { bank, minutesAgo, pot, refresh, store } = await setup()
    bank.hide(bank.move(1_100, minutesAgo(5)), 3)
    await refresh()
    expect(pot().unexplained).toBe(1_100)
    await refresh()
    expect([pot().unexplained, store.updates.at(-1)!.reread]).toEqual([0, false])
  })

  it('stores every move of three failed days once, on the next good refresh', async () => {
    const { bank, clock, minutesAgo, pot, refresh, store } = await setup()
    const ids: string[] = []
    for (let day = 0; day < 3; day += 1) {
      clock.at += DAY / 2
      ids.push(bank.move(700 + day, minutesAgo(1)))
      bank.refuse('accounts', 'failed')
      expect(await refresh()).toBe('failed')
      clock.at += DAY / 2
    }
    expect(await refresh()).toBe('good')
    expect(ids.map(id => store.moves.get(id)?.pence)).toEqual([700, 701, 702])
    expect(pot().unexplained).toBe(0)
  })

  it('keeps the last readings when limited, records it, and backs off for five minutes', async () => {
    const { bank, clock, reading, refresh, store } = await setup()
    const before = structuredClone(reading())
    bank.refuse('accounts', 'limited')
    expect(await refresh()).toBe('limited')
    expect(store.updates.at(-1)!.outcome).toBe('limited')
    expect(reading()).toEqual(before)
    bank.forget()
    expect(await refresh()).toBe('limited')
    expect(bank.asked()).toEqual([])
    clock.at += 5 * 60_000
    expect(await refresh()).toBe('good')
  })

  it.each([['a removed member', 'members'], ['a stopped household', 'stopped']])('makes no call for %s', async (_name, how) => {
    const { bank, refresh, store } = await setup()
    if (how === 'members') store.members.delete(ada.membershipId)
    else await store.stopSync(ben)
    expect(await refresh()).toBe('stopped')
    expect(bank.asked()).toEqual([])
  })

  it('writes nothing after being stopped half-way', async () => {
    const { bank, minutesAgo, refresh, store } = await setup()
    const id = bank.move(1_100, minutesAgo(5))
    const read = bank.provider.adapter
    bank.provider.adapter = access => { const adapter = read(access); return { ...adapter, balances: async (...sent) => { store.stopped = true; return adapter.balances(...sent) } } }
    // The provider is copied into the dependencies once, so this reaches the same object.
    await refresh()
    expect(store.moves.has(id)).toBe(false)
  })

  it('doesn’t put renewed access back on a connection that ended meanwhile, and ends it too', async () => {
    const { bank, clock, id, refresh, store } = await setup()
    clock.at += 6 * HOUR
    const read = bank.provider.adapter
    bank.provider.adapter = access => { const adapter = read(access); return { ...adapter, renew: async tokens => { const renewed = await adapter.renew(tokens); await store.endConnection(ada, id); return renewed } } }
    await refresh()
    expect(store.connections.get(id)!.tokens).toBeUndefined()
    expect(bank.asked()).toEqual(['renew', 'end'])
  })

  /** A refresh each day, renewing as it goes. */
  const days = async (made: Awaited<ReturnType<typeof setup>>, count: number) => {
    for (let day = 0; day < count; day += 1) { made.clock.at += DAY; expect(await made.refresh()).toBe('good') }
  }

  it('reads everything an account missed while the bank left it out', async () => {
    const made = await setup()
    made.bank.away(true)
    await days(made, 4)
    const id = made.bank.spend(1_234, made.minutesAgo(3 * 24 * 60))
    await days(made, 6)
    made.bank.away(false)
    await days(made, 1)
    expect(made.store.transactions.get(id)?.pence).toBe(-1_234)
  })

  it('reads 89 days of an account that first appears later', async () => {
    const made = await setup()
    const joint = made.store.accounts.find(row => row.joint)!
    made.store.accounts = made.store.accounts.filter(row => row !== joint)
    made.store.transactions.clear(); made.store.moves.clear()
    const id = made.bank.spend(1_234, made.minutesAgo(80 * 24 * 60))
    await made.refresh()
    expect(made.store.transactions.has(id)).toBe(true)
  })

  it('reads the last of an account that has just closed, once, and isn’t held up if it can’t', async () => {
    for (const refused of [false, true]) {
      const made = await setup()
      const id = made.bank.spend(1_234, made.minutesAgo(30))
      made.bank.close()
      // The other account is read too, so both are refused at once.
      if (refused) made.bank.refuse('transactions', 'failed', 9)
      await made.refresh()
      expect(made.store.transactions.has(id)).toBe(!refused)
      expect(made.store.accounts.find(row => row.joint)!.closed).toBe(true)
    }
  })

  it('leaves a new sign-in alone when it lands while a refresh is running', async () => {
    const made = await setup()
    const read = made.bank.provider.adapter
    let signedIn = false
    made.bank.provider.adapter = access => { const adapter = read(access); return { ...adapter, balances: async (...sent) => {
      const answer = await adapter.balances(...sent).catch(() => [])
      if (!signedIn) {
        signedIn = true
        made.bank.approveAt(new Date(made.clock.at + 30_000).toISOString())
        const address = await approveAgain(made.deps, ada, made.id) as { address: string }
        const { connectionId } = await completeReturn(made.deps, { state: new URL(address.address).searchParams.get('state')!, code: made.bank.potId.startsWith('made-up') ? 'made-up' : 'code-ada' })
        expect(await carryOn(made.deps, { connectionId: connectionId! })).toBe('busy')
      }
      return answer
    } } }
    await prompt(made.deps, made.id)
    await made.settle()
    expect(made.store.connections.get(made.id)!.state).toBe('active')
  })
})
