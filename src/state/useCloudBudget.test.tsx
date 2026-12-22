// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import type { User } from '@supabase/supabase-js'
import { exportV3Document, newBudgetDocument } from '../domain/budgetDocument'

const backend = vi.hoisted(() => ({ row: null as null | { document: unknown; revision: number }, calls: [] as string[], moved: false }))
const movedError = { code: 'PT426', message: 'This budget has moved to a shared household. Update North to continue.' }
vi.mock('./supabase', () => ({ supabase: {
  from: (table: string) => {
    backend.calls.push(table)
    let operation: 'read' | 'insert' | 'update' = 'read'
    let payload: { document: unknown; revision: number } | null = null
    let expectedRevision: number | null = null
    const query = {
      select: () => query,
      eq: (field: string, value: unknown) => { if (field === 'revision') expectedRevision = Number(value); return query },
      insert: (value: { document: unknown; revision: number }) => { operation = 'insert'; payload = value; return query },
      update: (value: { document: unknown; revision: number }) => { operation = 'update'; payload = value; return query },
      maybeSingle: async () => {
        if (backend.moved) return { data: null, error: movedError }
        if (operation === 'read') return { data: backend.row, error: null }
        if (operation === 'update' && backend.row?.revision === expectedRevision) { backend.row = payload; return { data: { revision: payload!.revision }, error: null } }
        return { data: null, error: null }
      },
      single: async () => {
        if (operation === 'insert' && !backend.row) { backend.row = payload; return { data: { revision: payload!.revision }, error: null } }
        if (operation === 'read' && backend.row) return { data: backend.row, error: null }
        return { data: null, error: { code: '23505', message: 'duplicate' } }
      },
    }
    return query
  },
} }))
import { useCloudBudget } from './useCloudBudget'

const user = { id: 'user-1' } as User
afterEach(() => { cleanup(); backend.row = null; backend.calls = []; backend.moved = false; localStorage.clear() })

it('creates a separate cloud budget after editing and reports Saved', async () => {
  const { result } = renderHook(() => useCloudBudget(user))
  await waitFor(() => expect(result.current.document).not.toBeNull())
  act(() => result.current.setDocument(current => ({ ...current, household: { name: 'Alex household', adults: [{ id: 'alex', name: 'Alex' }] } })))
  await waitFor(() => expect(result.current.status).toBe('Saved'), { timeout: 2000 })
  expect(backend.calls.every(table => table === 'budgets')).toBe(true)
  expect(backend.row?.document).toMatchObject({ household: { name: 'Alex household' } })
  expect(backend.row?.revision).toBe(1)
})

it('says the budget has moved when a save is refused after the switch to a shared household', async () => {
  backend.row = { document: newBudgetDocument(), revision: 2 }
  const { result } = renderHook(() => useCloudBudget(user))
  await waitFor(() => expect(result.current.document).not.toBeNull())
  expect(result.current.moved).toBe(false)
  backend.moved = true
  act(() => result.current.setDocument(current => ({ ...current, household: { ...current.household, name: 'Late' } })))
  await waitFor(() => expect(result.current.moved).toBe(true), { timeout: 2000 })
  expect(localStorage.getItem('north.budget.pending.user-1.v4')).toContain('Late')
})

it('takes no more edits once moved, and leaves the refused copy in the browser as it was', async () => {
  backend.row = { document: newBudgetDocument(), revision: 2 }
  const { result } = renderHook(() => useCloudBudget(user))
  await waitFor(() => expect(result.current.document).not.toBeNull())
  backend.moved = true
  act(() => result.current.setDocument(current => ({ ...current, household: { ...current.household, name: 'Late' } })))
  await waitFor(() => expect(result.current.moved).toBe(true), { timeout: 2000 })
  const kept = localStorage.getItem('north.budget.pending.user-1.v4')
  act(() => result.current.setDocument(current => ({ ...current, household: { ...current.household, name: 'Later still' } })))
  expect(result.current.document?.household.name).toBe('Late')
  expect(result.current.status).toBe('Not saved')
  expect(localStorage.getItem('north.budget.pending.user-1.v4')).toBe(kept)
})

it('says the budget has moved when the load is refused', async () => {
  backend.moved = true
  const { result } = renderHook(() => useCloudBudget(user))
  await waitFor(() => expect(result.current.moved).toBe(true))
  expect(result.current.document).toBeNull()
})

it('offers cloud and device choices when a pending copy differs', async () => {
  const remote = newBudgetDocument()
  remote.household.name = 'Cloud'
  const pending = newBudgetDocument()
  pending.household.name = 'Device'
  backend.row = { document: remote, revision: 2 }
  localStorage.setItem('north.budget.pending.user-1.v4', JSON.stringify(pending))
  const { result } = renderHook(() => useCloudBudget(user))
  await waitFor(() => expect(result.current.conflict).not.toBeNull())
  expect(result.current.document?.household.name).toBe('Device')
  act(() => result.current.chooseConflict('cloud'))
  expect(result.current.document?.household.name).toBe('Cloud')
  expect(localStorage.getItem('north.budget.pending.user-1.v4')).toBeNull()
})

