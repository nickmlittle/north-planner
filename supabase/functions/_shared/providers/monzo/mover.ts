import { OWN_KEY } from '../types.ts'
import type { Mover, PotCall } from '../mover.ts'

/** The only place a Monzo address that moves money is built. There are two, and neither can pay anyone. */
const ORIGIN = 'https://api.monzo.com'
/** Well inside the time a move holds its lock, and shorter than the database allows a call before asking what became of it. */
const LONGEST_MS = 25_000
const ACCOUNT_FIELD = { deposit: 'source_account_id', withdraw: 'destination_account_id' } as const

const isId = (value: string, kind: 'pot' | 'acc') => new RegExp(`^${kind}_[A-Za-z0-9_]+$`).test(value) && !value.endsWith('\n')

function address({ direction, potProviderId, accountProviderId, pence, key }: PotCall) {
  if (!Object.hasOwn(ACCOUNT_FIELD, direction) || !isId(potProviderId, 'pot') || !isId(accountProviderId, 'acc') || !Number.isSafeInteger(pence) || pence <= 0 || !OWN_KEY.test(key)) {
    throw new Error('That is not a move North may make.')
  }
  return `${ORIGIN}/pots/${potProviderId}/${direction}`
}

/** Monzo's documentation gives no error for too little money or a protected pot, so any no is only a no. */
const TURNED_AWAY = ['forbidden.insufficient_permissions', 'forbidden.verification_required']

export function monzoMover({ fetch, access, longestMs = LONGEST_MS }: { fetch: typeof globalThis.fetch; access: string; longestMs?: number }): Mover {
  return async call => {
    const url = address(call)
    let status: number, body: { id?: unknown; code?: unknown } | null
    try {
      const response = await fetch(url, {
        method: 'PUT', redirect: 'manual', signal: AbortSignal.timeout(longestMs),
        headers: { 'content-type': 'application/x-www-form-urlencoded', authorization: `Bearer ${access}` },
        body: new URLSearchParams({ [ACCOUNT_FIELD[call.direction]]: call.accountProviderId, amount: String(call.pence), dedupe_id: call.key }).toString(),
      })
      status = response.status
      body = await response.json().catch(() => null) as typeof body
    } catch {
      // What the network said may quote the request, so it goes no further.
      return 'no-answer'
    }
    // It answers with the pot. Anything else that says yes isn't an answer to this.
    if (status === 200) return body?.id === call.potProviderId ? 'accepted' : 'no-answer'
    if (status === 401 || status === 429 || (status === 403 && TURNED_AWAY.includes(String(body?.code)))) return 'turned-away'
    // A timeout and a conflict can both follow something that happened.
    return status >= 400 && status < 500 && status !== 408 && status !== 409 ? 'refused' : 'no-answer'
  }
}
