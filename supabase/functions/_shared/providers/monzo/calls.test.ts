import { describe, expect, it, vi } from 'vitest'
import { monzoCall } from './calls.ts'

const client = { id: 'client-north', secret: 'made-up-client-secret' }
const setup = (response: Response | Error = Response.json({ ok: true })) => {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => { if (response instanceof Error) throw response; return response.clone() })
  return { fetch, call: monzoCall({ fetch, client, access: 'made-up-access' }) }
}
const range = { account_id: 'acc_ada', since: '2027-01-01T00:00:00Z', before: '2027-02-01T00:00:00Z', limit: '100' }

describe('the fixed list of Monzo calls', () => {
  it.each([
    ['PUT', '/pots/pot_x/deposit'], ['PUT', '/pots/pot_x/withdraw'], ['POST', '/feed'], ['POST', '/webhooks'], ['DELETE', '/webhooks/w'],
    ['PATCH', '/transactions/tx_x'], ['GET', '/transactions/tx_x'], ['POST', '/accounts'], ['GET', 'https://elsewhere.example/accounts'],
    ['GET', '//elsewhere.example/accounts'], ['GET', '/accounts/../pots/pot_x/deposit'], ['GET', '/accounts?x=1'], ['get', '/accounts'], ['GET', '/constructor'],
  ])('refuses %s %s before anything is sent', async (method, path) => {
    const { fetch, call } = setup()
    await expect(call(method, path)).rejects.toThrow('not on the list')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('refuses transactions with no start, no end or no account', async () => {
    const { fetch, call } = setup()
    for (const missing of ['since', 'before', 'account_id'] as const) {
      await expect(call('GET', '/transactions', { ...range, [missing]: '' })).rejects.toThrow('not on the list')
    }
    await expect(call('GET', '/transactions', { ...range, since: 'tx_0001' })).rejects.toThrow('not on the list')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('refuses a parameter or a kind of sign-in it does not know', async () => {
    const { fetch, call } = setup()
    await expect(call('GET', '/accounts', { url: 'https://elsewhere.example' })).rejects.toThrow('not on the list')
    await expect(call('GET', '/accounts', {}, { amount: '1' })).rejects.toThrow('not on the list')
    await expect(call('POST', '/oauth2/token', {}, { grant_type: 'password', refresh_token: 'r' })).rejects.toThrow('not on the list')
    await expect(call('POST', '/oauth2/token', {}, { grant_type: 'refresh_token' })).rejects.toThrow('not on the list')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('sends a read to Monzo with the access in the header, following no redirect', async () => {
    const { fetch, call } = setup()
    expect(await call('GET', '/transactions', { ...range, 'expand[]': 'merchant' })).toEqual({ status: 200, body: { ok: true } })
    const [address, init] = fetch.mock.calls[0]!
    expect(new URL(String(address)).origin).toBe('https://api.monzo.com')
    expect(Object.fromEntries(new URL(String(address)).searchParams)).toEqual({ ...range, 'expand[]': 'merchant' })
    expect(init).toMatchObject({ method: 'GET', redirect: 'manual', headers: { authorization: 'Bearer made-up-access' } })
    expect(init!.body).toBeUndefined()
  })

  it('adds the client details to a sign-in, and never the old access', async () => {
    const { fetch, call } = setup()
    await call('POST', '/oauth2/token', {}, { grant_type: 'refresh_token', refresh_token: 'made-up-refresh' })
    const [address, init] = fetch.mock.calls[0]!
    expect(String(address)).toBe('https://api.monzo.com/oauth2/token')
    expect(Object.fromEntries(new URLSearchParams(String(init!.body)))).toEqual({ grant_type: 'refresh_token', refresh_token: 'made-up-refresh', client_id: client.id, client_secret: client.secret })
    expect(JSON.stringify(init!.headers)).not.toContain('made-up-access')
  })

  it('turns no answer, or one that is not JSON, into a status with nothing in it', async () => {
    expect(await setup(new Error('made-up-access leaked by the network')).call('GET', '/accounts')).toEqual({ status: 0, body: null })
    expect(await setup(new Response('<html>', { status: 502 })).call('GET', '/accounts')).toEqual({ status: 502, body: null })
  })

  it('says nothing secret when it refuses', async () => {
    const { call } = setup()
    const refusal = await call('PUT', '/pots/pot_x/deposit', {}, { client_secret: client.secret }).catch((error: Error) => error.message)
    expect(refusal).not.toMatch(/made-up|pot_x/)
  })

  it('gives up on a call that never answers', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>((_address, options) => new Promise((_resolve, reject) => { options?.signal?.addEventListener('abort', () => reject(new Error('aborted'))) }))
    await expect(monzoCall({ fetch, client, access: 'made-up-access', longestMs: 5 })('GET', '/accounts')).resolves.toEqual({ status: 0, body: null })
  })
})