it('retries the device version against the latest cloud revision after a conflict', async () => {
  const remote = newBudgetDocument()
  remote.household.name = 'Cloud'
  const pending = newBudgetDocument()
  pending.household.name = 'Device'
  backend.row = { document: remote, revision: 2 }
  localStorage.setItem('north.budget.pending.user-1.v4', JSON.stringify(pending))
  const { result } = renderHook(() => useCloudBudget(user))
  await waitFor(() => expect(result.current.conflict).not.toBeNull())
  act(() => result.current.chooseConflict('device'))
  await waitFor(() => expect(result.current.status).toBe('Saved'), { timeout: 2000 })
  expect(backend.row?.revision).toBe(3)
  expect(backend.row?.document).toMatchObject({ household: { name: 'Device' } })
})

it('ignores old pending drafts and treats a v1 cloud row as an empty budget', async () => {
  backend.row = { document: { version: 1, budget: { categories: ['Bills'] } }, revision: 2 }
  localStorage.setItem('north.budget.pending.user-1.v1', JSON.stringify({ old: true }))
  const { result } = renderHook(() => useCloudBudget(user))
  await waitFor(() => expect(result.current.document?.version).toBe(4))
  expect(result.current.document?.budget.categories).toEqual([])
  expect(localStorage.getItem('north.budget.pending.user-1.v1')).toBeNull()
  act(() => result.current.setDocument(current => ({ ...current, household: { ...current.household, name: 'Fresh' } })))
  await waitFor(() => expect(backend.row?.revision).toBe(3), { timeout: 2000 })
  expect(backend.row?.document).toMatchObject({ version: 4, household: { name: 'Fresh' } })
})
it('migrates a cloud v2 document through the existing revision update', async () => {
  backend.row = { document: { version: 2, household: { name: 'Cloud v2', adults: [{ id: 'nick', name: 'Nick' }] }, workflow: { setupComplete: true }, budget: { accounts: [], pots: [], categories: [], incomes: [], lines: [], monthOverrides: {} } }, revision: 7 }
  const { result } = renderHook(() => useCloudBudget(user))
  await waitFor(() => expect(result.current.status).toBe('Saved'), { timeout: 2000 })
  expect(result.current.document?.version).toBe(4)
  expect(backend.row?.revision).toBe(8)
  expect(backend.row?.document).toMatchObject({ version: 4, household: { name: 'Cloud v2' } })
})
it('keeps an unreadable pending draft recoverable instead of clearing it', async () => {
  const raw = '{broken pending v2'
  backend.row = { document: newBudgetDocument(), revision: 4 }
  localStorage.setItem('north.budget.pending.user-1.v2', raw)
  const { result } = renderHook(() => useCloudBudget(user))
  await waitFor(() => expect(result.current.status).toBe('Not saved'))
  expect(result.current.error).toMatch(/original data remains/)
  expect(localStorage.getItem('north.budget.pending.user-1.v2')).toBe(raw)
})

describe('a budget saved before version 4', () => {
  const v3 = (name: string) => { const document = newBudgetDocument(); document.household.name = name; return exportV3Document(document) }
  const oldKey = 'north.budget.pending.user-1.v3', key = 'north.budget.pending.user-1.v4', recovery = 'north.budget.recovery.pending.user-1.v3'

  it('opens as saved with nothing sent, and saves the next edit in the new format', async () => {
    const row = backend.row = { document: v3('Account'), revision: 5 }
    const { result } = renderHook(() => useCloudBudget(user))
    await waitFor(() => expect(result.current.status).toBe('Saved'))
    expect(result.current).toMatchObject({ dirty: false, document: { version: 4 } })
    await new Promise(resolve => setTimeout(resolve, 600))
    expect(backend.row).toBe(row)
    act(() => result.current.setDocument(current => ({ ...current, household: { ...current.household, name: 'Edited' } })))
    await waitFor(() => expect(backend.row?.revision).toBe(6), { timeout: 2000 })
    expect(backend.row?.document).toMatchObject({ version: 4, household: { name: 'Edited' } })
  })

  it('offers an old unsaved draft beside a newer account budget', async () => {
    const remote = newBudgetDocument(); remote.household.name = 'Account'
    backend.row = { document: remote, revision: 6 }
    localStorage.setItem(oldKey, JSON.stringify(v3('Old draft')))
    const { result } = renderHook(() => useCloudBudget(user))
    await waitFor(() => expect(result.current.status).toBe('Choose a version'))
    expect(result.current.document).toMatchObject({ version: 4, household: { name: 'Old draft' } })
    expect(result.current.conflict?.household.name).toBe('Account')
    act(() => result.current.chooseConflict('cloud'))
    expect(localStorage.getItem(oldKey)).toBeNull()
  })

  it('uses the new draft when there are two, and keeps the old one’s text', async () => {
    const remote = newBudgetDocument(); remote.household.name = 'Account'
    const draft = newBudgetDocument(); draft.household.name = 'New draft'
    const old = JSON.stringify(v3('Old draft'))
    backend.row = { document: remote, revision: 6 }
    localStorage.setItem(oldKey, old)
    localStorage.setItem(key, JSON.stringify(draft))
    const { result } = renderHook(() => useCloudBudget(user))
    await waitFor(() => expect(result.current.document?.household.name).toBe('New draft'))
    act(() => result.current.chooseConflict('device'))
    await waitFor(() => expect(result.current.status).toBe('Saved'), { timeout: 2000 })
    expect(localStorage.getItem(recovery)).toBe(old)
    expect(localStorage.getItem(oldKey)).toBeNull()
    expect(localStorage.getItem(key)).toBeNull()
  })
})
