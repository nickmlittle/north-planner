// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { afterEach, expect, it, vi } from 'vitest'
import { newBudgetDocument } from '../domain/budgetDocument'
import { discardHouseholdDraft, listHouseholdDrafts, removeOwnHouseholdDraft, storeHouseholdDraft, type HouseholdBudgetDraft } from './householdBudgetDraft'

const scope = { userId: 'user-1', householdId: 'household-1', membershipId: 'membership-1', adultId: 'ada' }
const document = { ...newBudgetDocument(), household: { name: 'Current edit', adults: [{ id: 'ada', name: 'Ada' }] } }
const draft: HouseholdBudgetDraft = {
  id: 'editor-1', versionId: 'version-1', scope,
  base: { revision: 7, document: { ...document, household: { ...document.household, name: 'Original base' } } },
  document, attempt: null,
}
afterEach(() => { vi.restoreAllMocks(); localStorage.clear() })

it('isolates drafts by user, household, membership incarnation, and adult', () => {
  const scopes = [
    scope,
    { ...scope, userId: 'user-2' },
    { ...scope, householdId: 'household-2' },
    { ...scope, membershipId: 'membership-2' },
    { ...scope, adultId: 'ben' },
  ]
  const drafts = scopes.map((scope, index) => ({ ...draft, scope, versionId: String(index) }))
  for (const draft of drafts) expect(storeHouseholdDraft(localStorage, draft)).toEqual({ kind: 'ok' })
  expect(localStorage.length).toBe(drafts.length)
  for (const draft of drafts) expect(listHouseholdDrafts(localStorage, draft.scope)).toEqual({ kind: 'ok', drafts: [draft] })
  expect(listHouseholdDrafts(localStorage, { ...scope, membershipId: 'membership-3' })).toEqual({ kind: 'ok', drafts: [] })
})

it('preserves the full base and exact original attempt separately from later edits', () => {
  const original = { ...document, planChecks: { ignoredOnDecode: true } }
  const pending: HouseholdBudgetDraft = {
    ...draft,
    attempt: { baseRevision: 7, requestId: 'e8e0b670-6dad-44a4-a271-39424fba34df', document: original },
  }
  expect(storeHouseholdDraft(localStorage, pending)).toEqual({ kind: 'ok' })
  original.household = { ...original.household, name: 'A later change' }
  const stored = listHouseholdDrafts(localStorage, scope)
  expect(stored).toEqual({
    kind: 'ok', drafts: [{ ...pending, attempt: { ...pending.attempt, document: { ...document, planChecks: { ignoredOnDecode: true } } } }],
  })
})

it('dismisses precisely the recovered version without modifying either editor draft', () => {
  expect(storeHouseholdDraft(localStorage, draft)).toEqual({ kind: 'ok' })
  const firstKey = localStorage.key(0)!
  const firstRaw = localStorage.getItem(firstKey)
  const sibling = { ...draft, id: 'editor-2' }
  expect(storeHouseholdDraft(localStorage, sibling)).toEqual({ kind: 'ok' })
  const secondKey = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index)!).find(key => key !== firstKey)!
  const secondRaw = localStorage.getItem(secondKey)
  expect(discardHouseholdDraft(localStorage, scope, draft.id, draft.versionId)).toEqual({ kind: 'ok' })
  expect(localStorage.getItem(firstKey)).toBe(firstRaw)
  expect(localStorage.getItem(secondKey)).toBe(secondRaw)
  expect(listHouseholdDrafts(localStorage, scope)).toEqual({ kind: 'ok', drafts: [sibling] })

  const later = { ...draft, versionId: 'version-2' }
  expect(storeHouseholdDraft(localStorage, later)).toEqual({ kind: 'ok' })
  expect(discardHouseholdDraft(localStorage, scope, draft.id, draft.versionId)).toEqual({ kind: 'ok' })
  expect(listHouseholdDrafts(localStorage, scope)).toEqual({ kind: 'ok', drafts: expect.arrayContaining([later, sibling]) })
})

