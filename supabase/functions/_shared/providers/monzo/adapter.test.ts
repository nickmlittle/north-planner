import { describe, expect, it } from 'vitest'
import { monzoAdapter } from './adapter.ts'
import { ADA, BEN, DAY, JOINT, NOW, PERSONAL, answer, busyMonzo, daysAgo, fakeMonzo, movePotToPot, moveToPot, pay, sendPotToPot, sendToPot, spendFromPot } from './fixtures.ts'
import type { TransactionBatch } from '../types.ts'

const adapterFor = (bank: ReturnType<typeof fakeMonzo>) => monzoAdapter(answer(bank), () => new Date(bank.now))
const batch = (result: Awaited<ReturnType<ReturnType<typeof adapterFor>['transactions']>>): TransactionBatch => {
  if ('refused' in result) throw new Error(result.refused)
  return result
}
const since = daysAgo(89)

describe('Monzo accounts, pots and balances', () => {
  it('reads both accounts, who owns them and which is joint', async () => {
    const bank = fakeMonzo()
    bank.accounts.push({ id: 'acc_other', type: 'uk_something_new', currency: 'GBP', closed: false, owners: [] })
    expect(await adapterFor(bank).accounts()).toEqual([
      { providerId: PERSONAL, kind: 'current', currency: 'GBP', joint: false, closed: false, ownerProviderIds: [ADA] },
      { providerId: JOINT, kind: 'current', currency: 'GBP', joint: true, closed: false, ownerProviderIds: [ADA, BEN] },
    ])
  })

  it('reads an account’s pots, closed ones and ones with a card included', async () => {
    const bank = fakeMonzo()
    bank.pots[0]!.deleted = true
    const adapter = adapterFor(bank)
    const [personal] = await adapter.accounts()
    expect(await adapter.pots(personal!)).toEqual([
      { providerId: 'pot_holiday', accountProviderId: PERSONAL, name: 'Holiday', closed: true, spentFromDirectly: false },
      { providerId: 'pot_lunch', accountProviderId: PERSONAL, name: 'Lunches', closed: false, spentFromDirectly: true },
    ])
  })

  it('reads the balance without pots, and asks for the pots again', async () => {
    const bank = busyMonzo()
    const adapter = adapterFor(bank)
    const [personal] = await adapter.accounts()
    const pots = await adapter.pots(personal!)
    bank.pots[0]!.balance += 100
    bank.pots.push({ ...bank.pots[0]!, id: 'pot_new_since', balance: 5 })
    expect(await adapter.balances(personal!, pots)).toEqual([
      { of: { kind: 'account', providerId: PERSONAL }, pence: bank.balances[PERSONAL], currency: 'GBP', trueAt: NOW },
      { of: { kind: 'pot', providerId: 'pot_holiday' }, pence: 20_100, currency: 'GBP', trueAt: NOW },
      { of: { kind: 'pot', providerId: 'pot_lunch' }, pence: 5_150, currency: 'GBP', trueAt: NOW },
    ])
  })

  it.each([
    [403, 'forbidden.insufficient_permissions', 'not-approved'], [403, 'forbidden.verification_required', 'approve-again'],
    [401, 'unauthorized.bad_access_token', 'signed-out'], [429, 'too_many_requests', 'limited'], [500, 'internal', 'failed'], [403, 'forbidden.other', 'failed'],
  ])('turns %i %s into %s, without the bank’s words', async (status, code, reason) => {
    const bank = fakeMonzo()
    bank.interrupt.push({ path: '/accounts', status, code })
    const error = await adapterFor(bank).accounts().catch((caught: unknown) => caught)
    expect(error).toMatchObject({ reason })
    expect(String(error)).not.toContain('Words from the bank')
  })

  it('refuses an answer it can’t read rather than leaving part of it out', async () => {
    const bank = fakeMonzo()
    pay(bank, PERSONAL, 12.5, daysAgo(2))
    expect(await adapterFor(bank).transactions(PERSONAL, since, NOW)).toEqual({ refused: 'failed' })
    bank.balances[PERSONAL] = Number.NaN
    const [personal] = await adapterFor(bank).accounts()
    await expect(adapterFor(bank).balances(personal!, [])).rejects.toMatchObject({ reason: 'failed' })
  })
})

