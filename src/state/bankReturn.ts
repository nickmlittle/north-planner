import { finishSignIn, type AccountChange } from './accountsApi'
import type { HouseholdBudgetScope } from './householdBudgetApi'

/**
 * Coming back from signing in at a bank. The server sends this browser a ticket, and the sign-in is finished only when
 * the person who started it, signed in to North here, hands it back. North on another device or in another browser is
 * told nothing it could finish with: it can't tell whether the person who approved at the bank was the one holding it.
 */
const KEY = 'north.bank-return.v1'
/** As long as the server holds the sign-in. */
const LASTS_MS = 10 * 60_000

/** Before anything is drawn: takes the ticket out of the address, and keeps it while the person signs in to North. */
export function keepBankReturn(): void {
  const ticket = new URLSearchParams(window.location.hash.slice(1)).get('bank-return')
  if (!ticket) return
  window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
  // Not only for this tab, because an email link to North opens another.
  try { window.localStorage.setItem(KEY, JSON.stringify({ ticket, at: Date.now() })) } catch { /* They can start again. */ }
}

/** Someone has just come back from a bank's sign-in, and it isn't finished yet. */
export function isBackFromBank(): boolean {
  try { return window.localStorage.getItem(KEY) !== null } catch { return false }
}

/** Used once, whatever comes of it. */
function takeTicket(): string | undefined {
  try {
    const kept = JSON.parse(window.localStorage.getItem(KEY) ?? 'null') as { ticket?: unknown; at?: unknown } | null
    return kept && typeof kept.ticket === 'string' && typeof kept.at === 'number' && Date.now() - kept.at < LASTS_MS ? kept.ticket : undefined
  } catch {
    return undefined
  } finally {
    try { window.localStorage.removeItem(KEY) } catch { /* There was nothing. */ }
  }
}

let underWay: { membershipId: string; answer: Promise<AccountChange> } | undefined

/**
 * Finishes the sign-in this browser has just come back from. Undefined when there is none. `refused` with the reason
 * `other-sign-in`: they signed in at the bank as someone else than before. `failed`: start again, whatever the cause.
 */
export function finishBankReturn(scope: HouseholdBudgetScope): Promise<AccountChange | undefined> {
  const ticket = takeTicket()
  if (ticket) {
    const mine = { membershipId: scope.membershipId, answer: finishSignIn(scope, ticket) }
    underWay = mine
    void mine.answer.finally(() => { if (underWay === mine) underWay = undefined })
  }
  // A screen drawn a second time meanwhile gets the same answer.
  return underWay?.membershipId === scope.membershipId ? underWay.answer : Promise.resolve(undefined)
}
