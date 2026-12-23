import { carryOn, prompt } from './catchUp.ts'
import type { Deps, Step } from './deps.ts'
import { backOffLeft } from './refresh.ts'

/** Every key is this shape, so anything else is turned away without asking the database. */
const KEY = /^[0-9a-f]{64}$/
/** A burst about one thing is over by then, and the bank's own answers have caught up with it. */
const SETTLE_MS = 1_000
/** One request may live 150 seconds, and still has to refresh after its wait. */
const LONGEST_WAIT_MS = 60_000

type MessageStep = Extract<Step, { work: 'messages' | 'messages-again' }>

/**
 * A bank's message is only a nudge. The first one waits a moment and then refreshes; any that arrive while it waits are
 * answered by that refresh, which starts after them. How soon the next may start is the database's rule, so messages
 * can't make refreshes without end, and one that comes too soon waits its turn instead of being dropped.
 */
export async function messageArrived(deps: Deps, key: string): Promise<void> {
  const connectionId = KEY.test(key) ? await deps.store.connectionForWebhook(key) : undefined
  if (connectionId) await wait(deps, connectionId, SETTLE_MS, 'messages')
}

async function wait(deps: Deps, connectionId: string, atLeastMs: number, work: MessageStep['work']) {
  const holder = deps.random()
  const ms = await deps.store.waitForMessages({ connectionId, holder }, atLeastMs)
  if (ms !== undefined) await refreshAfterWait(deps, { connectionId, holder, work, until: new Date(deps.now().getTime() + ms).toISOString() })
}

async function refreshAfterWait(deps: Deps, step: MessageStep) {
  const left = Date.parse(step.until) - deps.now().getTime()
  if (left > 0) await deps.sleep(Math.min(left, LONGEST_WAIT_MS))
  if (left > LONGEST_WAIT_MS) return deps.startNext(step)
  // Ended first, so a message that arrives from here on gets a wait of its own.
  if (!await deps.store.endMessageWait(step)) return
  if (await prompt(deps, step.connectionId) !== 'limited' || step.work === 'messages-again') return
  // The bank said to slow down, so what the message was about hasn't been read. Once more, when it may be.
  const connection = await deps.store.readConnection(step.connectionId)
  if (connection) await wait(deps, step.connectionId, Math.max(SETTLE_MS, backOffLeft(deps, connection)), 'messages-again')
}

/** Carries on what an earlier request began. */
export async function takeStep(deps: Deps, step: Step): Promise<unknown> {
  if (step.work === 'refresh') return prompt(deps, step.connectionId)
  return step.work ? refreshAfterWait(deps, step) : carryOn(deps, step)
}