describe('Monzo transactions and moves', () => {
  it('returns every transaction once from three pages whose IDs are out of time order', async () => {
    const bank = fakeMonzo()
    const made = Array.from({ length: 250 }, (_, index) => pay(bank, PERSONAL, -(index + 1), daysAgo(80, index * 60_000)))
    const { transactions, next } = batch(await adapterFor(bank).transactions(PERSONAL, since, NOW))
    expect(transactions).toHaveLength(250)
    expect(new Set(transactions.map(row => row.providerId))).toEqual(new Set(made.map(row => row.id)))
    expect(next).toBeUndefined()
    expect(bank.calls).toHaveLength(3)
    expect(bank.calls.every(call => call.query.since && call.query.before && call.query.limit === '100')).toBe(true)
  })

  it('stops after 20 pages and says where to carry on', async () => {
    const bank = fakeMonzo()
    for (let index = 0; index < 2_050; index += 1) pay(bank, PERSONAL, -1, daysAgo(80, index * 60_000))
    const adapter = adapterFor(bank)
    const first = batch(await adapter.transactions(PERSONAL, since, NOW))
    expect(bank.calls).toHaveLength(20)
    const second = batch(await adapter.transactions(PERSONAL, first.next!, NOW))
    expect(new Set([...first.transactions, ...second.transactions].map(row => row.providerId)).size).toBe(2_050)
    expect(second.next).toBeUndefined()
  })

  it('reads years in pieces the bank allows', async () => {
    const bank = fakeMonzo()
    bank.approvedAt = NOW
    for (const days of [2_400, 1_000, 301, 300, 299, 2]) pay(bank, PERSONAL, -days, daysAgo(days))
    const { transactions } = batch(await adapterFor(bank).transactions(PERSONAL, daysAgo(2_500), NOW))
    expect(transactions.map(row => -row.pence)).toEqual([2_400, 1_000, 301, 300, 299, 2])
    expect(bank.calls).toHaveLength(9)
  })

  it('keeps what arrived when a later page is refused, and then gives the refusal', async () => {
    const bank = fakeMonzo()
    for (let index = 0; index < 150; index += 1) pay(bank, PERSONAL, -1, daysAgo(80, index * 60_000))
    let asked = 0
    bank.interrupt.push({ path: '/transactions', status: 429, when: () => ++asked === 2 })
    const adapter = adapterFor(bank)
    const first = batch(await adapter.transactions(PERSONAL, since, NOW))
    expect(first.transactions).toHaveLength(100)
    expect(first.next).toBe(first.transactions.at(-1)!.at)
    expect(batch(await adapter.transactions(PERSONAL, first.next!, NOW)).transactions).toHaveLength(51)
  })

  it.each([['user', 'person'], ['coin_jar', 'round-up'], ['committed_spending', 'bill'], ['salary_sorter', 'salary-sorter'], ['something_new', 'other']])(
    'labels a %s transfer %s', async (trigger, label) => {
      const bank = fakeMonzo()
      moveToPot(bank, 'pot_bills', -4_200, daysAgo(3), { trigger })
      const { moves } = batch(await adapterFor(bank).transactions(JOINT, since, NOW))
      expect(moves).toMatchObject([{ accountProviderId: JOINT, potProviderId: 'pot_bills', pence: -4_200, at: daysAgo(3), label, fromOtherAccount: false }])
      expect(moves[0]).not.toHaveProperty('pairId')
    })

  it('joins both halves of a pot-to-pot transfer', async () => {
    const bank = fakeMonzo()
    movePotToPot(bank, 'pot_bills', 'pot_food', 1_500, daysAgo(3), 'pair-9')
    const { moves } = batch(await adapterFor(bank).transactions(JOINT, since, NOW))
    expect(moves.map(move => [move.potProviderId, move.pence, move.pairId])).toEqual([['pot_bills', -1_500, 'pair-9'], ['pot_food', 1_500, 'pair-9']])
  })

  it('counts a deposit from another account as a move into the pot, and keeps who sent it', async () => {
    const bank = fakeMonzo()
    sendToPot(bank, 'pot_food', 7_500, daysAgo(3), BEN)
    const { moves } = batch(await adapterFor(bank).transactions(JOINT, since, NOW))
    expect(moves).toMatchObject([{ potProviderId: 'pot_food', pence: 7_500, fromOtherAccount: true, byProviderUserId: BEN }])
  })

  it('counts the half that arrived from a pot in another account as from another account', async () => {
    const bank = fakeMonzo()
    movePotToPot(bank, 'pot_bills', 'pot_food', 1_500, daysAgo(4), 'pair-here')
    sendPotToPot(bank, 'pot_holiday', 'pot_food', 2_600, daysAgo(3), 'pair-across', BEN)
    const { moves } = batch(await adapterFor(bank).transactions(JOINT, since, NOW))
    expect(moves.map(move => [move.pence, move.pairId, move.fromOtherAccount])).toEqual([[-1_500, 'pair-here', false], [1_500, 'pair-here', false], [2_600, 'pair-across', true]])
    expect(moves[2]).toMatchObject({ byProviderUserId: BEN })
    const sent = batch(await adapterFor(bank).transactions(PERSONAL, since, NOW))
    expect(sent.moves).toMatchObject([{ potProviderId: 'pot_holiday', pence: -2_600, pairId: 'pair-across', fromOtherAccount: false }])
  })

  it('keeps a declined transaction, which moves nothing', async () => {
    const bank = fakeMonzo()
    moveToPot(bank, 'pot_food', 900, daysAgo(3), { trigger: 'user' }, { decline_reason: 'OTHER' })
    const { moves, transactions } = batch(await adapterFor(bank).transactions(JOINT, since, NOW))
    expect(moves).toEqual([])
    expect(transactions).toMatchObject([{ declined: true }])
  })

  it('makes one move of a transfer that is in the account’s list and in the pot’s own', async () => {
    const bank = fakeMonzo()
    moveToPot(bank, 'pot_lunch', 6_000, daysAgo(5))
    spendFromPot(bank, 'pot_lunch', 850, daysAgo(4))
    const adapter = adapterFor(bank)
    const account = batch(await adapter.transactions(PERSONAL, since, NOW))
    expect(account.moves).toHaveLength(1)
    expect(account.potLists).toEqual([{ potProviderId: 'pot_lunch', listId: 'acc_list_pot_lunch' }])
    const own = batch(await adapter.transactions(account.potLists[0]!.listId, since, NOW))
    expect(own.moves).toEqual([])
    expect(own.transactions.map(row => row.pence)).toEqual([6_000, -850])
  })

  it('keeps only the fields North uses', async () => {
    const bank = fakeMonzo()
    pay(bank, PERSONAL, -1_235, daysAgo(2), { settled: '', counterparty: { account_number: '00000000', sort_code: '000000' }, notes: 'private' })
    const { transactions } = batch(await adapterFor(bank).transactions(PERSONAL, since, NOW))
    expect(transactions).toEqual([{
      providerId: expect.any(String), listProviderId: PERSONAL, at: daysAgo(2), pence: -1_235, currency: 'GBP', declined: false,
      description: 'CORNER SHOP', merchantName: 'Corner Shop', providerKind: 'mastercard', byProviderUserId: ADA,
    }])
  })

  it('adds up to the bank’s balances', async () => {
    const bank = busyMonzo()
    const adapter = adapterFor(bank)
    for (const id of [PERSONAL, JOINT]) {
      const { transactions, moves } = batch(await adapter.transactions(id, since, NOW))
      expect(transactions.filter(row => !row.declined).reduce((sum, row) => sum + row.pence, 0)).toBe(bank.balances[id])
      for (const held of bank.pots.filter(row => row.current_account_id === id && !row.has_virtual_cards)) {
        expect(moves.filter(move => move.potProviderId === held.id).reduce((sum, move) => sum + move.pence, 0)).toBe(held.balance)
      }
    }
  })
})

