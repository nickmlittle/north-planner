import { expect, expectTypeOf, it } from 'vitest'
import type { BankMove as ProviderMove } from '../../supabase/functions/_shared/providers/types.ts'
import { linkOf, NO_ACCOUNT_DATA, readingOf, type AccountData, type BankMove } from './accountData'

const data: AccountData = {
  links: [{ potId: 'groceries', provider: 'made-up', sourceId: 'source-1', countsFrom: '2026-12-01T09:00:00.000Z', movedBeforePence: 0, heldAtStartPence: 0, unexplainedPence: 0 }],
  readings: [
    { sourceId: 'source-1', pence: 9000, trueAt: '2026-12-04T09:00:00.000Z', confirmedAt: '2026-12-05T09:00:00+00:00' },
    { sourceId: 'source-1', pence: 7000, trueAt: '2026-12-02T09:00:00.000Z', confirmedAt: '2026-12-03T09:00:00.000Z' },
    { sourceId: 'source-2', pence: 100, trueAt: '2026-12-08T09:00:00.000Z', confirmedAt: '2026-12-08T09:00:00.000Z' },
  ],
  moves: [],
}

it('finds a pot’s link and its latest reading', () => {
  expect(linkOf(data, 'groceries')?.sourceId).toBe('source-1')
  expect(linkOf(data, 'bills')).toBeUndefined()
  expect(readingOf(data, 'groceries')?.pence).toBe(9000)
  expect(readingOf(data, 'bills')).toBeUndefined()
  expect(readingOf({ ...data, readings: [] }, 'groceries')).toBeUndefined()
  expect(NO_ACCOUNT_DATA).toEqual({ links: [], readings: [], moves: [] })
})

it('is plain data', () => {
  expect(JSON.parse(JSON.stringify(data))).toEqual(data)
})

it('keeps a move’s shared fields the same as the server’s', () => {
  type Shared = 'providerId' | 'pence' | 'at' | 'label' | 'pairId' | 'fromOtherAccount'
  expectTypeOf<Pick<BankMove, Shared>>().toEqualTypeOf<Pick<ProviderMove, Shared>>()
})
