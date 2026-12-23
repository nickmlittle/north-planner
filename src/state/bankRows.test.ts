import { expect, it } from 'vitest'
import { baselineDocument, baselineWithMainPot } from '../test/baseline'
import { accountDataFor, lastGoodFor, linkedOnly, refreshable } from './bankRows'
import type { AccountRows, MoveRow } from './accountsApi'

const move = (providerId: string, more: Partial<MoveRow> = {}): MoveRow => ({ accountId: 'joint', providerId, potId: 'pot-bills', pence: 2500, at: '2026-11-09T09:00:00+00:00', label: 'person', fromOtherAccount: false, afterPaymentIn: false, ...more })
const connection = (id: string, adultId: string, lastGoodUpdateAt?: string) => ({ id, membershipId: `membership-${adultId}`, adultId, provider: 'made-up', state: 'active' as const, signedIn: true, ...lastGoodUpdateAt ? { lastGoodUpdateAt } : {} })
const rows: AccountRows = {
  connections: [connection('of-ada', 'ada', '2026-11-10T09:00:00+00:00'), connection('of-ben', 'ben', '2026-11-08T07:30:00.5+01:00')],
  accounts: [
    { id: 'joint', provider: 'made-up', connectionId: 'of-ada', kind: 'current', currency: 'GBP', joint: true, closed: false },
    { id: 'own', provider: 'made-up', connectionId: 'of-ada', kind: 'current', currency: 'GBP', joint: false, closed: false, ownerAdultId: 'ada' },
  ],
  pots: [
    { id: 'pot-bills', accountId: 'joint', provider: 'made-up', name: 'Bills', closed: false, spentFromDirectly: false, unexplainedPence: 40, northPotId: 'bills', countsFrom: '2026-11-01T10:00:00+01:00', movedBeforePence: 300, heldAtStartPence: 700 },
    // Ben's own pot, linked. His account isn't, so it isn't listed.
    { id: 'pot-ben', accountId: 'of-bens', provider: 'made-up', ownerAdultId: 'ben', closed: false, spentFromDirectly: false, unexplainedPence: 0, northPotId: 'ben-spend', countsFrom: '2026-11-01T09:00:00Z' },
    { id: 'pot-private', accountId: 'own', provider: 'made-up', name: 'Private', ownerAdultId: 'ada', closed: false, spentFromDirectly: false, unexplainedPence: 0 },
  ],
  readings: [
    { kind: 'pot', sourceId: 'pot-bills', pence: 41000, currency: 'GBP', trueAt: '2026-11-09T09:00:00.123456+00:00', confirmedAt: '2026-11-10T10:00:00+01:00' },
    { kind: 'pot', sourceId: 'pot-private', pence: 99900, currency: 'GBP', trueAt: '2026-11-09T09:00:00Z', confirmedAt: '2026-11-10T09:00:00Z' },
    { kind: 'account', sourceId: 'joint', pence: 120000, currency: 'GBP', trueAt: '2026-11-09T09:00:00Z', confirmedAt: '2026-11-10T09:00:00Z' },
  ],
  moves: [move('m1')],
}
const document = baselineDocument()

it('gives a linked pot its link, reading and moves, with every time in the form North’s own records use', () => {
  const data = accountDataFor(rows, document)
  expect(data.links).toEqual([
    { potId: 'bills', provider: 'made-up', sourceId: 'pot-bills', countsFrom: '2026-11-01T09:00:00.000Z', movedBeforePence: 300, heldAtStartPence: 700, unexplainedPence: 40 },
    { potId: 'ben-spend', provider: 'made-up', sourceId: 'pot-ben', countsFrom: '2026-11-01T09:00:00.000Z', movedBeforePence: 0, heldAtStartPence: 0, unexplainedPence: 0 },
  ])
  expect(data.readings).toEqual([{ sourceId: 'pot-bills', pence: 41000, trueAt: '2026-11-09T09:00:00.123Z', confirmedAt: '2026-11-10T09:00:00.000Z' }])
  expect(data.moves).toEqual([{ sourceAccountId: 'joint', providerId: 'm1', sourcePotId: 'pot-bills', pence: 2500, at: '2026-11-09T09:00:00.000Z', label: 'person', fromOtherAccount: false, afterPaymentIn: false }])
})

