import type { Provider } from './providers/types.ts'
import type { Store } from './store.ts'

/** One request's share of a longer piece of work. `until` is when to stop waiting for an approval. */
export type Step = { connectionId: string; holder?: string; until?: string }

export type Deps = {
  store: Store
  provider(name: string): Provider | undefined
  now(): Date
  /** A random UUID: unguessable, and safe in an address. */
  random(): string
  sleep(ms: number): Promise<void>
  /** What happened, in North's own words: never an amount, a name, a token or a provider's ID. */
  log(event: LogEvent, outcome: string): void
  /** Starts another request to carry on, because one may not run for long. */
  startNext(step: Step): Promise<void>
}
/** A fault's code, where it has one. Its message could quote what was being done, so that is never logged. */
export function faultCode(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code
  return typeof code === 'string' && /^[A-Z0-9_]{3,30}$/.test(code) ? code : 'unknown'
}
export type LogEvent = 'fault' | 'connect' | 'return' | 'approval' | 'approve-again' | 'renew' | 'refresh' | 'catch-up' | 'disconnect' | 'stop' | 'resume' | 'daily'

/** A lock lasts this long unless its holder renews it. */
export const LOCK_SECONDS = 120
