import { approveAgain, completeReturn, connect } from './connect.ts'
import { carryOn } from './catchUp.ts'
import { faultCode, type Deps } from './deps.ts'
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
}

/** Reached with no sign-in. Each path proves the caller for itself. */
export async function handleOpen(request: Request, deps: HandlerDeps): Promise<Response> {
  const { pathname, searchParams } = new URL(request.url)
  const [action] = pathname.replace(/^.*?\/accounts-open\/?/, '').split('/')
  try {
    if (action === 'return' && request.method === 'GET') {
      const connectionId = await completeReturn(deps, { state: searchParams.get('state') ?? undefined, code: searchParams.get('code') ?? undefined }).catch((error: unknown) => { deps.log('fault', faultCode(error)); return undefined })
      if (connectionId) deps.background(carryOn(deps, { connectionId }))
      return new Response(null, { status: 303, headers: { location: deps.northAddress, 'referrer-policy': 'no-referrer', 'cache-control': 'no-store' } })
    }
    return empty(404)
  } catch (error) {
    deps.log('fault', faultCode(error))
    return empty(500)
  }
}
