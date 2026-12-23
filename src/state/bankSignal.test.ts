// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { HouseholdBudgetScope } from './householdBudgetApi'

type Heard = (status: string) => void
/** One channel as the library hands it out, with what was asked of it. */
class Line {
  heard: Record<string, () => void> = {}
  status: Heard = () => undefined
  removed = false
  constructor(readonly topic: string, readonly options: unknown) {}
  on(type: string, { event }: { event?: string }, callback: () => void) { this.heard[event ?? type] = callback; return this }
  subscribe(callback: Heard) { this.status = callback; return this }
}
const line = vi.hoisted(() => ({ all: [] as unknown[], client: null as unknown }))
const lines = line.all as Line[]
vi.mock('./supabase', () => ({ get supabase() { return line.client } }))
const { AGAIN_MS, watchBank } = await import('./bankSignal')

const ben: HouseholdBudgetScope = { userId: 'user-ben', householdId: 'household-1', membershipId: 'membership-ben', adultId: 'ben' }
const setAuth = vi.fn(async () => {})
const settle = () => vi.advanceTimersByTimeAsync(0)
let left: () => void = () => undefined

beforeEach(() => {
  vi.useFakeTimers()
  lines.length = 0
  setAuth.mockClear()
  line.client = {
    realtime: { setAuth },
    channel: (topic: string, options: unknown) => { const made = new Line(topic, options); lines.push(made); return made },
    removeChannel: (from: Line) => { from.removed = true; return new Promise<string>(resolve => { left = () => resolve('ok') }) },
  }
})
afterEach(async () => { left(); await settle(); vi.useRealTimers() })

it('listens on this adult’s own private channel, signed in, and passes each message on', async () => {
  const changed = vi.fn()
  const stop = watchBank(ben, changed)
  await settle()
  expect(setAuth).toHaveBeenCalledTimes(1)
  expect(lines).toHaveLength(1)
  expect(lines[0]).toMatchObject({ topic: 'bank:membership-ben', options: { config: { private: true } } })
  expect(changed).not.toHaveBeenCalled()
  lines[0]!.heard.changed!()
  expect(changed).toHaveBeenCalledTimes(1)
  stop()
  expect(lines[0]!.removed).toBe(true)
  lines[0]!.heard.changed!()
  lines[0]!.status('SUBSCRIBED')
  expect(changed).toHaveBeenCalledTimes(1)
})

it('counts every joining as a change, the first and each one after the line dropped', async () => {
  const changed = vi.fn()
  watchBank(ben, changed)
  await settle()
  lines[0]!.status('SUBSCRIBED')
  expect(changed).toHaveBeenCalledTimes(1)
  // The library joins the same channel again by itself.
  lines[0]!.status('CHANNEL_ERROR')
  lines[0]!.status('TIMED_OUT')
  expect(changed).toHaveBeenCalledTimes(1)
  lines[0]!.status('SUBSCRIBED')
  expect(changed).toHaveBeenCalledTimes(2)
  // The server is only sure to pass messages on once it says so.
  lines[0]!.heard.system!()
  expect(changed).toHaveBeenCalledTimes(3)
  await vi.advanceTimersByTimeAsync(AGAIN_MS * 2)
  expect(lines).toHaveLength(1)
})

it('opens another line when the server closes this one, unless it has stopped', async () => {
  const stop = watchBank(ben, vi.fn())
  await settle()
  lines[0]!.status('CLOSED')
  expect(lines).toHaveLength(1)
  await vi.advanceTimersByTimeAsync(AGAIN_MS)
  expect(lines).toHaveLength(2)
  lines[1]!.status('CLOSED')
  stop()
  await vi.advanceTimersByTimeAsync(AGAIN_MS * 2)
  expect(lines).toHaveLength(2)
})

it('waits for a line it is leaving before opening the same one again', async () => {
  const stop = watchBank(ben, vi.fn())
  await settle()
  stop()
  watchBank(ben, vi.fn())
  await settle()
  expect(lines).toHaveLength(1)
  left()
  await settle()
  expect(lines).toHaveLength(2)
})

it('opens nothing if it is stopped before it began, and breaks nothing where there is no line to be had', async () => {
  watchBank(ben, vi.fn())()
  await settle()
  expect(lines).toHaveLength(0)
  line.client = { realtime: { setAuth }, channel: () => { throw new Error('WebSocket not available') } }
  watchBank(ben, vi.fn())()
  watchBank(ben, vi.fn())
  await settle()
  line.client = null
  expect(() => watchBank(ben, vi.fn())()).not.toThrow()
})
