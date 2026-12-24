import { unsettled } from '../domain/northMoves'
import type { AccountRows } from './accountsApi'
import { linkedOnly } from './bankRows'
import type { HouseholdBudgetScope } from './householdBudgetApi'

/**
 * The bank's last rows, kept on the device so North opens with the right balances when they can't be read. They hold real
 * balances, so each copy is one adult's in one household, and goes when they sign out or lose access.
 */

const PREFIX = 'north.account-rows.v1.'
const LISTS = ['connections', 'accounts', 'pots', 'readings', 'moves'] as const
const PARTS = ['userId', 'householdId', 'membershipId', 'adultId'] as const
const keyFor = (scope: HouseholdBudgetScope) => PREFIX + JSON.stringify(PARTS.map(part => scope[part]))

export function readKeptRows(scope: HouseholdBudgetScope): AccountRows | null {
  try {
    const rows = JSON.parse(window.localStorage.getItem(keyFor(scope)) ?? 'null') as AccountRows | null
    return rows && LISTS.every(name => Array.isArray(rows[name])) ? rows : null
  } catch {
    return null
  }
}

export function keepRows(scope: HouseholdBudgetScope, rows: AccountRows): void {
  const { connections, accounts, pots, readings, moves, stopped, transfers } = linkedOnly(rows)
  try {
    window.localStorage.setItem(keyFor(scope), JSON.stringify({ connections, accounts, pots, readings, moves, stopped, transfers: unsettled(transfers) }))
  } catch {
    // An older copy would open North on balances known to be out of date.
    try { window.localStorage.removeItem(keyFor(scope)) } catch { /* Nothing is kept here at all. */ }
  }
}

/** Removes every copy, except those for this adult or membership. */
export function forgetKeptRows(except?: Partial<HouseholdBudgetScope>): void {
  const isKept = (key: string) => {
    if (!except) return false
    try {
      const ids = JSON.parse(key.slice(PREFIX.length)) as unknown[]
      return PARTS.every((part, index) => except[part] === undefined || except[part] === ids[index])
    } catch { return false }
  }
  try {
    for (const key of Object.keys(window.localStorage)) if (key.startsWith(PREFIX) && !isKept(key)) window.localStorage.removeItem(key)
  } catch { /* Nothing is kept here at all. */ }
}
