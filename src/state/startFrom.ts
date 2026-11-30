import type { StartFrom } from '../domain/homeInbox'

/** A page opened from a Start <Month> line carries where it came from in its history state (like northBringIn). */
export function startFromState(): StartFrom | null {
  const value = window.history.state?.northStartMonth as Partial<StartFrom> | undefined
  return value && typeof value.month === 'string' && typeof value.line === 'number' && typeof value.of === 'number' ? value as StartFrom : null
}
