import type { Database, Holder, Member } from './store.ts'

/** Every rule about what may move, how much and when is in the database's own functions. See 202612240004_pot_transfers.sql. */
export type Process = 'amex' | 'payday'
export type End = { kind: 'account' | 'pot'; sourceId: string }
export type Asked = { id: string; from: End; to: End; pence: number }
export type Half = { half: 1 | 2; direction: 'withdraw' | 'deposit'; potProviderId: string }
/** One move, with the halves that are left to do. */
export type Job = {
  id: string; connectionId: string; /** The connection whose refresh reads this account. Another adult's may, for a joint one. */ feederId: string
  accountProviderId: string; pence: number; halves: Half[]
}
/** What a list was drawn from: the bank's record and the shared budget, as the page read them. */
export type DrawnFrom = { record: string; budgetRevision: number }
/** A move the bank has just listed. */
export type Shown = { providerId: string; key?: string }

/** `transferId` is the move that was refused, when it was one of several. */
export type TransferRefused = { refused: string; transferId?: string; /** Refreshing this may settle it. */ feederId?: string }
/** Why no more was sent. A page puts each into words. */
export type Reason = 'too-little-money' | 'bank-refused' | 'no-answer' | 'approve-again' | 'bank-unreachable' | 'changed' | 'turned-off' | 'paused' | 'not-reached' | 'not-linked'

export interface TransferStore {
  turnOn(member: Member): Promise<{ on: true } | TransferRefused>
  turnOff(member: Member, forEveryone: boolean): Promise<boolean>
  /** Every move is saved with its keys, or none is. `again`: this same press was saved before, and nothing more is to be done. */
  begin(member: Member, process: Process, drawn: DrawnFrom & { seen: number }, moves: Asked[]): Promise<{ jobs: Job[] } | { again: true } | TransferRefused>
  beginAgain(member: Member, transferId: string, drawn: DrawnFrom): Promise<{ jobs: Job[] } | TransferRefused>
  leave(member: Member, transferId: string): Promise<{ left: true } | TransferRefused>
  pause(member: Member, process: Process): Promise<boolean>
  /** Takes the connection as a refresh does, without asking whoever has it to refresh again. */
  tryLock(held: Holder, seconds: number): Promise<boolean>
  /** The last check before a call, and the record that it is going out. The key comes from nowhere else. `shown`: what the bank now lists on its pots. */
  claim(held: Holder, transferId: string, half: number, shown: Shown[]): Promise<{ key: string; attempt: number } | { refused: Reason }>
  noteAnswer(transferId: string, half: number, attempt: number, answer: 'accepted' | 'refused' | 'no-answer'): Promise<void>
  endWork(transferId: string, reason: Reason | undefined): Promise<void>
  /** Whether the bank's record still has something to say about any of these. */
  waiting(transferIds: string[]): Promise<boolean>
}

type Json = Record<string, unknown>
const job = (row: Json): Job => ({
  id: String(row.id), connectionId: String(row.connection_id), feederId: String(row.feeder_id), accountProviderId: String(row.account_provider_id), pence: Number(row.pence),
  halves: (row.halves as Json[] | null ?? []).map(half => ({ half: Number(half.half) as 1 | 2, direction: half.direction as Half['direction'], potProviderId: String(half.pot_provider_id) })),
})
const refusal = (answer: Json): TransferRefused => ({
  refused: String(answer.refused), ...typeof answer.id === 'string' ? { transferId: answer.id } : {}, ...typeof answer.feeder_id === 'string' ? { feederId: answer.feeder_id } : {},
})

export function databaseTransfers(database: Database): TransferStore {
  /** Runs one named function in the database. The name is always one written below. */
  const run = async (name: string, ...values: unknown[]): Promise<unknown> => {
    const { rows } = await database.query(`select private.${name}(${values.map((_, index) => `$${index + 1}`).join(', ')}) as answer`, values)
    return rows[0]?.answer
  }
  const member = ({ userId, householdId, membershipId }: Member) => [userId, householdId, membershipId]
  const end = ({ kind, sourceId }: End) => ({ kind, source_id: sourceId })
  const work = (answer: Json) => Array.isArray(answer.work) ? { jobs: (answer.work as Json[]).map(job) } : refusal(answer)

  return {
    async turnOn(asking) {
      const answer = await run('turn_on_transfers', ...member(asking)) as Json
      return answer.on === true ? { on: true } : refusal(answer)
    },
    async turnOff(asking, forEveryone) { return await run('turn_off_transfers', ...member(asking), forEveryone) === true },
    async begin(asking, process, { seen, record, budgetRevision }, moves) {
      const answer = await run('begin_transfers', ...member(asking), process, seen, record, budgetRevision, JSON.stringify(moves.map(({ id, from, to, pence }) => ({ id, from: end(from), to: end(to), pence })))) as Json
      return answer.again === true ? { again: true } : work(answer)
    },
    async beginAgain(asking, transferId, { record, budgetRevision }) { return work(await run('begin_transfer_again', ...member(asking), transferId, record, budgetRevision) as Json) },
    async leave(asking, transferId) {
      const answer = await run('leave_transfer', ...member(asking), transferId) as Json
      return answer.left === true ? { left: true } : refusal(answer)
    },
    async pause(asking, process) { return await run('pause_transfers', ...member(asking), process) === true },
    async tryLock({ connectionId, holder }, seconds) { return await run('try_refresh_lock', connectionId, holder, seconds) === true },
    async claim({ connectionId, holder }, transferId, half, shown) {
      const answer = await run('claim_transfer_half', connectionId, holder, transferId, half, JSON.stringify(shown.map(({ providerId, key }) => ({ provider_id: providerId, key })))) as Json
      return typeof answer.key === 'string' ? { key: answer.key, attempt: Number(answer.try) } : { refused: answer.refused as Reason }
    },
    async noteAnswer(transferId, half, attempt, answer) { await run('note_transfer_answer', transferId, half, attempt, answer) },
    async endWork(transferId, reason) { await run('end_transfer_work', transferId, reason ?? null) },
    async waiting(transferIds) { return await run('transfers_waiting', transferIds) === true },
  }
}
