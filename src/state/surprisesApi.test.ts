import { beforeEach, expect, it, vi } from 'vitest'
import { markSurprise, readSurprises, revealSurprise, setSurpriseDay } from './surprisesApi'

const backend = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }))
vi.mock('./supabase', () => ({ supabase: backend }))

const scope = { userId: 'user-1', householdId: 'household-1', membershipId: 'membership-1', adultId: 'ada' }
const accessArgs = { household_id: scope.householdId, expected_membership_id: scope.membershipId }
const ok = (data: unknown) => ({ data, error: null, status: 200 })
const done = { data: null, error: null, status: 204 }
const failed = (code: string, status = 400) => ({ data: null, error: { code }, status })

/** The marks table's query, answering each page asked for with the next of `results` and then with no rows, and noting what was asked. */
function table(...results: unknown[]) {
  const asked: { eq?: unknown[]; order: unknown[][]; range: unknown[][] } = { order: [], range: [] }
  let page = 0
  backend.from.mockImplementation(() => {
    const query = {
      select: () => query,
      eq: (...args: unknown[]) => { asked.eq = args; return query },
      order: (...args: unknown[]) => { if (!asked.range.length) asked.order.push(args); return query },
      range: (...args: unknown[]) => { asked.range.push(args); return query },
      then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => Promise.resolve(page < results.length ? results[page++] : ok([])).then(resolve, reject),
    }
    return query
  })
  return asked
}

const markRow = (index: number) => ({ transaction_id: `gift-${index}`, purchaser_adult_id: index % 2 ? 'ada' : 'ben', reveal_on: null, reveal_at: null, revealed_at: null })
const markRows = (from: number, to: number) => Array.from({ length: to - from }, (_, index) => markRow(from + index))

beforeEach(() => vi.resetAllMocks())

it('reads the household\'s marks, leaving out what isn\'t set', async () => {
  const asked = table(ok([
    { transaction_id: 'gift-1', purchaser_adult_id: 'ada', reveal_on: '2026-12-25', reveal_at: '2026-12-25T00:00:00+00:00', revealed_at: null },
    { transaction_id: 'gift-2', purchaser_adult_id: 'ben', reveal_on: null, reveal_at: null, revealed_at: '2026-12-01T09:30:00+00:00' },
    { transaction_id: 'gift-3', purchaser_adult_id: 'ada', reveal_on: null, reveal_at: null, revealed_at: null },
  ]))
  await expect(readSurprises(scope)).resolves.toEqual({
    kind: 'loaded',
    marks: [
      { transactionId: 'gift-1', purchaserId: 'ada', revealOn: '2026-12-25', revealAt: '2026-12-25T00:00:00+00:00' },
      { transactionId: 'gift-2', purchaserId: 'ben', revealedAt: '2026-12-01T09:30:00+00:00' },
      { transactionId: 'gift-3', purchaserId: 'ada' },
    ],
  })
  expect(backend.from.mock.calls).toEqual([['household_surprises'], ['household_surprises']])
  expect(asked.range).toEqual([[0, 499], [3, 502]])
  expect(asked.eq).toEqual(['household_id', scope.householdId])
  expect(backend.rpc).not.toHaveBeenCalled()
})

it('reads no marks as loaded', async () => {
  table(ok([]))
  await expect(readSurprises(scope)).resolves.toEqual({ kind: 'loaded', marks: [] })
})

it.each([
  ['a denied read', failed('42501', 403)],
  ['a server error', failed('XX000', 500)],
  ['an answer that isn\'t a list', ok({})],
  ['no answer', ok(null)],
  ['a row with no transaction', ok([{ transaction_id: '', purchaser_adult_id: 'ada', reveal_on: null, reveal_at: null, revealed_at: null }])],
  ['a row with no purchaser', ok([{ transaction_id: 'gift-1', reveal_on: null, reveal_at: null, revealed_at: null }])],
  ['a reveal time that isn\'t text', ok([{ transaction_id: 'gift-1', purchaser_adult_id: 'ada', reveal_on: null, reveal_at: 12, revealed_at: null }])],
  ['a reveal time that isn\'t a time', ok([{ transaction_id: 'gift-1', purchaser_adult_id: 'ada', reveal_on: null, reveal_at: 'soon', revealed_at: null }])],
  ['a missing reveal column', ok([{ transaction_id: 'gift-1', purchaser_adult_id: 'ada' }])],
])('fails the whole read on %s', async (_name, result) => {
  table(result)
  await expect(readSurprises(scope)).resolves.toEqual({ kind: 'failed' })
})

