import type { Database } from './store.ts'

type Session = Database & { release(broken?: boolean): void }

/** Runs everything as the server's role, whose only way to a token or a bank's rows is the functions it is granted. */
export function asServer(pool: { connect(): Promise<Session> }): Database {
  const ready = new WeakSet<Session>()
  return {
    async query(text, values) {
      const session = await pool.connect()
      try {
        if (!ready.has(session)) {
          await session.query('set role service_role', [])
          ready.add(session)
        }
        return await session.query(text, values)
      } finally {
        // One that couldn't take the role would act with a wider one, so it is never used again.
        if (ready.has(session)) session.release()
        else session.release(true)
      }
    },
  }
}