it('reports unreadable or misplaced envelopes and preserves both bad bytes and readable drafts', () => {
  expect(storeHouseholdDraft(localStorage, draft)).toEqual({ kind: 'ok' })
  const key = localStorage.key(0)!
  const raw = localStorage.getItem(key)!
  const sibling = { ...draft, id: 'editor-2' }
  expect(storeHouseholdDraft(localStorage, sibling)).toEqual({ kind: 'ok' })

  localStorage.setItem(key, '{broken')
  expect(listHouseholdDrafts(localStorage, scope)).toEqual({ kind: 'unreadable', drafts: [sibling] })
  expect(localStorage.getItem(key)).toBe('{broken')

  const misplaced = raw.replace('membership-1', 'membership-2')
  localStorage.setItem(key, misplaced)
  expect(listHouseholdDrafts(localStorage, scope)).toEqual({ kind: 'unreadable', drafts: [sibling] })
  expect(localStorage.getItem(key)).toBe(misplaced)
})

it('reports unavailable storage and quota errors', () => {
  expect(listHouseholdDrafts(null, scope)).toEqual({ kind: 'storage-error' })
  expect(storeHouseholdDraft(localStorage, draft)).toEqual({ kind: 'ok' })
  vi.spyOn(Storage.prototype, 'key').mockImplementation(() => { throw new Error('Storage is disabled') })
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Quota exceeded') })
  expect(listHouseholdDrafts(localStorage, scope)).toEqual({ kind: 'storage-error' })
  expect(storeHouseholdDraft(localStorage, draft)).toEqual({ kind: 'storage-error' })
  expect(discardHouseholdDraft(localStorage, scope, draft.id, draft.versionId)).toEqual({ kind: 'storage-error' })
})

it('releases storage after each successful save without accumulating dismissal markers', () => {
  const baseline = JSON.parse(readFileSync('docs/fixtures/plan-transfers-baseline.json', 'utf8'))
  for (let index = 0; index < 60; index++) {
    const saved = {
      ...draft, id: `editor-${index}`, document: baseline,
      base: { ...draft.base, document: baseline },
    }
    expect(storeHouseholdDraft(localStorage, saved)).toEqual({ kind: 'ok' })
    expect(removeOwnHouseholdDraft(localStorage, scope, saved.id, saved.versionId)).toEqual({ kind: 'ok' })
  }
  expect(localStorage.length).toBe(0)
})

it('only removes the exact saved version from the owning editor key', () => {
  const later = { ...draft, versionId: 'version-2' }
  const sibling = { ...later, id: 'editor-2' }
  expect(storeHouseholdDraft(localStorage, later)).toEqual({ kind: 'ok' })
  expect(storeHouseholdDraft(localStorage, sibling)).toEqual({ kind: 'ok' })

  expect(removeOwnHouseholdDraft(localStorage, scope, draft.id, draft.versionId)).toEqual({ kind: 'ok' })
  expect(listHouseholdDrafts(localStorage, scope)).toEqual({ kind: 'ok', drafts: expect.arrayContaining([later, sibling]) })

  expect(removeOwnHouseholdDraft(localStorage, scope, later.id, later.versionId)).toEqual({ kind: 'ok' })
  expect(removeOwnHouseholdDraft(localStorage, scope, later.id, later.versionId)).toEqual({ kind: 'ok' })
  expect(listHouseholdDrafts(localStorage, scope)).toEqual({ kind: 'ok', drafts: [sibling] })
  expect(localStorage.length).toBe(1)
})

it('reports an owner cleanup storage failure and leaves the draft recoverable', () => {
  expect(storeHouseholdDraft(localStorage, draft)).toEqual({ kind: 'ok' })
  vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => { throw new Error('Storage is disabled') })

  expect(removeOwnHouseholdDraft(localStorage, scope, draft.id, draft.versionId)).toEqual({ kind: 'storage-error' })
  expect(listHouseholdDrafts(localStorage, scope)).toEqual({ kind: 'ok', drafts: [draft] })
})
