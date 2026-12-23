// @vitest-environment jsdom
import type { ReactNode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook } from '@testing-library/react'
import { baselineDocument } from '../test/baseline'
import { bankMove } from '../test/bank'
import { bankData, saidFor, withBank } from '../test/linkedHousehold'
import { bankWith } from '../test/bankContext'
import { BankContext, type Bank } from './bank'
import { useBankCheck } from './useBankCheck'

const TODAY = '2026-12-09', READ = new Date(2026, 11, 9, 9, 12), minutes = (count: number) => count * 60_000
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(READ) })
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks() })

function check(bank: Bank | null, { asks = false, document = withBank(baselineDocument(), bankData(), TODAY) } = {}) {
  const now = { bank }
  const wrapper = ({ children }: { children: ReactNode }) => <BankContext.Provider value={now.bank}>{children}</BankContext.Provider>
  const view = renderHook(() => useBankCheck(document, TODAY, { asks }), { wrapper })
  return { result: view.result, show: (next: Bank) => { now.bank = next; view.rerender() } }
}
const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })

it('says nothing and asks nothing with no bank, or nothing linked', async () => {
  expect(check(null, { asks: true }).result.current).toMatchObject({ checking: false })
  const update = vi.fn(async () => 'good' as const)
  const { result } = check(bankWith(bankData([], { pots: [] }), { update }), { asks: true, document: baselineDocument() })
  await pass(minutes(200))
  expect(result.current.stale.size).toBe(0)
  expect(result.current.line).toBeUndefined()
  expect(update).not.toHaveBeenCalled()
})

it('asks as a page about money opens, and still gives its amounts from a check under an hour old', () => {
  const update = vi.fn(async () => 'good' as const)
  const { result } = check(bankWith(bankData(), { update, refresh: 'running', lastGoodAt: () => READ.toISOString() }), { asks: true })
  expect(update).toHaveBeenCalledTimes(1)
  expect(result.current.stale.size).toBe(0)
  expect(result.current.line).toBeUndefined()
  expect(check(bankWith(bankData(), { update, lastGoodAt: () => READ.toISOString() })).result.current.stale.size).toBe(0)
  expect(update).toHaveBeenCalledTimes(1)
})

it('takes the amounts away once an hour has gone, asks again, and gives them back when it’s good', async () => {
  const update = vi.fn(async () => 'good' as const), bank = bankWith(bankData(), { update, lastGoodAt: () => READ.toISOString() })
  const { result, show } = check(bank)
  await pass(minutes(59))
  expect(result.current.stale.size).toBe(0)
  await pass(minutes(1))
  expect(result.current.stale.size).toBe(4)
  expect(update).toHaveBeenCalledTimes(1)
  expect(result.current).toMatchObject({ checking: true, line: 'Checking Made-up bank…' })
  show({ ...bank, refresh: 'failed' })
  expect(result.current).toMatchObject({ checking: false, line: 'Can’t reach Made-up bank, last checked 09:12' })
  const again = new Date().toISOString()
  show({ ...bank, refresh: 'idle', lastGoodAt: () => again })
  expect(result.current.stale.size).toBe(0)
  await pass(minutes(60))
  expect(update).toHaveBeenCalledTimes(2)
})

it('waits until it’s looked at to ask, once the hour has gone', async () => {
  const update = vi.fn(async () => 'good' as const)
  vi.spyOn(window.document, 'visibilityState', 'get').mockReturnValue('hidden')
  const { result } = check(bankWith(bankData(), { update, lastGoodAt: () => READ.toISOString() }))
  await pass(minutes(61))
  expect(result.current.stale.size).toBe(4)
  expect(update).not.toHaveBeenCalled()
})

it('gives the day with the time of an earlier check, and says when a pot can’t be worked out', () => {
  const update = vi.fn(async () => 'failed' as const), yesterday = new Date(2026, 11, 8, 9, 12).toISOString()
  expect(check(bankWith(bankData(), { update, refresh: 'failed', lastGoodAt: () => yesterday })).result.current.line).toBe('Can’t reach Made-up bank, last checked 08/12 09:12')
  const data = bankData()
  data.links[0]!.unexplainedPence = 100
  const { stale, line } = check(bankWith(data, { update, lastGoodAt: () => READ.toISOString() })).result.current
  expect([[...stale], line]).toEqual([['bills'], 'Can’t check Made-up bank, last checked 09:12'])
})

it('says what the bank moved for a step, whatever was ticked', () => {
  const key = 'household:move:groceries', saved = saidFor(key, ['g']), data = bankData([bankMove('g', 'groceries', 31547, '2026-11-30T09:38:00.000Z')])
  const { result } = check(bankWith(data, { lastGoodAt: () => READ.toISOString() }), { document: withBank(saved, data, TODAY) })
  expect(result.current.moved('2026-12').get(key)).toEqual({ pence: 31547, at: '2026-11-30T09:38:00.000Z' })
})
