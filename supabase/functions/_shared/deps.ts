import type { Provider } from './providers/types.ts'
import type { Store } from './store.ts'

/** What follows a sign-in. `until` is when to stop waiting for an approval. */
export type SignInStep = { connectionId: string; work?: undefined; holder?: string; until?: string }
/** One request's share of a longer piece of work. */
export type Step =
  | SignInStep
  /** One more refresh, for someone who asked while the last one ran. */
  | { connectionId: string; work: 'refresh' }
  /** A bank's message is waiting its turn, which comes at `until`. `messages-again`: its first turn was refused. */
  | { connectionId: string; work: 'messages' | 'messages-again'; holder: string; until: string }

export type Deps = {
  store: Store
  provider(name: string): Provider | undefined
  now(): Date
  /** A random UUID: unguessable, and safe in an address. */
  random(): string
  /** Where a provider sends its messages about a connection, from its key. Left out when no provider could reach it. */
  webhookAddress?(key: string): string
  sleep(ms: number): Promise<void>
  /** What happened, in North's own words: never an amount, a name, a token, a provider's ID or a webhook's address. */
  log(event: LogEvent, outcome: string): void
  /** Starts another request to carry on, because one may not run for long. */
  startNext(step: Step): Promise<void>
}
/** A fault's code, where it has one. Its message could quote what was being done, so that is never logged. */
export function faultCode(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code
  return typeof code === 'string' && /^[A-Z0-9_]{3,30}$/.test(code) ? code : 'unknown'
}
export type LogEvent = 'fault' | 'connect' | 'return' | 'finish' | 'approval' | 'approve-again' | 'renew' | 'refresh' | 'catch-up' | 'disconnect' | 'stop' | 'resume' | 'daily' | 'webhooks' | 'transfer'

/** A lock lasts this long unless its holder renews it. */
export const LOCK_SECONDS = 120
