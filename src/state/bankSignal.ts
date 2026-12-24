import type { HouseholdBudgetScope } from './householdBudgetApi'
import { supabase } from './supabase'

/** How long after the server closes the line to open another. */
export const AGAIN_MS = 5000

/** A line being left still has its name, and the library would hand it back in place of a new one. */
let leaving: Promise<unknown> = Promise.resolve()

/**
 * Calls `onChange` when the server says a refresh changed what this adult can see, until the answer is called. The
 * message says nothing else: what changed is read as it always is. Anything sent while nobody was listening is lost,
 * so each time the line comes up counts as a change too. With no line to be had, North still reads on coming back to it.
 */
export function watchBank(scope: HouseholdBudgetScope, onChange: () => void): () => void {
  const client = supabase
  let stopped = false, timer: ReturnType<typeof setTimeout> | undefined
  let hangUp = () => undefined as void
  const heard = () => { if (!stopped) onChange() }
  const listen = async () => {
    await leaving
    if (!client || stopped) return
    // The server lets a person onto a private line by their sign-in.
    await client.realtime.setAuth()
    if (stopped) return
    const channel = client.channel(`bank:${scope.membershipId}`, { config: { private: true, broadcast: { replication_ready: true } } })
    hangUp = () => { leaving = client.removeChannel(channel).catch(() => undefined) }
    channel
      .on('broadcast', { event: 'changed' }, heard)
      // Joined, and then able to pass on what the database sends, which can be a moment later.
      .on('system', {}, heard)
      .subscribe(status => {
        if (status === 'SUBSCRIBED') heard()
        // It joins again by itself after an error or a drop, but not once the server has closed it.
        else if (status === 'CLOSED' && !stopped) timer = setTimeout(start, AGAIN_MS)
      })
  }
  const start = () => { listen().catch(() => undefined) }
  start()
  return () => {
    stopped = true
    clearTimeout(timer)
    hangUp()
  }
}
