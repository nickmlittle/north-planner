import { decodeBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { supabase } from './supabase'

export type HouseholdBudgetScope = {
  userId: string
  householdId: string
  membershipId: string
  adultId: string
}

export type BudgetVersion = { revision: number; document: BudgetDocument }
/** `document` is the JSON as it was sent, by this North or an older one. A retry must send it unchanged, so decode it only to compare or show it. */
export type HouseholdBudgetAttempt = { baseRevision: number; requestId: string; document: unknown }

type Unavailable = { kind: 'unavailable' }
type TransportError = { kind: 'transport-error' }
type InvalidData = { kind: 'invalid-data' }
type ReadFailure = Unavailable | TransportError | InvalidData

export type HouseholdBudgetRoute = ReadFailure
  | { kind: 'personal' }
  | { kind: 'shared'; scope: HouseholdBudgetScope; activeAdultIds: string[]; protectedAdultIds: string[] }

export type HouseholdBudgetRead = ReadFailure
  | { kind: 'loaded'; current: BudgetVersion; previous: BudgetVersion | null }

export type HouseholdBudgetSubmit = Unavailable | InvalidData
  | { kind: 'saved'; revision: number }
  | { kind: 'conflict'; revision: number }
  | { kind: 'uncertain'; reason: 'transport-error' | 'invalid-data' }

const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
const id = (value: unknown): value is string => typeof value === 'string' && value.length > 0
const ids = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every(id) && new Set(value).size === value.length

export const isBudgetRevision = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 2147483647

function decodeDocument(value: unknown): BudgetDocument | null {
  try {
    return decodeBudgetDocument(value)
  } catch {
    return null
  }
}

export function isHouseholdBudgetAttempt(value: unknown): value is HouseholdBudgetAttempt {
  return record(value) && isBudgetRevision(value.baseRevision) && id(value.requestId)
    && decodeDocument(value.document) !== null
}

function decodeVersion(value: unknown): BudgetVersion | null {
  if (!record(value) || !isBudgetRevision(value.revision)) return null
  const document = decodeDocument(value.document)
  return document ? { revision: value.revision, document } : null
}

// PostgREST can return an error after an HTTP success if the body cannot be parsed.
const successfulStatus = (status: number) => status >= 200 && status < 300

function membershipArgs(scope: HouseholdBudgetScope) {
  return { household_id: scope.householdId, expected_membership_id: scope.membershipId }
}

export async function getHouseholdBudgetRoute(userId: string): Promise<HouseholdBudgetRoute> {
  if (!supabase) return { kind: 'unavailable' }
  try {
    const { data, error, status } = await supabase.rpc('get_household_budget_route')
    if (error && !successfulStatus(status)) return { kind: error.code === '42501' ? 'unavailable' : 'transport-error' }
    if (error || !record(data)) return { kind: 'invalid-data' }
    if (data.kind === 'personal' || data.kind === 'unavailable') return { kind: data.kind }

    const { household_id, membership_id, adult_id, active_adult_ids, protected_adult_ids } = data
    if (data.kind !== 'shared' || !id(userId) || !id(household_id) || !id(membership_id) || !id(adult_id)
      || !ids(active_adult_ids) || !ids(protected_adult_ids)
      || !active_adult_ids.includes(adult_id) || !active_adult_ids.every(adultId => protected_adult_ids.includes(adultId))) {
      return { kind: 'invalid-data' }
    }
    return {
      kind: 'shared',
      scope: { userId, householdId: household_id, membershipId: membership_id, adultId: adult_id },
      activeAdultIds: active_adult_ids,
      protectedAdultIds: protected_adult_ids,
    }
  } catch {
    return { kind: 'transport-error' }
  }
}

export async function readHouseholdBudget(scope: HouseholdBudgetScope): Promise<HouseholdBudgetRead> {
  if (!supabase) return { kind: 'unavailable' }
  try {
    const { data, error, status } = await supabase.rpc('read_household_budget_snapshot', membershipArgs(scope))
    if (error && !successfulStatus(status)) return { kind: error.code === '42501' ? 'unavailable' : 'transport-error' }
    if (error || !record(data)) return { kind: 'invalid-data' }

    const current = decodeVersion(data)
    const previous = decodeVersion(data.previous)
    if (!current || (data.previous !== null && previous?.revision !== current.revision - 1)) {
      return { kind: 'invalid-data' }
    }
    return { kind: 'loaded', current, previous }
  } catch {
    return { kind: 'transport-error' }
  }
}

export async function submitHouseholdBudget(
  scope: HouseholdBudgetScope,
  attempt: HouseholdBudgetAttempt,
): Promise<HouseholdBudgetSubmit> {
  if (!supabase) return { kind: 'unavailable' }
  if (!isHouseholdBudgetAttempt(attempt)) return { kind: 'invalid-data' }

  try {
    // Receipts match the original JSON payload. Decoding can normalise it.
    const { data, error, status } = await supabase.rpc('save_household_budget', {
      ...membershipArgs(scope),
      expected_revision: attempt.baseRevision,
      request_id: attempt.requestId,
      document: attempt.document,
    })
    if (error) {
      if (successfulStatus(status)) return { kind: 'uncertain', reason: 'invalid-data' }
      if (error.code === '42501') return { kind: 'unavailable' }
      if (error.code === '22023' || error.code === '22P02') return { kind: 'invalid-data' }
      return { kind: 'uncertain', reason: 'transport-error' }
    }

    if (record(data) && isBudgetRevision(data.revision)) {
      if (data.status === 'saved' && data.revision === attempt.baseRevision + 1) {
        return { kind: 'saved', revision: data.revision }
      }
      if (data.status === 'conflict' && data.revision !== attempt.baseRevision) {
        return { kind: 'conflict', revision: data.revision }
      }
    }
    return { kind: 'uncertain', reason: 'invalid-data' }
  } catch {
    return { kind: 'uncertain', reason: 'transport-error' }
  }
}
