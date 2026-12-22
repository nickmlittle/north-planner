import { useSyncExternalStore } from 'react'
import { useSharedEditing } from './sharedEditing'

const TRANSFER_PERSON_KEY = 'north.transferPerson'
/** Fired on this window when the choice changes here (the `storage` event covers other tabs). */
const CHANGE_EVENT = 'north-transfer-person'

/**
 * Whose view it is: every page follows the signed-in adult (`useViewerPerson`). The choice stored here, which Settings ›
 * Sign-in and this device › On this device writes, is the local-only fallback for when nobody is signed in. A per-device
 * preference, not an identity.
 */

/** Whose transfers this device shows: an adult id or 'both'. Null when never chosen. */
function readTransferPerson(): string | null {
  try { return window.localStorage.getItem(TRANSFER_PERSON_KEY) } catch { return null }
}

export function rememberTransferPerson(value: string) {
  try { window.localStorage.setItem(TRANSFER_PERSON_KEY, value) } catch { /* Per-device convenience only. */ }
  try { window.dispatchEvent(new Event(CHANGE_EVENT)) } catch { /* No window (tests without one). */ }
}

/** The effective choice for a household: one adult needs no choice; a removed adult means ask again. */
function resolveTransferPerson(stored: string | null, adultIds: readonly string[]): string | 'both' | null {
  if (adultIds.length === 1) return adultIds[0]!
  if (stored === 'both' && adultIds.length > 1) return 'both'
  return stored && adultIds.includes(stored) ? stored : null
}

/** This device's person for Home: an adult id, or `both` when unset (a new device) or shared. */
export const devicePerson = (stored: string | null, adultIds: readonly string[]) => resolveTransferPerson(stored, adultIds) ?? 'both'

/** Whose Home this is: the signed-in adult when they're in the household, else the device's choice (local-only mode, or an adult since removed). */
export const viewerPerson = (signedInAdultId: string | undefined, stored: string | null, adultIds: readonly string[]) =>
  signedInAdultId && adultIds.includes(signedInAdultId) ? signedInAdultId : devicePerson(stored, adultIds)

const subscribe = (callback: () => void) => {
  window.addEventListener(CHANGE_EVENT, callback)
  window.addEventListener('storage', callback)
  return () => { window.removeEventListener(CHANGE_EVENT, callback); window.removeEventListener('storage', callback) }
}

/** The stored choice, kept live: Settings, Payday, Home and the nav badge all follow a change. */
export function useStoredTransferPerson(): string | null {
  return useSyncExternalStore(subscribe, readTransferPerson, () => null)
}

/** Whose view a page shows (`viewerPerson`), kept live. */
export function useViewerPerson(adultIds: readonly string[]): string {
  return viewerPerson(useSharedEditing()?.adultId, useStoredTransferPerson(), adultIds)
}

const PAYDAY_SENDER_KEY = 'north.paydaySender'

/**
 * Who's sending at a shared desk: asked by Payday on a device with no person, then remembered on
 * this computer until "Not you?". It never sets the device's person (Home stays shared).
 */
function readPaydaySender(): string | null {
  try { return window.localStorage.getItem(PAYDAY_SENDER_KEY) } catch { return null }
}

/** Remember (or, with null, forget) who's sending at this desk. */
export function rememberPaydaySender(value: string | null) {
  try { if (value) window.localStorage.setItem(PAYDAY_SENDER_KEY, value); else window.localStorage.removeItem(PAYDAY_SENDER_KEY) } catch { /* Per-device convenience only. */ }
  try { window.dispatchEvent(new Event(CHANGE_EVENT)) } catch { /* No window (tests without one). */ }
}

/** The desk's remembered sender, kept live. */
export function usePaydaySender(): string | null {
  return useSyncExternalStore(subscribe, readPaydaySender, () => null)
}
