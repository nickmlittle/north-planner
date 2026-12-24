import { approveAgain, connect, disconnect, finishSignIn, holdReturn } from './connect.ts'
import { carryOn, prompt } from './catchUp.ts'
import { faultCode, type Deps, type Step } from './deps.ts'
import { messageArrived, takeStep } from './messages.ts'
import type { Member } from './store.ts'
import { removeWebhooks } from './webhooks.ts'

export type HandlerDeps = Deps & {
  /** The browser addresses North is served from. */
  origins: string[]
  /** North's Connections screen. */
  northAddress: string
  /** Known to the functions and the daily schedule, and to nobody else. */
  sharedSecret: string
  /** The signed-in person a token belongs to. */
  user(token: string): Promise<string | undefined>
  /** Work that carries on after the reply is sent. */
  background(work: Promise<unknown>): void
}

const id = (value: unknown): value is string => typeof value === 'string' && value.length > 0
const empty = (status: number) => new Response(null, { status })

type Act = (member: Member, body: Record<string, unknown>, token: string) => Promise<Record<string, unknown>>

/** Signed-in operations: `POST { action, household_id, membership_id, … }`. */
export const handleAccounts = (request: Request, deps: HandlerDeps): Promise<Response> => answerSignedIn(request, deps, action => {
  const act = Object.hasOwn(ACTIONS, action) ? ACTIONS[action] : undefined
  return act && ((member, body) => act(deps, member, body))
})

/** What every signed-in operation is asked and answered through, whichever function it is in. */
export async function answerSignedIn(request: Request, deps: Pick<HandlerDeps, 'origins' | 'user' | 'log'>, find: (action: string) => Act | undefined): Promise<Response> {
  const origin = request.headers.get('origin')
  if (!origin || !deps.origins.includes(origin)) return empty(403)
  const headers = { 'access-control-allow-origin': origin, vary: 'origin', 'cache-control': 'no-store' }
  const reply = (status: number, body: unknown) => Response.json(body, { status, headers })
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: { ...headers, 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type', 'access-control-max-age': '600' } })
  }
  if (request.method !== 'POST') return reply(405, { refused: 'unavailable' })
  try {
    const token = /^Bearer (.+)$/.exec(request.headers.get('authorization') ?? '')?.[1]
    const userId = token && await deps.user(token)
    if (!userId) return reply(401, { refused: 'unavailable' })
    const body = await request.json().catch(() => null) as Record<string, unknown> | null
    const action = body && id(body.action) ? find(body.action) : undefined
    if (!body || !action || !id(body.household_id) || !id(body.membership_id)) return reply(400, { refused: 'unavailable' })
    const answer = await action({ userId, householdId: body.household_id, membershipId: body.membership_id }, body, token)
    return reply('refused' in answer && answer.refused === 'unavailable' ? 403 : 200, answer)
  } catch (error) {
    deps.log('fault', faultCode(error))
    return reply(500, { refused: 'failed' })
  }
}

type Action = (deps: HandlerDeps, member: Member, body: Record<string, unknown>) => Promise<Record<string, unknown>>
const ACTIONS: Record<string, Action> = {
  connect: (deps, member, body) => connect(deps, member, String(body.provider)),
  'approve-again': (deps, member, body) => approveAgain(deps, member, String(body.connection_id)),
  /** Asked by the page the person came back to, as whoever is signed in there. */
  async 'finish-sign-in'(deps, member, body) {
    const finished = await finishSignIn(deps, member, String(body.ticket))
    if ('refused' in finished) return finished
    deps.background(carryOn(deps, { connectionId: finished.connectionId }))
    return { signed_in: true }
  },
  /** The screen is waiting for an approval, so a wait that stopped is started again. */
  async check(deps, member, body) {
    const connectionId = String(body.connection_id)
    if (!await deps.store.ownsConnection(member, connectionId)) return { refused: 'unavailable' }
    const connection = await deps.store.readConnection(connectionId)
    if (connection?.tokens && ['awaiting-approval', 'catching-up'].includes(connection.state)) deps.background(carryOn(deps, { connectionId }))
    return { state: connection?.state }
  },
  async refresh(deps, member) {
    const connections = await deps.store.connectionsToRefresh(member)
    if (!connections) return { refused: 'unavailable' }
    return { outcomes: await Promise.all(connections.map(async connectionId => ({ connection_id: connectionId, outcome: await prompt(deps, connectionId) }))) }
  },
  disconnect: (deps, member, body) => disconnect(deps, member, String(body.connection_id), body.delete_data === true),
  async stop(deps, member) {
    if (!await deps.store.stopSync(member)) return { refused: 'unavailable' }
    deps.log('stop', 'stopped')
    return { stopped: true }
  },
  async resume(deps, member) {
    if (!await deps.store.resumeSync(member)) return { refused: 'unavailable' }
    deps.log('resume', 'resumed')
    return { stopped: false }
  },
}

