import pg from 'npm:pg@8.23.1'
import { asServer } from './database.ts'
import { faultCode } from './deps.ts'
import type { HandlerDeps } from './handlers.ts'
import { keptBank, madeUpProvider } from './providers/made-up/adapter.ts'
import { monzoCall } from './providers/monzo/calls.ts'
import { monzoProvider } from './providers/monzo/provider.ts'
import { databaseStore, type Database } from './store.ts'

/** The one file that reads the environment. Everything else is given what it needs. */
function setting(name: string): string {
  const value = Deno.env.get(name)
  if (!value) throw new Error(`${name} is not set`)
  return value
}

const now = () => new Date()

export const runtimeDeps = (): HandlerDeps => runtime().deps

export function runtime(): { deps: HandlerDeps; database: Database } {
  const pool = new pg.Pool({ connectionString: setting('SUPABASE_DB_URL'), max: 2, idleTimeoutMillis: 10_000 })
  pool.on('error', () => undefined)

  const returnAddress = setting('ACCOUNTS_RETURN_ADDRESS')
  // Messages come to the same function as the return. A bank could never reach a rehearsal on this machine, so there is none.
  const webhooks = new URL('webhook/', returnAddress)
  const webhookBase = webhooks.protocol === 'https:' ? webhooks.href : undefined
  const northAddress = setting('NORTH_CONNECTIONS_ADDRESS')
  const sharedSecret = setting('ACCOUNTS_SHARED_SECRET')
  const api = setting('SUPABASE_URL')
  const clientId = Deno.env.get('MONZO_CLIENT_ID')
  const clientSecret = Deno.env.get('MONZO_CLIENT_SECRET')
  const monzo = clientId && clientSecret
    ? monzoProvider({ clientId, returnAddress, now, callWith: access => monzoCall({ fetch, client: { id: clientId, secret: clientSecret }, access, webhooks: webhookBase }) }) : undefined

  // Only for rehearsing on the local stack. Production never sets it.
  const keptAt = Deno.env.get('MADE_UP_BANK')
  const madeUp = Deno.env.get('MADE_UP_PROVIDER') === 'on' ? madeUpProvider({ returnAddress, now, ...keptAt ? { bank: keptBank(fetch, keptAt) } : {} }) : undefined

  const database = asServer(pool)
  return { database, deps: {
    store: databaseStore(database), now, random: () => crypto.randomUUID(), sharedSecret, northAddress, origins: [new URL(northAddress).origin],
    provider: name => name === 'monzo' ? monzo : name === 'made-up' ? madeUp : undefined,
    ...webhookBase ? { webhookAddress: (key: string) => `${webhookBase}${key}` } : {},
    sleep: ms => new Promise(resolve => { setTimeout(resolve, ms) }),
    log: (event, outcome) => { console.log(`${event}: ${outcome}`) },
    startNext: async step => {
      await fetch(`${api}/functions/v1/accounts-open/catch-up`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-accounts-secret': sharedSecret }, body: JSON.stringify(step) })
    },
    // Asking the sign-in service refuses a token that has been signed out, as well as a false one.
    user: async token => {
      const response = await fetch(`${api}/auth/v1/user`, { headers: { authorization: `Bearer ${token}`, apikey: setting('SUPABASE_ANON_KEY') } })
      const person = response.ok ? await response.json() as { id?: unknown } : undefined
      return typeof person?.id === 'string' ? person.id : undefined
    },
    background: work => { EdgeRuntime.waitUntil(work.catch((error: unknown) => { console.log(`fault: ${faultCode(error)}`) })) },
  } }
}
