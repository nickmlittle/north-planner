import { describe, expect, it } from 'vitest'
import { approveAgain, completeReturn, connect, watchForApproval } from './connect.ts'
import { NOW, answer, busyMonzo } from './providers/monzo/fixtures.ts'
import { monzoProvider } from './providers/monzo/provider.ts'
import { ada, ben, testClock, testDeps } from './testing.ts'

const MINUTE = 60_000

function setup() {
  const bank = busyMonzo()
  const clock = testClock(NOW)
  const provider = monzoProvider({ clientId: 'client-north', returnAddress: 'https://functions.example/return', now: clock.now, callWith: access => answer(bank, () => access ?? '') })
  const rest = testDeps(provider, clock, 'monzo')
  const stateOf = (result: Awaited<ReturnType<typeof connect>>) => 'address' in result ? new URL(result.address).searchParams.get('state')! : ''
  const signedIn = async () => {
    const { connectionId: id } = await completeReturn(rest.deps, { state: stateOf(await connect(rest.deps, ada, 'monzo')), code: 'code-ada' })
    return id!
  }
  const watch = async (connectionId: string, until = clock.at + 10 * MINUTE) => {
    const holder = rest.deps.random()
    await rest.store.takeLock({ connectionId, holder }, 120)
    const watched = await watchForApproval(rest.deps, { connectionId, holder }, new Date(until).toISOString())
    await rest.store.releaseLock({ connectionId, holder })
    return watched
  }
  return { bank, clock, stateOf, signedIn, watch, ...rest }
}

describe('connecting', () => {
  it('sends the signed-in adult to Monzo with a one-time state and North’s fixed address', async () => {
    const { deps, store } = setup()
    const result = await connect(deps, ada, 'monzo')
    const address = new URL('address' in result ? result.address : '')
    expect(address.origin).toBe('https://auth.monzo.com')
    expect(Object.fromEntries(address.searchParams)).toEqual({ client_id: 'client-north', redirect_uri: 'https://functions.example/return', response_type: 'code', state: expect.any(String) })
    const [made] = [...store.connections.values()]
    expect(made).toMatchObject({ membershipId: ada.membershipId, state: 'awaiting-approval' })
    expect(made!.stateHash).not.toBe(address.searchParams.get('state'))
  })

  it('refuses anyone without an active membership, a stopped household and an unknown provider, and creates nothing', async () => {
    const { deps, store } = setup()
    store.members.delete(ben.membershipId)
    expect(await connect(deps, ben, 'monzo')).toEqual({ refused: 'unavailable' })
    expect(await connect(deps, ada, 'nowhere')).toEqual({ refused: 'unavailable' })
    store.stopped = true
    expect(await connect(deps, ada, 'monzo')).toEqual({ refused: 'stopped' })
    expect(store.connections.size).toBe(0)
  })
})

describe('coming back from Monzo', () => {
  it('stores the tokens and waits for approval in the app', async () => {
    const { store, signedIn } = setup()
    const made = store.connections.get(await signedIn())!
    expect(made).toMatchObject({ state: 'awaiting-approval', providerUserId: 'user_ada', tokens: { access: 'access-1', refresh: 'refresh-1' } })
  })

  it('stores nothing for an unknown state, a used one or one 15 minutes old', async () => {
    const { bank, clock, deps, store, stateOf } = setup()
    const state = stateOf(await connect(deps, ada, 'monzo'))
    expect(await completeReturn(deps, { state: 'made-up', code: 'code-ada' })).toEqual({})
    clock.at += 15 * MINUTE
    expect(await completeReturn(deps, { state, code: 'code-ada' })).toEqual({})
    const again = stateOf(await connect(deps, ada, 'monzo'))
    clock.at += 15 * MINUTE - 1
    const { connectionId: id } = await completeReturn(deps, { state: again, code: 'code-ada' })
    expect(await completeReturn(deps, { state: again, code: 'code-ada' })).toEqual({})
    expect(store.connections.get(id!)!.version).toBe(1)
    expect(bank.tokensIssued).toBe(1)
  })

  it('stores nothing when Monzo refuses the code, or sent none', async () => {
    const { deps, store, stateOf } = setup()
    expect(await completeReturn(deps, { state: stateOf(await connect(deps, ada, 'monzo')), code: 'wrong' })).toEqual({})
    expect(await completeReturn(deps, { state: stateOf(await connect(deps, ada, 'monzo')) })).toEqual({})
    expect([...store.connections.values()][0]!.tokens).toBeUndefined()
  })
})