/** Compares every character, so the time taken says nothing about where two differ. */
function same(given: string | null, wanted: string) {
  let different = given?.length === wanted.length && wanted ? 0 : 1
  for (let index = 0; index < wanted.length; index += 1) different |= (given?.charCodeAt(index) ?? 0) ^ wanted.charCodeAt(index)
  return different === 0
}

async function daily(deps: HandlerDeps) {
  const each = async (connectionIds: string[], work: (connectionId: string) => Promise<unknown>) => {
    for (const connectionId of connectionIds) await work(connectionId).catch((error: unknown) => { deps.log('fault', faultCode(error)) })
  }
  await each(await deps.store.idleConnections(), async connectionId => {
    const connection = await deps.store.readConnection(connectionId)
    const adapter = connection?.tokens && deps.provider(connection.provider)?.adapter(connection.tokens.access)
    if (adapter) await removeWebhooks(deps, connectionId, adapter)
  })
  const ended = await deps.store.endIdle()
  deps.log('daily', ended ? 'ended-idle' : 'started')
  await each(await deps.store.connectionsDue(), async connectionId => {
    await deps.store.setWebhooksDue(connectionId, true)
    await prompt(deps, connectionId)
  })
}

const stepOf = (value: unknown): Step | undefined => {
  const step = value as Partial<Record<'connectionId' | 'work' | 'holder' | 'until', unknown>> | null
  if (!step || !id(step.connectionId)) return undefined
  const { connectionId, holder, until, work } = step
  if (work === 'refresh') return { connectionId, work }
  if (work === 'messages' || work === 'messages-again') return id(holder) && id(until) && !Number.isNaN(Date.parse(until)) ? { connectionId, work, holder, until } : undefined
  return work === undefined ? { connectionId, ...id(holder) ? { holder } : {}, ...id(until) ? { until } : {} } : undefined
}

/** Reached with no sign-in. Each path proves the caller for itself. */
export async function handleOpen(request: Request, deps: HandlerDeps): Promise<Response> {
  const { pathname, searchParams } = new URL(request.url)
  const [action, key] = pathname.replace(/^.*?\/accounts-open\/?/, '').split('/')
  try {
    if (action === 'return' && request.method === 'GET') {
      const ticket = await holdReturn(deps, { state: searchParams.get('state') ?? undefined, code: searchParams.get('code') ?? undefined }).catch((error: unknown) => { deps.log('fault', faultCode(error)); return undefined })
      const address = new URL(deps.northAddress)
      // After the #, so it is never sent to a server or logged by one. North's page takes it out of the address at once.
      if (ticket) address.hash = `bank-return=${ticket}`
      return new Response(null, { status: 303, headers: { location: address.href, 'referrer-policy': 'no-referrer', 'cache-control': 'no-store' } })
    }
    if (action === 'webhook' && request.method === 'POST') {
      // What it says is never read, and the answer has gone before anything is known about the key.
      deps.background(messageArrived(deps, key ?? ''))
      return empty(200)
    }
    if ((action === 'daily' || action === 'catch-up') && request.method === 'POST') {
      if (!same(request.headers.get('x-accounts-secret'), deps.sharedSecret)) return empty(401)
      const step = action === 'catch-up' ? stepOf(await request.json().catch(() => null)) : undefined
      if (action === 'catch-up' && !step) return empty(400)
      deps.background(step ? takeStep(deps, step) : daily(deps))
      return empty(202)
    }
    return empty(404)
  } catch (error) {
    deps.log('fault', faultCode(error))
    return empty(500)
  }
}
