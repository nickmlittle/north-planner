import { decodeBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import {
  isBudgetRevision, isHouseholdBudgetAttempt,
  type BudgetVersion, type HouseholdBudgetAttempt, type HouseholdBudgetScope,
} from './householdBudgetApi'

export type HouseholdBudgetDraft = {
  id: string
  versionId: string
  scope: HouseholdBudgetScope
  base: BudgetVersion
  document: BudgetDocument
  attempt: HouseholdBudgetAttempt | null
}

export type HouseholdDraftList = { kind: 'ok' | 'unreadable'; drafts: HouseholdBudgetDraft[] }
  | { kind: 'storage-error' }

export type HouseholdDraftWrite = { kind: 'ok' | 'invalid-data' | 'storage-error' }

type DraftStorage = Pick<Storage, 'length' | 'key' | 'getItem' | 'setItem'>
const storagePrefix = 'north.household-budget-draft.v1.'
const scopeIds = ({ userId, householdId, membershipId, adultId }: HouseholdBudgetScope) =>
  [userId, householdId, membershipId, adultId]

function scopeKey(scope: HouseholdBudgetScope) {
  return storagePrefix + JSON.stringify(scopeIds(scope))
}

function draftKey(scope: HouseholdBudgetScope, id: string) {
  return scopeKey(scope) + '.draft.' + JSON.stringify(id)
}

function dismissalKey(scope: HouseholdBudgetScope, id: string, versionId: string) {
  return scopeKey(scope) + '.dismissed.' + JSON.stringify([id, versionId])
}

function parseDraft(raw: string): HouseholdBudgetDraft | null {
  try {
    const draft = JSON.parse(raw) as Partial<HouseholdBudgetDraft> | null
    if (!draft || typeof draft.id !== 'string' || !draft.id || typeof draft.versionId !== 'string' || !draft.versionId
      || !draft.scope || !scopeIds(draft.scope).every(id => typeof id === 'string' && id.length > 0)
      || !draft.base || !isBudgetRevision(draft.base.revision)
      || (draft.attempt !== null && (!isHouseholdBudgetAttempt(draft.attempt) || draft.attempt.baseRevision !== draft.base.revision))) {
      return null
    }
    const base = decodeBudgetDocument(draft.base.document), document = decodeBudgetDocument(draft.document)
    if (!base || !document) return null
    // Keep the full base for review and the exact original attempt for a receipt retry.
    return { ...draft as HouseholdBudgetDraft, base: { ...draft.base, document: base }, document }
  } catch {
    return null
  }
}

export function listHouseholdDrafts(storage: DraftStorage | null, scope: HouseholdBudgetScope): HouseholdDraftList {
  if (!storage) return { kind: 'storage-error' }
  const prefix = scopeKey(scope) + '.draft.'
  const drafts: HouseholdBudgetDraft[] = []
  let unreadable = false
  try {
    for (let index = 0; index < storage.length; index++) {
      const key = storage.key(index)
      if (!key?.startsWith(prefix)) continue
      const raw = storage.getItem(key)
      if (raw === null) continue

      const draft = parseDraft(raw)
      if (!draft || key !== draftKey(draft.scope, draft.id)) {
        unreadable = true
        continue
      }
      const dismissal = storage.getItem(dismissalKey(scope, draft.id, draft.versionId))
      if (dismissal === null) drafts.push(draft)
      else if (dismissal !== '1') {
        unreadable = true
        drafts.push(draft)
      }
    }
  } catch {
    return { kind: 'storage-error' }
  }
  return { kind: unreadable ? 'unreadable' : 'ok', drafts }
}

export function storeHouseholdDraft(storage: DraftStorage | null, draft: HouseholdBudgetDraft): HouseholdDraftWrite {
  if (!storage) return { kind: 'storage-error' }
  let raw: string
  try {
    raw = JSON.stringify(draft)
  } catch {
    return { kind: 'invalid-data' }
  }
  const validated = parseDraft(raw)
  if (!validated) return { kind: 'invalid-data' }
  try {
    storage.setItem(draftKey(validated.scope, validated.id), raw)
    return { kind: 'ok' }
  } catch {
    return { kind: 'storage-error' }
  }
}

export function discardHouseholdDraft(
  storage: DraftStorage | null,
  scope: HouseholdBudgetScope,
  id: string,
  versionId: string,
): HouseholdDraftWrite {
  if (!storage) return { kind: 'storage-error' }
  if (!id || !versionId) return { kind: 'invalid-data' }
  try {
    // The owner can replace its draft concurrently. Only dismiss this observed version.
    storage.setItem(dismissalKey(scope, id, versionId), '1')
    return { kind: 'ok' }
  } catch {
    return { kind: 'storage-error' }
  }
}

/**
 * Removes one exact version and its payload. The caller must own the editor ID: the editor that
 * created it, or one that holds its Web Lock because that editor has gone. An editor uses this once
 * its work is saved, or once a recovered draft is durably stored again under the editor's own ID.
 *
 * This differs from discardHouseholdDraft, which a person's review uses on a draft it does not own.
 * That only records a dismissal and keeps the payload, so it can never remove a newer version that
 * the owner writes at the same moment. Removal reclaims the space, which store-before-send needs.
 */
export function removeOwnHouseholdDraft(
  storage: Pick<Storage, 'getItem' | 'removeItem'> | null,
  scope: HouseholdBudgetScope,
  id: string,
  versionId: string,
): HouseholdDraftWrite {
  if (!storage) return { kind: 'storage-error' }
  if (!id || !versionId) return { kind: 'invalid-data' }
  try {
    const key = draftKey(scope, id)
    const raw = storage.getItem(key)
    if (raw === null) return { kind: 'ok' }

    const draft = parseDraft(raw)
    if (!draft || key !== draftKey(draft.scope, draft.id)) return { kind: 'invalid-data' }
    if (draft.versionId === versionId) storage.removeItem(key)
    return { kind: 'ok' }
  } catch {
    return { kind: 'storage-error' }
  }
}
