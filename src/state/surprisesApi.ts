import type { SurpriseMark } from '../domain/surprises'
import type { HouseholdBudgetScope } from './householdBudgetApi'
import { supabase } from './supabase'

/** `failed` covers everything short of a full, readable list: the caller then hides rather than guesses. */
export type SurprisesRead = { kind: 'loaded'; marks: SurpriseMark[] } | { kind: 'failed' }
/** `refused`: the household's rules turned it down, so trying again won't help. `failed`: it may not have arrived. */
export type SurpriseChange = { kind: 'done' } | { kind: 'refused' } | { kind: 'failed' }

const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
const id = (value: unknown): value is string => typeof value === 'string' && value.length > 0
const optionalText = (value: unknown): value is string | null => value === null || id(value)
const optionalTime = (value: unknown): value is string | null => value === null || id(value) && !Number.isNaN(Date.parse(value))

function membershipArgs(scope: HouseholdBudgetScope) {
  return { household_id: scope.householdId, expected_membership_id: scope.membershipId }
}

function decodeMark(row: unknown): SurpriseMark | null {
  if (!record(row)) return null
  const { transaction_id, purchaser_adult_id, reveal_on, reveal_at, revealed_at } = row
  if (!id(transaction_id) || !id(purchaser_adult_id) || !optionalText(reveal_on) || !optionalTime(reveal_at) || !optionalTime(revealed_at)) return null
  return {
    transactionId: transaction_id, purchaserId: purchaser_adult_id,
    ...reveal_on ? { revealOn: reveal_on } : {}, ...reveal_at ? { revealAt: reveal_at } : {}, ...revealed_at ? { revealedAt: revealed_at } : {},
  }
}

/** Rows asked for at a time: under any cap the server puts on one answer, so no mark is cut off unseen. */
const PAGE = 500

/**
 * Every mark in the household, newest first. It is read a page at a time until a page comes back with no rows, each
 * starting after the rows already read, so a server that answers with fewer rows than asked for still gives them all.
 * The order ends on the table's key, so it is the same for every page. One page or one row that can't be read fails the
 * whole read.
 */
export async function readSurprises(scope: HouseholdBudgetScope): Promise<SurprisesRead> {
  if (!supabase) return { kind: 'failed' }
  try {
    const marks: SurpriseMark[] = []
    for (;;) {
      const { data, error } = await supabase.from('household_surprises')
        .select('transaction_id, purchaser_adult_id, reveal_on, reveal_at, revealed_at')
        .eq('household_id', scope.householdId)
        .order('created_at', { ascending: false }).order('transaction_id').order('purchaser_adult_id')
        .range(marks.length, marks.length + PAGE - 1)
      if (error || !Array.isArray(data)) return { kind: 'failed' }
      if (!data.length) return { kind: 'loaded', marks }
      for (const row of data as unknown[]) {
        const mark = decodeMark(row)
        if (!mark) return { kind: 'failed' }
        marks.push(mark)
      }
    }
  } catch {
    return { kind: 'failed' }
  }
}

async function change(name: string, args: Record<string, unknown>): Promise<SurpriseChange> {
  if (!supabase) return { kind: 'failed' }
  try {
    const { error } = await supabase.rpc(name, args)
    if (!error) return { kind: 'done' }
    return { kind: error.code === '22023' ? 'refused' : 'failed' }
  } catch {
    return { kind: 'failed' }
  }
}

/** Hide one of the caller's own purchases, or change the day on a mark not yet revealed. No day: until they reveal it. */
export function markSurprise(scope: HouseholdBudgetScope, transactionId: string, revealOn?: string): Promise<SurpriseChange> {
  return change('mark_household_surprise', { ...membershipArgs(scope), transaction_id: transactionId, reveal_on: revealOn ?? null })
}

/** `null` clears the day. */
export function setSurpriseDay(scope: HouseholdBudgetScope, transactionId: string, revealOn: string | null): Promise<SurpriseChange> {
  return change('set_household_surprise_day', { ...membershipArgs(scope), transaction_id: transactionId, reveal_on: revealOn })
}

/** Reveal now. It can't be hidden again. */
export function revealSurprise(scope: HouseholdBudgetScope, transactionId: string): Promise<SurpriseChange> {
  return change('reveal_household_surprise', { ...membershipArgs(scope), transaction_id: transactionId })
}
