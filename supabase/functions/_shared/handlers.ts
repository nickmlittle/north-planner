import { approveAgain, completeReturn, connect, disconnect, type Returned } from './connect.ts'
import { carryOn, prompt } from './catchUp.ts'
import { faultCode, type Deps, type Step } from './deps.ts'
import type { Member } from './store.ts'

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

/** Signed-in operations: `POST { action, household_id, membership_id, … }`. */
export async function handleAccounts(request: Request, deps: HandlerDeps): Promise<Response> {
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
    const action = body && id(body.action) ? ACTIONS[body.action] : undefined
    if (!body || !action || !id(body.household_id) || !id(body.membership_id)) return reply(400, { refused: 'unavailable' })
    const answer = await action(deps, { userId, householdId: body.household_id, membershipId: body.membership_id }, body)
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
  const ended = await deps.store.endIdle()
  deps.log('daily', ended ? 'ended-idle' : 'started')
  for (const connectionId of await deps.store.connectionsDue()) await prompt(deps, connectionId).catch((error: unknown) => { deps.log('fault', faultCode(error)) })
}

const stepOf = (value: unknown): Step | undefined => {
  const step = value as Partial<Step> | null
  return step && id(step.connectionId) ? { connectionId: step.connectionId, ...id(step.holder) ? { holder: step.holder } : {}, ...id(step.until) ? { until: step.until } : {} } : undefined
}

/** Reached with no sign-in. Each path proves the caller for itself. */
export async function handleOpen(request: Request, deps: HandlerDeps): Promise<Response> {
  const { pathname, searchParams } = new URL(request.url)
  const [action, key] = pathname.replace(/^.*?\/accounts-open\/?/, '').split('/')
  try {
    if (action === 'return' && request.method === 'GET') {
      const { connectionId, otherSignIn }: Returned = await completeReturn(deps, { state: searchParams.get('state') ?? undefined, code: searchParams.get('code') ?? undefined }).catch((error: unknown) => { deps.log('fault', faultCode(error)); return {} })
      if (connectionId) deps.background(carryOn(deps, { connectionId }))
      const address = new URL(deps.northAddress)
      if (otherSignIn) address.searchParams.set('bank', 'other-sign-in')
      return new Response(null, { status: 303, headers: { location: address.href, 'referrer-policy': 'no-referrer', 'cache-control': 'no-store' } })
    }
    if (action === 'webhook' && request.method === 'POST') {
      // Only a nudge. What it says is never read, and the answer is the same whether or not the key is known.
      deps.background(deps.store.connectionForWebhook(key ?? '').then(connectionId => connectionId && prompt(deps, connectionId)))
      return empty(200)
    }
    if ((action === 'daily' || action === 'catch-up') && request.method === 'POST') {
      if (!same(request.headers.get('x-accounts-secret'), deps.sharedSecret)) return empty(401)
      const step = action === 'catch-up' ? stepOf(await request.json().catch(() => null)) : undefined
      if (action === 'catch-up' && !step) return empty(400)
      deps.background(step ? carryOn(deps, step) : daily(deps))
      return empty(202)
    }
    return empty(404)
  } catch (error) {
    deps.log('fault', faultCode(error))
    return empty(500)
  }
}
