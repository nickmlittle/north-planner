import { expect, it } from 'vitest'
import { baselineDocument, baselineWithMainPot } from '../test/baseline'
import { readingOf } from '../domain/accountData'
import { accountDataFor, lastGoodFor, linkedOnly, linkedPots, moveEnds, placeAt, refreshable, undoable, waitingSetup } from './bankRows'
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
    { id: 'pot-bills', accountId: 'joint', provider: 'made-up', name: 'Bills', closed: false, spentFromDirectly: false, unexplainedPence: 40, northPotId: 'bills', countsFrom: '2026-11-01T10:00:00+01:00', movedBeforePence: 300, heldAtStartPence: 700, uncountedTicks: [{ month: '2026-11', stepKey: 'household:move:bills' }] },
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
    { potId: 'bills', provider: 'made-up', sourceId: 'pot-bills', countsFrom: '2026-11-01T09:00:00.000Z', movedBeforePence: 300, heldAtStartPence: 700, unexplainedPence: 40, uncountedTicks: [{ month: '2026-11', stepKey: 'household:move:bills' }] },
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

it('gives a source closed at the bank as closed when it was last read, with its last reading kept and holding nothing', () => {
  const main = baselineWithMainPot('groceries'), pot = main.budget.pots.find(row => row.id === 'groceries')!
  const shut = (rows: AccountRows): AccountRows => ({ ...rows, accounts: rows.accounts.map(row => ({ ...row, closed: true, ...row.joint ? { northAccountId: pot.accountId, countsFrom: '2026-11-01T09:00:00Z' } : {} })), pots: rows.pots.map(row => ({ ...row, closed: true })) })
  const later = { ...rows, connections: rows.connections.map(row => ({ ...row, lastGoodUpdateAt: '2026-11-10T11:00:00+00:00' })) }, data = accountDataFor(shut(later), main)
  expect(data.links.map(row => [row.potId, row.closedAt])).toEqual([['groceries', '2026-11-10T11:00:00.000Z'], ['bills', '2026-11-10T11:00:00.000Z'], ['ben-spend', '2026-11-10T11:00:00.000Z']])
  expect(['groceries', 'bills'].map(id => readingOf(data, id)?.pence)).toEqual([0, 0])
  // Never earlier than what it last held, even when nothing says when it was read.
  expect(accountDataFor(shut({ ...rows, connections: [] }), main).links.map(row => row.closedAt)).toEqual(['2026-11-10T09:00:00.000Z', '2026-11-10T09:00:00.000Z', '2026-11-01T09:00:00.000Z'])
  expect(accountDataFor(rows, main).links.every(row => row.closedAt === undefined)).toBe(true)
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

it('gives each linked pot the connection that feeds it, as freshness reads it', () => {
  const asked = (more: Partial<AccountRows['connections'][number]>, bank: Partial<Parameters<typeof linkedPots>[0]> = {}, membershipId = 'membership-ada') =>
    linkedPots({ rows: { ...rows, connections: [{ ...rows.connections[0]!, ...more }, rows.connections[1]!] }, refresh: 'idle', outcomes: {}, ...bank }, document, membershipId)
  expect(asked({ approvalEndsOn: '2026-11-20' })).toEqual([
    { potId: 'bills', provider: 'made-up', connection: { id: 'of-ada', ownerId: 'ada', lastGoodAt: '2026-11-10T09:00:00.000Z', approvalEndsOn: '2026-11-20' } },
    { potId: 'ben-spend', provider: 'made-up', connection: { id: 'of-ben', ownerId: 'ben', lastGoodAt: '2026-11-08T06:30:00.500Z' } },
  ])
  expect(asked({ state: 'needs-approval' })[0]!.connection).toMatchObject({ needsApproval: true })
  expect(asked({ state: 'awaiting-approval' })[0]!.connection).toMatchObject({ needsApproval: true })
  expect(asked({ failing: true })[0]!.connection).toMatchObject({ failing: true })
  expect(asked({ state: 'failed' })[0]!.connection).toMatchObject({ failing: true })
  expect(asked({ state: 'ended' })[0]).toEqual({ potId: 'bills', provider: 'made-up' })
  expect(linkedPots({ rows: null, refresh: 'idle', outcomes: {} }, document, 'membership-ada')).toEqual([])
})

it('says a connection is being asked, or didn’t answer, only when this adult’s asking reaches it', () => {
  const refreshOf = (refresh: 'running' | 'failed', membershipId: string, outcomes: Record<string, 'good' | 'failed'> = {}, stopped?: AccountRows['stopped']) =>
    linkedPots({ rows: { ...rows, ...stopped ? { stopped } : {} }, refresh, outcomes }, document, membershipId).map(pot => pot.connection!.refresh)
  // Ben's own connection isn't Ada's to refresh; hers feeds the joint account, so it's his too.
  expect(refreshOf('running', 'membership-ada')).toEqual(['running', undefined])
  expect(refreshOf('failed', 'membership-ben')).toEqual(['failed', 'failed'])
  expect(refreshOf('failed', 'membership-ben', { 'of-ben': 'good', 'of-ada': 'failed' })).toEqual(['failed', undefined])
  expect(refreshOf('failed', 'membership-ada', {}, { at: '2026-11-10T09:00:00Z' })).toEqual(['failed', 'failed'])
})

it('has setup waiting only for the person who connected, once it has been read, until a pot is linked or they undo it', () => {
  const unlinked = { ...rows, pots: rows.pots.map(pot => { const copy = { ...pot }; delete copy.northPotId; delete copy.countsFrom; return copy }) }, first = (more: object) => ({ ...unlinked, connections: [{ ...unlinked.connections[0]!, ...more }] })
  expect(waitingSetup(unlinked, 'membership-ada')?.id).toBe('of-ada')
  expect(waitingSetup(unlinked, 'membership-someone')).toBeUndefined()
  expect(waitingSetup(rows, 'membership-ada')).toBeUndefined()
  // The other adult's linked pot comes without its account.
  expect(waitingSetup(rows, 'membership-ben')).toBeUndefined()
  expect(waitingSetup(first({ setupUndone: true }), 'membership-ada')).toBeUndefined()
  expect(waitingSetup(first({ state: 'catching-up' }), 'membership-ada')).toBeUndefined()
  expect(waitingSetup(first({ finishedSetup: { id: 's', finishedAt: '2026-11-02T09:00:00Z', canUndo: true } }), 'membership-ada')).toBeUndefined()
  expect(waitingSetup({ ...unlinked, stopped: { at: '2026-11-10T09:00:00Z' } }, 'membership-ada')).toBeUndefined()
})

it('counts for Undo only the pots the last setup linked', () => {
  const finished = { ...rows.connections[0]!, finishedSetup: { id: 's', finishedAt: '2026-11-05T09:00:00Z', canUndo: true } }
  const later = { ...rows, connections: [finished], pots: [...rows.pots, { ...rows.pots[0]!, id: 'pot-later', northPotId: 'groceries', countsFrom: '2026-11-04T09:00:00Z' }] }
  expect(undoable({ ...rows, connections: [finished] }, document, finished)?.pots).toBe(1)
  expect(undoable(later, document, finished)?.pots).toBe(1)
  expect(undoable(rows, document, rows.connections[0]!)).toBeUndefined()
})

it('says between which two sources a move goes, what the first holds, and whether this adult can have North make it', () => {
  const pot = (id: string, northPotId: string, accountId = 'joint') => ({ ...rows.pots[0]!, id, accountId, northPotId })
  const linked: AccountRows = {
    ...rows, pots: [rows.pots[0]!, pot('pot-amex', 'amex-pot'), { ...pot('pot-ada', 'ada-spend', 'own'), ownerAdultId: 'ada' }, rows.pots[1]!], accounts: rows.accounts.map(row => row.id === 'joint' ? { ...row, northAccountId: 'joint' } : row),
  }
  const to = (potId: string) => ({ kind: 'pot' as const, potId }), ada = { membershipId: 'membership-ada', adultId: 'ada' }, ben = { membershipId: 'membership-ben', adultId: 'ben' }
  const ways = (from: AccountRows, who = ada) => moveEnds(from, document, who, to('bills'), to('amex-pot')).way
  expect(moveEnds(linked, document, ada, to('bills'), to('amex-pot'))).toEqual({ from: { kind: 'pot', sourceId: 'pot-bills' }, to: { kind: 'pot', sourceId: 'pot-amex' }, held: { pence: 41000, at: '2026-11-10T10:00:00+01:00' }, way: 'open' })
  // A main balance is its account.
  expect(moveEnds(linked, document, ada, { kind: 'account', accountId: 'joint' }, to('amex-pot'))).toMatchObject({ from: { kind: 'account', sourceId: 'joint' }, held: { pence: 120000 }, way: 'open' })
  // One with no main pot in North isn't linked itself, and is found by the pot at the other end when that's in it.
  const unlinked = { ...linked, accounts: linked.accounts.map(({ northAccountId, ...row }) => { void northAccountId; return row }) }
  expect(moveEnds(unlinked, document, ada, { kind: 'account', accountId: 'joint' }, to('bills'))).toMatchObject({ from: { kind: 'account', sourceId: 'joint' }, to: { kind: 'pot', sourceId: 'pot-bills' }, way: 'open' })
  expect(moveEnds(unlinked, document, ada, to('bills'), { kind: 'account', accountId: 'joint' })).toMatchObject({ to: { kind: 'account', sourceId: 'joint' }, way: 'open' })
  expect(placeAt(unlinked, document, { kind: 'account', sourceId: 'joint' })).toEqual({ kind: 'account', accountId: 'joint' })
  expect(moveEnds(unlinked, document, ada, { kind: 'account', accountId: 'ada' }, to('bills')).way).toBe('not-linked')
  expect(moveEnds(linked, document, ada, to('ada-spend'), to('amex-pot')).way).toBe('across-accounts')
  expect(moveEnds(linked, document, ada, to('groceries'), to('amex-pot'))).toEqual({ way: 'not-linked' })
  expect(ways({ ...linked, pots: linked.pots.map(row => ({ ...row, closed: true })) })).toBe('not-linked')
  // Each goes through their own connection, whoever's feeds the account.
  expect(ways(linked, ben)).toBe('open')
  expect(ways({ ...linked, connections: linked.connections.slice(0, 1) }, ben)).toBe('theirs')
  expect(ways({ ...linked, connections: linked.connections.map(row => ({ ...row, state: 'needs-approval' as const })) })).toBe('approve-again')
  const own = { ...linked, accounts: linked.accounts.map(row => ({ ...row, joint: false, ownerAdultId: 'ada' })) }
  expect([ways(own), ways(own, ben)]).toEqual(['open', 'theirs'])
  expect(placeAt(linked, document, { kind: 'pot', sourceId: 'pot-amex' })).toEqual(to('amex-pot'))
  expect(placeAt(linked, document, { kind: 'account', sourceId: 'joint' })).toEqual({ kind: 'account', accountId: 'joint' })
  expect(placeAt(linked, document, { kind: 'pot', sourceId: 'gone' })).toBeUndefined()
})

it('takes nothing that was paid in just before for a move North made from the main balance', () => {
  const paidIn = move('n1', { afterPaymentIn: true, paymentInBy: 'ben' })
  expect(accountDataFor({ ...rows, moves: [paidIn] }, document).moves[0]).toMatchObject({ afterPaymentIn: true, paymentInBy: 'ben' })
  const [own] = accountDataFor({ ...rows, moves: [{ ...paidIn, byNorth: true }] }, document).moves
  expect(own).toMatchObject({ byNorth: true, afterPaymentIn: false })
  expect(own!.paymentInBy).toBeUndefined()
})