it('reads every page, in an order that can\'t shuffle rows between pages', async () => {
  const asked = table(ok(markRows(0, 500)), ok(markRows(500, 1000)), ok(markRows(1000, 1203)))
  const read = await readSurprises(scope)
  expect(read.kind).toBe('loaded')
  const marks = read.kind === 'loaded' ? read.marks : []
  expect(marks.map(mark => mark.transactionId)).toEqual(markRows(0, 1203).map(row => row.transaction_id))
  expect(asked.range).toEqual([[0, 499], [500, 999], [1000, 1499], [1203, 1702]])
  expect(asked.order).toEqual([['created_at', { ascending: false }], ['transaction_id'], ['purchaser_adult_id']])
})

it('stops at the first page with no rows', async () => {
  const asked = table(ok(markRows(0, 500)), ok([]), failed('XX000', 500))
  const read = await readSurprises(scope)
  expect(read.kind === 'loaded' && read.marks).toHaveLength(500)
  expect(asked.range).toEqual([[0, 499], [500, 999]])
})

it('reads on from where a short page stopped when the server gives fewer rows than asked for', async () => {
  const asked = table(ok(markRows(0, 100)), ok(markRows(100, 200)), ok(markRows(200, 230)), ok([]))
  const read = await readSurprises(scope)
  expect(read.kind === 'loaded' && read.marks.map(mark => mark.transactionId)).toEqual(markRows(0, 230).map(row => row.transaction_id))
  expect(asked.range).toEqual([[0, 499], [100, 599], [200, 699], [230, 729]])
})

it.each([
  ['a later page is refused', () => failed('42501', 403)],
  ['a later page isn\'t a list', () => ok(null)],
  ['a later page has a row that can\'t be read', () => ok([{ transaction_id: '', purchaser_adult_id: 'ada', reveal_on: null, reveal_at: null, revealed_at: null }])],
  ['a later page doesn\'t get through', () => Promise.reject(new Error('Offline'))],
])('fails the whole read when %s', async (_name, second) => {
  table(ok(markRows(0, 500)), second())
  await expect(readSurprises(scope)).resolves.toEqual({ kind: 'failed' })
})

it('fails the read when the request doesn\'t get through', async () => {
  table(Promise.reject(new Error('Offline')))
  await expect(readSurprises(scope)).resolves.toEqual({ kind: 'failed' })
  backend.from.mockImplementation(() => { throw new Error('No client') })
  await expect(readSurprises(scope)).resolves.toEqual({ kind: 'failed' })
})

it('marks a purchase for the membership in the scope, sending no day as null', async () => {
  backend.rpc.mockResolvedValue(done)
  await expect(markSurprise(scope, 'gift-1')).resolves.toEqual({ kind: 'done' })
  expect(backend.rpc).toHaveBeenLastCalledWith('mark_household_surprise', { ...accessArgs, transaction_id: 'gift-1', reveal_on: null })
  await expect(markSurprise(scope, 'gift-1', '2026-12-25')).resolves.toEqual({ kind: 'done' })
  expect(backend.rpc).toHaveBeenLastCalledWith('mark_household_surprise', { ...accessArgs, transaction_id: 'gift-1', reveal_on: '2026-12-25' })
})

it('sets or clears the reveal day for the membership in the scope', async () => {
  backend.rpc.mockResolvedValue(done)
  await expect(setSurpriseDay(scope, 'gift-1', '2026-12-25')).resolves.toEqual({ kind: 'done' })
  expect(backend.rpc).toHaveBeenLastCalledWith('set_household_surprise_day', { ...accessArgs, transaction_id: 'gift-1', reveal_on: '2026-12-25' })
  await expect(setSurpriseDay(scope, 'gift-1', null)).resolves.toEqual({ kind: 'done' })
  expect(backend.rpc).toHaveBeenLastCalledWith('set_household_surprise_day', { ...accessArgs, transaction_id: 'gift-1', reveal_on: null })
})

it('reveals a purchase for the membership in the scope', async () => {
  backend.rpc.mockResolvedValue(done)
  await expect(revealSurprise(scope, 'gift-1')).resolves.toEqual({ kind: 'done' })
  expect(backend.rpc).toHaveBeenCalledExactlyOnceWith('reveal_household_surprise', { ...accessArgs, transaction_id: 'gift-1' })
})

const changes = [
  ['markSurprise', () => markSurprise(scope, 'gift-1', '2026-12-25')],
  ['setSurpriseDay', () => setSurpriseDay(scope, 'gift-1', null)],
  ['revealSurprise', () => revealSurprise(scope, 'gift-1')],
] as const

it.each(changes)('%s: a change the household\'s rules turn down is refused', async (_name, change) => {
  backend.rpc.mockResolvedValue(failed('22023'))
  await expect(change()).resolves.toEqual({ kind: 'refused' })
})

it.each(changes)('%s: lost access, a server error and a lost connection all fail', async (_name, change) => {
  backend.rpc.mockResolvedValueOnce(failed('42501', 403)).mockResolvedValueOnce(failed('XX000', 500)).mockRejectedValueOnce(new Error('Offline'))
  for (let attempt = 0; attempt < 3; attempt++) await expect(change()).resolves.toEqual({ kind: 'failed' })
})
