import type { BudgetPerson } from '../../domain/budgetDocument'
import { saveStatusLabel } from '../../components/saveStatus'
import { devicePerson } from '../../state/transferPerson'

/** The save status in words: local storage says where it's saved. */
export function savedWords(status: string, warning: string, signedIn: boolean) {
  const label = saveStatusLabel(status, warning)
  return !signedIn && label === 'Saved' ? 'Saved on this device' : label
}

/**
 * Who's using North here: this device's person, else the adult the account's email is named after, else the only
 * adult. Null when none of those says.
 */
export function whoIsHere(adults: readonly BudgetPerson[], storedPerson: string | null, email?: string): string | null {
  const person = devicePerson(storedPerson, adults.map(adult => adult.id))
  const named = adults.find(adult => adult.id === person)?.name.trim()
  if (named) return named
  const local = email?.split('@')[0]?.split(/[._+-]/)[0]?.toLowerCase()
  const byEmail = local ? adults.find(adult => adult.name.trim().toLowerCase() === local) : undefined
  return byEmail?.name.trim() || null
}

/** Settings' first line: "Ada · ada@example.com · Saved". */
export function signedInLine(who: string | null, email: string | undefined, saved: string) {
  return [who, email, saved].filter(Boolean).join(' · ')
}
