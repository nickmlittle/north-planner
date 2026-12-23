import type { Call } from '../types.ts'

/** The only place a Monzo address is built. Anything that isn't on the list throws before it is sent. */
const ORIGIN = 'https://api.monzo.com'
const SIGN_IN = 'https://auth.monzo.com/'

/** Well inside the time a refresh holds its lock, so a call that hangs never outlives it. */
const LONGEST_MS = 25_000

type Values = Record<string, string>
type Allowed = { required?: string[]; optional?: string[]; valid?: (values: Values) => boolean }

const isTime = (value = '') => /^\d{4}-\d\d-\d\dT/.test(value) && !Number.isNaN(Date.parse(value))
const TOKEN_FORMS: Record<string, string[]> = {
  authorization_code: ['grant_type', 'code', 'redirect_uri'],
  refresh_token: ['grant_type', 'refresh_token'],
}

const LIST = new Map<string, { query?: Allowed; form?: Allowed }>([
  ['GET /ping/whoami', {}],
  ['GET /accounts', {}],
  ['GET /balance', { query: { required: ['account_id'] } }],
  ['GET /pots', { query: { required: ['current_account_id'] } }],
  ['GET /webhooks', { query: { required: ['account_id'] } }],
  ['GET /transactions', { query: { required: ['account_id', 'since', 'before', 'limit'], optional: ['expand[]'], valid: values => isTime(values.since) && isTime(values.before) } }],
  ['POST /oauth2/logout', {}],
  ['POST /oauth2/token', { form: { required: ['grant_type'], optional: ['code', 'redirect_uri', 'refresh_token'],
    valid: values => !!TOKEN_FORMS[values.grant_type!] && sameKeys(values, TOKEN_FORMS[values.grant_type!]!) } }],
])

/** Only North's own address, with a key at the end and nothing after it. `webhooks` is that address without the key. */
const isOwnWebhook = (url: string, webhooks?: string) =>
  !!webhooks && /^https:\/\/[^/]+\/(?:.+\/)?accounts-open\/webhook\/$/.test(webhooks) && url.startsWith(webhooks) && /^[0-9a-f]{64}$/.test(url.slice(webhooks.length))

/** What may be sent with a call, or nothing when North may not make it. The only calls with an ID in the path are here. */
function allowedFor(method: string, path: string, webhooks?: string): { query?: Allowed; form?: Allowed } | undefined {
  if (method === 'DELETE') return /^\/webhooks\/[A-Za-z0-9_]+$/.test(path) ? {} : undefined
  if (method === 'POST' && path === '/webhooks') return { form: { required: ['account_id', 'url'], valid: values => isOwnWebhook(values.url!, webhooks) } }
  return LIST.get(`${method} ${path}`)
}

const sameKeys = (values: Values, keys: string[]) => Object.keys(values).length === keys.length && keys.every(key => !!values[key])

function fits(allowed: Allowed | undefined, values: Values) {
  const known = new Set([...allowed?.required ?? [], ...allowed?.optional ?? []])
  return Object.keys(values).every(key => known.has(key)) && (allowed?.required ?? []).every(key => !!values[key]) && (allowed?.valid?.(values) ?? true)
}

/** Where the person signs in to Monzo. */
export const approvalAddress = (clientId: string, returnAddress: string, state: string) =>
  `${SIGN_IN}?${new URLSearchParams({ client_id: clientId, redirect_uri: returnAddress, response_type: 'code', state }).toString()}`

export type MonzoClient = { id: string; secret: string }

/** The client details are added here, so nothing above this line ever holds them. */
export function monzoCall({ fetch, client, access, webhooks, longestMs = LONGEST_MS }: { fetch: typeof globalThis.fetch; client: MonzoClient; access?: string; webhooks?: string; longestMs?: number }): Call {
  return async (method, path, query = {}, form = {}) => {
    const allowed = allowedFor(method, path, webhooks)
    if (!allowed || !fits(allowed.query, query) || !fits(allowed.form, form)) throw new Error('That call is not on the list North may make.')
    const search = new URLSearchParams(query).toString()
    const signingIn = path === '/oauth2/token'
    const sent = signingIn ? { ...form, client_id: client.id, client_secret: client.secret } : form
    const filled = Object.keys(sent).length > 0
    try {
      const response = await fetch(`${ORIGIN}${path}${search && `?${search}`}`, {
        method, redirect: 'manual', signal: AbortSignal.timeout(longestMs),
        headers: { ...filled ? { 'content-type': 'application/x-www-form-urlencoded' } : {}, ...signingIn ? {} : { authorization: `Bearer ${access ?? ''}` } },
        ...filled ? { body: new URLSearchParams(sent).toString() } : {},
      })
      return { status: response.status, body: await response.json().catch(() => null) as unknown }
    } catch {
      // What the network said may quote the request, so it goes no further.
      return { status: 0, body: null }
    }
  }
}