it('carries who sent money, who paid it in, and what was agreed during setup', () => {
  const answer = { kind: 'planned', month: '2026-11', stepKey: 'ada:move:bills' }
  const { moves } = accountDataFor({ ...rows, moves: [
    move('sent', { fromOtherAccount: true, sentBy: 'ben', pairId: 'pair' }), move('passed-on', { afterPaymentIn: true, paymentInBy: 'ada' }),
    move('agreed', { accepted: true }), move('answered', { accepted: answer }), move('unreadable', { accepted: { kind: 'from-the-future' } }),
  ] }, document)
  expect(moves[0]).toMatchObject({ fromOtherAccount: true, sentBy: 'ben', pairId: 'pair' })
  expect(moves[1]).toMatchObject({ afterPaymentIn: true, paymentInBy: 'ada' })
  expect(moves[0]).not.toHaveProperty('accepted')
  // It was agreed that it counts, even when what it was can't be read.
  expect(moves.slice(2).map(row => row.accepted)).toEqual([true, answer, true])
})

it('links an account to its main pot, and to nothing while it has none', () => {
  const main = baselineWithMainPot('groceries'), pot = main.budget.pots.find(row => row.id === 'groceries')!
  const linked = { ...rows, accounts: [{ ...rows.accounts[0]!, northAccountId: pot.accountId, countsFrom: '2026-11-01T09:00:00Z' }] }
  expect(accountDataFor(linked, main).links[0]).toMatchObject({ potId: 'groceries', sourceId: 'joint' })
  expect(accountDataFor(linked, main).readings.map(row => row.pence)).toEqual([41000, 120000])
  expect(accountDataFor(linked, document).links.map(row => row.potId)).toEqual(['bills', 'ben-spend'])
})

it('leaves out a balance that isn’t in pounds', () => {
  expect(accountDataFor({ ...rows, readings: rows.readings.map(row => ({ ...row, currency: 'EUR' })) }, document).readings).toEqual([])
})

it('dates each linked pot by its own bank connection, and all of them by the oldest', () => {
  expect(lastGoodFor(rows, document, 'bills')).toBe('2026-11-10T09:00:00.000Z')
  expect(lastGoodFor(rows, document, 'ben-spend')).toBe('2026-11-08T06:30:00.500Z')
  expect(lastGoodFor(rows, document)).toBe('2026-11-08T06:30:00.500Z')
  expect(lastGoodFor(rows, document, 'groceries')).toBeUndefined()
  // One that has never been read has no age to give.
  expect(lastGoodFor({ ...rows, connections: [rows.connections[0]!, connection('of-ben', 'ben')] }, document)).toBeUndefined()
})

it('asks about the connections the server refreshes for this adult: their own, and any that feeds a joint account', () => {
  const ids = (membershipId: string, from = rows) => refreshable(from, membershipId).map(row => row.id)
  expect(ids('membership-ada')).toEqual(['of-ada'])
  expect(ids('membership-ben')).toEqual(['of-ada', 'of-ben'])
  expect(ids('membership-ada', { ...rows, connections: rows.connections.map(row => ({ ...row, state: 'ended' as const })) })).toEqual([])
  expect(ids('membership-ada', { ...rows, stopped: { at: '2026-11-10T09:00:00Z' } })).toEqual([])
})

it('keeps only what is linked, so a private pot never goes further than the screen it was read for', () => {
  const kept = linkedOnly(rows)
  expect(kept.pots.map(row => row.id)).toEqual(['pot-bills', 'pot-ben'])
  expect(kept.readings.map(row => row.sourceId)).toEqual(['pot-bills'])
  expect(JSON.stringify(kept)).not.toMatch(/Private|99900|120000/)
  expect(accountDataFor(kept, document)).toEqual(accountDataFor(rows, document))
  for (const potId of [undefined, 'bills', 'ben-spend']) expect(lastGoodFor(kept, document, potId)).toBe(lastGoodFor(rows, document, potId))
  expect(refreshable(kept, 'membership-ben')).toEqual(refreshable(rows, 'membership-ben'))
})
