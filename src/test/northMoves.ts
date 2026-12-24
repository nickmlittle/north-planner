/** The baseline household's joint pots at a bank North can move money at, with what the server says of each move it was asked for. */
import type { AccountData } from '../domain/accountData'
import type { Transfer, Transfers } from '../domain/northMoves'
import type { AccountRows } from '../state/accountsApi'

export const SCOPE = { userId: 'user-1', householdId: 'household-1', membershipId: 'membership-1', adultId: 'ada' }
export const BEN = { userId: 'user-2', householdId: 'household-1', membershipId: 'membership-2', adultId: 'ben' }

export const transfers = (list: Transfer[] = [], more: Partial<Transfers> = {}): Transfers => ({ onAdultIds: ['ada', 'ben'], perMovePence: 1000000, perDayPence: 5000000, usedTodayPence: 0, record: 'as-read', seen: list.length, list, ...more })

const end = (potId: string) => ({ kind: 'pot' as const, sourceId: `source-${potId}` })
/** Into the Amex pot from `potId`, or, with `to`, from the Amex pot to there. */
export const transfer = (id: string, potId: string, pence: number, state: Transfer['state'], startedAt: string, more: Partial<Transfer> & { back?: true } = {}): Transfer => {
  const { back, ...rest } = more, isStuck = state === 'failed' || state === 'half-made'
  return { id, process: 'amex', adultId: 'ada', from: end(back ? 'amex-pot' : potId), to: end(back ? potId : 'amex-pot'), pence, startedAt, state, canRetry: isStuck, canLeave: isStuck, bankMoves: [], ...rest }
}

/** The rows behind `data`: every pot it links is in one joint account, and both adults have their own connection to it. */
export function rowsFor(data: AccountData, moving?: Transfers, lastGoodUpdateAt = data.readings[0]?.confirmedAt): AccountRows {
  const connection = (id: string, { membershipId, adultId }: typeof SCOPE) => ({ id, membershipId, adultId, provider: 'made-up', state: 'active' as const, signedIn: true, ...lastGoodUpdateAt ? { lastGoodUpdateAt } : {} })
  return {
    connections: [connection('of-ada', SCOPE), connection('of-ben', BEN)],
    accounts: [{ id: 'joint-account', provider: 'made-up', connectionId: 'of-ada', kind: 'current', currency: 'GBP', joint: true, closed: false }],
    pots: data.links.map(link => ({ id: link.sourceId, accountId: 'joint-account', provider: link.provider, closed: false, spentFromDirectly: false, unexplainedPence: 0, northPotId: link.potId, countsFrom: link.countsFrom, movedBeforePence: 0, heldAtStartPence: 0 })),
    readings: data.readings.map(row => ({ kind: 'pot', currency: 'GBP', ...row })),
    moves: data.moves.map(({ sourceAccountId, sourcePotId, afterPaymentIn = false, ...row }) => ({ accountId: sourceAccountId, potId: sourcePotId, afterPaymentIn, ...row })), ...moving ? { transfers: moving } : {},
  }
}
