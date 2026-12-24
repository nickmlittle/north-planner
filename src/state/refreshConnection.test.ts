import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { refreshConnection } from './refreshConnection'

const api = vi.hoisted(() => ({ readAccountRows: vi.fn(), refresh: vi.fn() }))
vi.mock('./accountsApi', () => api)

const scope = { userId: 'user-1', householdId: 'household-1', membershipId: 'membership-1', adultId: 'ada' }
const lastRead = (at: string) => ({ kind: 'loaded', connections: [{ id: 'c', lastGoodUpdateAt: at }] })
const answers = (outcome: string) => api.refresh.mockResolvedValue({ kind: 'done', outcomes: [{ connectionId: 'other', outcome: 'good' }, { connectionId: 'c', outcome }] })
beforeEach(() => { vi.useFakeTimers(); api.readAccountRows.mockReset().mockResolvedValue(lastRead('2026-12-17T09:12:00Z')); api.refresh.mockReset() })
afterEach(() => { vi.useRealTimers() })

it.each([['good', 'good'], ['approve-again', 'ended'], ['failed', 'lost'], ['limited', 'lost'], ['stopped', 'lost'], ['waiting', 'lost']])('takes %s as %s', async (outcome, expected) => {
  answers(outcome)
  expect(await refreshConnection(scope, 'c')).toBe(expected)
})

it('waits for a refresh that was already running, and counts it only once it has been read in full', async () => {
  answers('busy')
  const done = refreshConnection(scope, 'c')
  await vi.advanceTimersByTimeAsync(4_100)
  api.readAccountRows.mockResolvedValue(lastRead('2026-12-17T09:14:00Z'))
  await vi.advanceTimersByTimeAsync(4_100)
  expect(await done).toBe('good')
  api.readAccountRows.mockResolvedValue(lastRead('2026-12-17T09:14:00Z'))
  const never = refreshConnection(scope, 'c')
  await vi.advanceTimersByTimeAsync(30_000)
  expect(await never).toBe('lost')
})

it('is lost when nothing can be read or asked', async () => {
  api.refresh.mockResolvedValue({ kind: 'failed' })
  expect(await refreshConnection(scope, 'c')).toBe('lost')
  api.readAccountRows.mockResolvedValue({ kind: 'failed' })
  expect(await refreshConnection(scope, 'c')).toBe('lost')
})