describe('renewing access to Monzo', () => {
  const tokens = { access: 'access-0', refresh: 'refresh-0', expiresAt: NOW }

  it('sends the refresh token once and returns the new pair', async () => {
    const bank = fakeMonzo()
    expect(await adapterFor(bank).renew(tokens)).toEqual({ access: 'access-1', refresh: 'refresh-1', expiresAt: new Date(Date.parse(NOW) + 107_999_000).toISOString() })
    expect(bank.calls.map(call => call.form)).toEqual([{ grant_type: 'refresh_token', refresh_token: 'refresh-0' }])
    expect(Date.parse(NOW) + 1.25 * DAY).toBeGreaterThan(Date.parse(NOW) + 107_999_000)
  })

  it('needs a new approval once the refresh token is refused, or where there is none', async () => {
    const bank = fakeMonzo()
    expect(await adapterFor(bank).renew({ ...tokens, refresh: 'refresh-old' })).toEqual({ refused: 'approve-again' })
    expect(await adapterFor(bank).renew({ access: 'access-0', expiresAt: NOW })).toEqual({ refused: 'approve-again' })
    expect(bank.calls).toHaveLength(1)
  })

  it.each([[500, 'internal'], [0, ''], [429, 'too_many_requests'], [401, 'unauthorized.bad_client']])('only fails on %i %s, which a new approval wouldn’t mend', async (status, code) => {
    const bank = fakeMonzo()
    bank.interrupt.push({ path: '/oauth2/token', status, code })
    expect(await adapterFor(bank).renew(tokens)).toEqual({ refused: 'failed' })
  })
})

it('knows North’s own moves by the key at the end of either field, and nobody else’s', async () => {
  const bank = fakeMonzo(), key = 'north-0b9d1a52-3c4e-4f60-8a7b-112233445566-1', at = daysAgo(1)
  const given: [Record<string, unknown>, Record<string, unknown>][] = [
    [{ external_id: `user_ada:${key}` }, {}], [{}, { dedupe_id: `pot_food:acc_joint:deposit:user_ada:${key}` }], [{ external_id: 'user_ada:something-else' }, {}], [{ external_id: `${key}:x` }, {}], [{}, {}],
  ]
  for (const [metadata, more] of given) moveToPot(bank, 'pot_food', 100, at, { trigger: 'user', ...metadata }, more)
  const { moves } = batch(await adapterFor(bank).transactions(JOINT, since, NOW))
  expect(moves.map(move => move.key)).toEqual([key, key, undefined, undefined, undefined])
})