describe('waiting for approval', () => {
  it('looks every 2 seconds, and catches up as soon as accounts can be read', async () => {
    const { bank, clock, store, signedIn, watch } = setup()
    delete bank.approvedAt
    const id = await signedIn()
    const started = clock.at
    const sleep = clock.now
    // The person approves 20 seconds in.
    Object.defineProperty(bank, 'approvedAt', { get: () => sleep().getTime() >= started + 20_000 ? NOW : undefined })
    expect(await watch(id)).toBe('approved')
    expect(clock.at - started).toBe(20_000)
    expect(store.connections.get(id)).toMatchObject({ state: 'catching-up', approvalEndsOn: '2027-06-08' })
    expect(store.pots.map(pot => pot.name)).toEqual(['Holiday', 'Lunches', 'Bills', 'Food'])
  })

  it('stays waiting while Monzo says it isn’t approved, for as long as it was told to look', async () => {
    const { bank, clock, store, signedIn, watch } = setup()
    delete bank.approvedAt
    const id = await signedIn()
    const until = clock.at + 30_000
    expect(await watch(id, until)).toBe('waiting')
    expect(clock.at).toBeGreaterThanOrEqual(until)
    expect(store.connections.get(id)!.state).toBe('awaiting-approval')
    expect(store.accounts).toEqual([])
  })

  it('hands over before the server’s time limit when there is longer to wait', async () => {
    const { bank, clock, signedIn, watch } = setup()
    delete bank.approvedAt
    const id = await signedIn()
    const started = clock.at
    expect(await watch(id)).toBe('more')
    expect(clock.at - started).toBeLessThanOrEqual(110_000)
  })

  it('stops asking the moment the household is stopped', async () => {
    const { bank, store, signedIn, watch } = setup()
    const id = await signedIn()
    bank.calls.length = 0
    store.stopped = true
    expect(await watch(id)).toBe('waiting')
    expect(bank.calls).toEqual([])
  })
})

describe('approving again', () => {
  it('keeps the connection and replaces its tokens', async () => {
    const { deps, store, stateOf, signedIn, watch } = setup()
    const id = await signedIn()
    await watch(id)
    const accounts = structuredClone(store.accounts)
    await store.setState(id, 'needs-approval')
    await completeReturn(deps, { state: stateOf(await approveAgain(deps, ada, id)), code: 'code-ada' })
    expect(await watch(id)).toBe('approved')
    expect(store.connections.size).toBe(1)
    expect(store.connections.get(id)!.tokens!.access).toBe('access-2')
    expect(store.accounts).toEqual(accounts)
  })

  it('refuses a different person’s approval, stores nothing and ends the access they gave', async () => {
    const { bank, deps, store, stateOf, signedIn } = setup()
    const id = await signedIn()
    const before = structuredClone(store.connections.get(id)!.tokens)
    expect(await completeReturn(deps, { state: stateOf(await approveAgain(deps, ada, id)), code: 'code-ben' })).toEqual({ otherSignIn: true })
    expect(store.connections.get(id)!.tokens).toEqual(before)
    expect(bank.calls.at(-1)).toMatchObject({ method: 'POST', path: '/oauth2/logout' })
  })

  it('refuses a person whose bank another adult has already connected, and ends that access', async () => {
    const { bank, deps, store, stateOf, signedIn } = setup()
    await signedIn()
    const state = stateOf(await connect(deps, ben, 'monzo'))
    expect(await completeReturn(deps, { state, code: 'code-ada' })).toEqual({ otherSignIn: true })
    expect([...store.connections.values()].find(row => row.membershipId === ben.membershipId)!.tokens).toBeUndefined()
    expect(bank.calls.at(-1)).toMatchObject({ path: '/oauth2/logout' })
  })

  it('refuses when none of the accounts found are the ones it has', async () => {
    const { bank, store, signedIn, watch } = setup()
    const id = await signedIn()
    await watch(id)
    await store.setState(id, 'awaiting-approval')
    bank.accounts = [{ ...bank.accounts[0]!, id: 'acc_stranger' }]
    expect(await watch(id)).toBe('refused')
    expect(store.connections.get(id)!.state).toBe('needs-approval')
    expect(store.accounts).toHaveLength(2)
  })

  it('is only for the connection’s owner', async () => {
    const { deps, signedIn } = setup()
    expect(await approveAgain(deps, ben, await signedIn())).toEqual({ refused: 'unavailable' })
  })
})

it('logs what happened with no token, code, name or provider ID', async () => {
  const { logged, signedIn, watch } = setup()
  await watch(await signedIn())
  expect(logged.length).toBeGreaterThan(1)
  expect(logged.join('\n')).not.toMatch(/access-|refresh-|code-|user_|acc_|pot_|Holiday/)
})
