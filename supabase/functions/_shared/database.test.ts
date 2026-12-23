import { expect, it } from 'vitest'
import { asServer } from './database.ts'

const setup = (refuse?: string) => {
  const ran: string[] = [], released: unknown[] = []
  const client = { query: async (text: string) => { ran.push(text); if (text === refuse) throw new Error('refused'); return { rows: [] } }, release: (error?: unknown) => { released.push(error) } }
  return { ran, released, database: asServer({ connect: async () => client }) }
}

it('takes the server’s role once on each session, before anything else', async () => {
  const { ran, released, database } = setup()
  await database.query('select 1', [])
  await database.query('select 2', [])
  expect(ran).toEqual(['set role service_role', 'select 1', 'select 2'])
  expect(released).toEqual([undefined, undefined])
})

it('runs nothing, and drops the session, when the role is refused', async () => {
  const { ran, released, database } = setup('set role service_role')
  await expect(database.query('select 1', [])).rejects.toThrow()
  expect(ran).toEqual(['set role service_role'])
  expect(released).toEqual([true])
})
