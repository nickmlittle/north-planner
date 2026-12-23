// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import type { AccountRows } from './accountsApi'
import { forgetKeptRows, keepRows, readKeptRows } from './keptAccountRows'

const scope = { userId: 'user-ada', householdId: 'household-1', membershipId: 'membership-ada', adultId: 'ada' }
const others = [{ ...scope, userId: 'user-ben' }, { ...scope, householdId: 'household-2' }, { ...scope, membershipId: 'membership-2' }, { ...scope, adultId: 'ben' }]
const rows: AccountRows = { connections: [], accounts: [], pots: [], readings: [], moves: [] }
afterEach(() => { vi.restoreAllMocks(); localStorage.clear() })

it('gives the rows back only to the adult and household they were kept for', () => {
  keepRows(scope, rows)
  expect(readKeptRows(scope)).toEqual(rows)
  for (const other of others) expect(readKeptRows(other)).toBeNull()
})

it('forgets every copy, or every copy but one adult’s or one membership’s, and nothing else', () => {
  localStorage.setItem('north.budget.v4', 'mine')
  const all = () => [scope, ...others].filter(row => readKeptRows(row)).length
  const fill = () => { for (const row of [scope, ...others]) keepRows(row, rows) }
  fill(); expect(all()).toBe(5)
  forgetKeptRows({ userId: 'user-ada' })
  expect(all()).toBe(4)
  forgetKeptRows(scope)
  expect(all()).toBe(1)
  expect(readKeptRows(scope)).toEqual(rows)
  fill(); forgetKeptRows()
  expect(all()).toBe(0)
  expect(localStorage.getItem('north.budget.v4')).toBe('mine')
})

it('has nothing to give when the copy can’t be read, or the browser keeps nothing', () => {
  keepRows(scope, rows)
  const key = localStorage.key(0)!
  for (const bad of ['{', 'null', '{}', JSON.stringify({ ...rows, moves: {} })]) {
    localStorage.setItem(key, bad)
    expect(readKeptRows(scope)).toBeNull()
  }
  vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => { throw new Error('blocked') })
  expect(() => { keepRows(scope, rows); forgetKeptRows() }).not.toThrow()
  expect(readKeptRows(scope)).toBeNull()
})
