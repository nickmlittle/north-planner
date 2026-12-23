// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({ finishSignIn: vi.fn() }))
vi.mock('./accountsApi', () => api)
import { finishBankReturn, keepBankReturn } from './bankReturn'

const scope = { userId: 'user-ada', householdId: 'household-1', membershipId: 'membership-ada', adultId: 'ada' }
const PAGE = '/?view=settings&section=accounts'
const comeBack = (hash = '#bank-return=ticket-1') => { window.history.replaceState({ kept: 1 }, '', PAGE + hash); keepBankReturn() }

beforeEach(() => { vi.useFakeTimers({ now: new Date(2027, 2, 10, 9, 30) }); window.localStorage.clear(); api.finishSignIn.mockReset().mockResolvedValue({ kind: 'done' }) })
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

it('takes the ticket out of the address at once, and leaves the page and its history as they were', () => {
  const entries = window.history.length
  comeBack()
  expect(window.location.pathname + window.location.search + window.location.hash).toBe(PAGE)
  expect(window.history.state).toEqual({ kept: 1 })
  expect(window.history.length).toBe(entries)
})

it('leaves any other address alone, such as a sign-in to North', () => {
  comeBack('#access_token=x&type=magiclink')
  expect(window.location.hash).toBe('#access_token=x&type=magiclink')
  expect(window.localStorage).toHaveLength(0)
})

it('finishes once as whoever is signed in, and a reload asks for nothing more', async () => {
  comeBack()
  await expect(finishBankReturn(scope)).resolves.toEqual({ kind: 'done' })
  expect(api.finishSignIn).toHaveBeenCalledWith(scope, 'ticket-1')
  keepBankReturn()
  await expect(finishBankReturn(scope)).resolves.toBeUndefined()
  expect(api.finishSignIn).toHaveBeenCalledTimes(1)
  expect(window.localStorage).toHaveLength(0)
})

it('gives a screen that is drawn twice the one answer, and nobody else', async () => {
  comeBack()
  const answers = [finishBankReturn(scope), finishBankReturn(scope), finishBankReturn({ ...scope, membershipId: 'membership-ben' })]
  await expect(Promise.all(answers)).resolves.toEqual([{ kind: 'done' }, { kind: 'done' }, undefined])
  expect(api.finishSignIn).toHaveBeenCalledTimes(1)
})

it('waits for someone who has to sign in to North first, in another tab of the same browser if need be', async () => {
  comeBack()
  vi.resetModules()
  vi.setSystemTime(Date.now() + 9 * 60_000)
  const reopened = await import('./bankReturn')
  await expect(reopened.finishBankReturn(scope)).resolves.toEqual({ kind: 'done' })
})

it('drops one from over ten minutes ago, or that it can’t read', async () => {
  comeBack()
  vi.setSystemTime(Date.now() + 10 * 60_000)
  await expect(finishBankReturn(scope)).resolves.toBeUndefined()
  comeBack()
  window.localStorage.setItem(window.localStorage.key(0)!, 'not json')
  await expect(finishBankReturn(scope)).resolves.toBeUndefined()
  expect(api.finishSignIn).not.toHaveBeenCalled()
  expect(window.localStorage).toHaveLength(0)
})

it('still clears the address when the browser keeps nothing', async () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full') })
  comeBack()
  expect(window.location.hash).toBe('')
  await expect(finishBankReturn(scope)).resolves.toBeUndefined()
})
