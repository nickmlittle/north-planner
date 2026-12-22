// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook } from '@testing-library/react'
import { resolveBudget } from '../domain/monthlyBudget'
import { budgetStorageKey, useBudgetDocument } from './useBudgetDocument'

afterEach(() => { cleanup(); vi.restoreAllMocks(); localStorage.clear() })

it('saves edits under the budget key without touching old household data', () => {
  localStorage.setItem('north.household.v2', 'old household')
  const { result } = renderHook(() => useBudgetDocument())
  act(() => result.current.setDocument(current => ({ ...current, household: { name: 'Alex household', adults: [{ id: 'alex', name: 'Alex' }] } })))
  expect(result.current.status).toBe('Saved')
  expect(JSON.parse(localStorage.getItem(budgetStorageKey)!)).toMatchObject({ household: { name: 'Alex household' } })
  expect(localStorage.getItem('north.household.v2')).toBe('old household')
})

it('backs up an unreadable budget before replacing it with the next edit', () => {
  localStorage.setItem(budgetStorageKey, '{bad json')
  const { result } = renderHook(() => useBudgetDocument())
  expect(result.current.status).toBe('Not saved')
  expect(localStorage.getItem(budgetStorageKey)).toBe('{bad json')
  act(() => result.current.setDocument(current => ({ ...current, household: { ...current.household, name: 'New budget' } })))
  expect(localStorage.getItem('north.budget.recovery.v4')).toBe('{bad json')
  expect(JSON.parse(localStorage.getItem(budgetStorageKey)!).household.name).toBe('New budget')
})

it('ignores and removes the previous v1 browser budget', () => {
  localStorage.setItem('north.budget.v1', JSON.stringify({ version: 1, budget: { categories: ['Bills'] } }))
  const { result } = renderHook(() => useBudgetDocument())
  expect(result.current.document.budget.categories).toEqual([])
  expect(localStorage.getItem('north.budget.v1')).toBeNull()
})

it('migrates a valid v2 local document without deleting its source before a save', () => {
  const legacy = { version: 2, household: { name: 'Home', adults: [{ id: 'nick', name: 'Nick' }] }, workflow: { setupComplete: true }, budget: { accounts: [], pots: [], categories: [], incomes: [], lines: [], monthOverrides: {} } }
  localStorage.setItem('north.budget.v2', JSON.stringify(legacy))
  const { result } = renderHook(() => useBudgetDocument())
  expect(result.current.document.version).toBe(4)
  expect(localStorage.getItem('north.budget.v2')).toBeNull()
  expect(localStorage.getItem('north.budget.recovery.v3')).toBe(JSON.stringify(legacy))
  act(() => result.current.setDocument(current => ({ ...current, household: { ...current.household, name: 'Edited' } })))
  expect(JSON.parse(localStorage.getItem(budgetStorageKey)!).version).toBe(4)
  expect(localStorage.getItem('north.budget.v2')).toBeNull()
})

describe('a budget saved in this browser before version 4', () => {
  // Kept exactly as an older North wrote it.
  const saved = readFileSync(`${process.cwd()}/docs/fixtures/plan-transfers-baseline.json`, 'utf8')
  const rename = (name: string) => (current: ReturnType<typeof useBudgetDocument>['document']) => ({ ...current, household: { ...current.household, name } })

  it('opens without writing anything', () => {
    localStorage.setItem('north.budget.v3', saved)
    const write = vi.spyOn(Storage.prototype, 'setItem')
    const { result } = renderHook(() => useBudgetDocument())
    expect(result.current.status).toBe('Saved')
    expect(result.current.document.version).toBe(4)
    expect(resolveBudget(result.current.document.budget, '2026-11').items).toHaveLength(40)
    expect(write).not.toHaveBeenCalled()
    expect(localStorage.getItem('north.budget.v4')).toBeNull()
  })

  it('saves the first edit beside the old one, which stays as it was', () => {
    localStorage.setItem('north.budget.v3', saved)
    const { result } = renderHook(() => useBudgetDocument())
    act(() => result.current.setDocument(rename('Edited')))
    expect(JSON.parse(localStorage.getItem('north.budget.v4')!)).toMatchObject({ version: 4, household: { name: 'Edited' } })
    expect(localStorage.getItem('north.budget.v3')).toBe(saved)
  })

  it('takes no notice of an old tab that goes on saving', () => {
    localStorage.setItem('north.budget.v3', saved)
    const first = renderHook(() => useBudgetDocument())
    act(() => first.result.current.setDocument(rename('Edited')))
    first.unmount()
    localStorage.setItem('north.budget.v3', saved.replace('Baseline household', 'Old tab'))
    expect(renderHook(() => useBudgetDocument()).result.current.document.household.name).toBe('Edited')
  })

  it('opens again as it was when the first save fails', () => {
    localStorage.setItem('north.budget.v3', saved)
    const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full') })
    const first = renderHook(() => useBudgetDocument())
    act(() => first.result.current.setDocument(rename('Lost')))
    expect(first.result.current.status).toBe('Not saved')
    expect(first.result.current.error).toMatch(/unavailable or full/)
    first.unmount(); write.mockRestore()
    expect(localStorage.getItem('north.budget.v3')).toBe(saved)
    expect(renderHook(() => useBudgetDocument()).result.current.document.household.name).toBe('Baseline household')
  })
})
