import type { AccountData, BankMove, BankReading, PotLink } from '../domain/accountData'
import { readMoveAnswer } from '../domain/bankMoveAnswers'
import { isoTime } from '../domain/bankMoveNames'
import type { BudgetDocument } from '../domain/budgetDocument'
import type { LinkedPot } from '../domain/freshness'
import { undoEffect } from '../domain/setup/afterwards'
import type { SetupData } from '../domain/setup/setupData'
import type { AccountConnection, AccountRows, MoveRow, ReadingRow, SetupRows, SourceAccountRow, SourcePotRow, SourceRef } from './accountsApi'
import type { Bank } from './bank'

/** The server's rows, as the money rules read them. */

type Budget = Pick<BudgetDocument, 'budget'>
type Source = { potId: string; row: SourceAccountRow | SourcePotRow; account?: SourceAccountRow }

/** Every source that's linked, with the North pot it's for. An account is linked to its main pot, so to none while it has no main pot. */
function linkedSources(rows: AccountRows, document: Budget): Source[] {
  const sources: Source[] = [
    ...rows.accounts.flatMap(row => {
      const main = row.northAccountId && document.budget.pots.find(pot => pot.main && pot.accountId === row.northAccountId)
      return main ? [{ potId: main.id, row, account: row }] : []
    }),
    ...rows.pots.flatMap(row => row.northPotId ? [{ potId: row.northPotId, row, account: rows.accounts.find(account => account.id === row.accountId) }] : []),
  ]
  // A pot has one balance. One made the main balance after it was linked follows its account.
  return sources.filter((source, index) => sources.findIndex(other => other.potId === source.potId) === index)
}

/** When a source that's closed at the bank was last seen so: at its last update, which no reading of it can be later than. */
function closedAt(rows: AccountRows, source: Source): string {
  const reading = rows.readings.filter(row => row.sourceId === source.row.id).map(row => row.confirmedAt)
  return [connectionOf(rows, source)?.lastGoodUpdateAt, source.row.countsFrom, ...reading].flatMap(at => at ? [isoTime(at)] : []).sort().at(-1)!
}

/**
 * The linked pots, their readings and their moves. The database's times come in its own form, and records are compared
 * by their times as text, so each is put in the form North's own records use.
 */
export function accountDataFor(rows: AccountRows, document: Budget): AccountData {
  const links = linkedSources(rows, document).flatMap((source): PotLink[] => { const { potId, row, account } = source; return row.countsFrom ? [{
    potId, provider: row.provider, sourceId: row.id, countsFrom: isoTime(row.countsFrom), movedBeforePence: row.movedBeforePence ?? 0,
    heldAtStartPence: 'heldAtStartPence' in row ? row.heldAtStartPence ?? 0 : 0, unexplainedPence: 'unexplainedPence' in row ? row.unexplainedPence : 0, ...account?.missingFrom ? { hasGap: true as const } : {},
    ...'uncountedTicks' in row && row.uncountedTicks ? { uncountedTicks: row.uncountedTicks } : {},
    ...row.closed ? { closedAt: closedAt(rows, source) } : {},
  }] : [] })
  const linked = new Set(links.map(link => link.sourceId))
  return {
    links,
    readings: readingsOf(rows.readings.filter(row => linked.has(row.sourceId))),
    moves: movesOf(rows.moves.filter(row => linked.has(row.potId))),
  }
}

// North counts in pounds only.
const readingsOf = (rows: readonly ReadingRow[]): BankReading[] => rows.filter(row => row.currency === 'GBP').map(({ sourceId, pence, trueAt, confirmedAt }) => ({ sourceId, pence, trueAt: isoTime(trueAt), confirmedAt: isoTime(confirmedAt) }))
const movesOf = (rows: readonly MoveRow[]): BankMove[] => rows.map(({ accountId, providerId, potId, pence, at, label, pairId, fromOtherAccount, sentBy, afterPaymentIn, paymentInBy, accepted }) => ({
  sourceAccountId: accountId, providerId, sourcePotId: potId, pence, at: isoTime(at), label, fromOtherAccount, afterPaymentIn,
  ...pairId ? { pairId } : {}, ...sentBy ? { sentBy } : {}, ...paymentInBy ? { paymentInBy } : {},
  // Agreed is agreed, even when what it was can't be read.
  ...accepted === undefined ? {} : { accepted: readMoveAnswer(accepted) ?? true },
}))

/** What guided setup works from: what one adult's connection found since `since`, and what the household has linked already. Read the household's rows after setup's, so both have the bank's latest. */
export function setupDataFor(found: SetupRows, household: AccountRows, document: Budget, adultId: string, since: string): SetupData {
  return {
    adultId, since: isoTime(since), lookedBackAt: found.setup.lookedBackAt, existing: accountDataFor(household, document),
    accounts: found.accounts.map(({ id, provider, kind, currency, joint, closed, northAccountId }) => ({ id, provider, kind, currency, joint, closed, ...northAccountId ? { northAccountId } : {} })),
    pots: found.pots.map(({ id, accountId, name, closed, northPotId }) => ({ id, accountId, closed, ...name ? { name } : {}, ...northPotId ? { northPotId } : {} })),
    readings: readingsOf(found.readings), moves: movesOf(found.moves),
  }
}

/** The rows as they'll be once these links have ended. */
export function withoutLinks(rows: AccountRows, links: readonly SourceRef[]): AccountRows {
  const ends = (kind: SourceRef['kind'], id: string) => links.some(link => link.kind === kind && link.sourceId === id)
  return {
    ...rows, accounts: rows.accounts.map(row => ends('account', row.id) ? { ...row, northAccountId: undefined, countsFrom: undefined } : row),
    pots: rows.pots.map(row => ends('pot', row.id) ? { ...row, northPotId: undefined, countsFrom: undefined } : row),
  }
}

/** The connection that reads a source. The other adult's linked pot can come without its account, and there is one connection for each provider, so it's theirs. */
const connectionOf = (rows: AccountRows, { row, account }: Source): AccountConnection | undefined => account
  ? rows.connections.find(connection => connection.id === account.connectionId)
  : rows.connections.find(connection => connection.state !== 'ended' && connection.provider === row.provider && connection.adultId === row.ownerAdultId)

/** When the bank behind a linked pot was last read in full, or, with no pot, the oldest of them all. Nothing if one never was. */
export function lastGoodFor(rows: AccountRows, document: Budget, potId?: string): string | undefined {
  const times = linkedSources(rows, document).filter(source => potId === undefined || source.potId === potId).map(source => connectionOf(rows, source)?.lastGoodUpdateAt)
  return times.length && times.every(time => time !== undefined) ? times.map(isoTime).sort()[0] : undefined
}

/** The connections the server refreshes when this adult asks: their own, and any that feeds a joint account. */
export function refreshable(rows: AccountRows, membershipId: string): AccountConnection[] {
  if (rows.stopped) return []
  return rows.connections.filter(row => row.state !== 'ended' && (row.membershipId === membershipId || rows.accounts.some(account => account.joint && account.connectionId === row.id)))
}

/** The IDs of the connections that feed a linked pot. */
export const feeding = (rows: AccountRows, document: Budget): Set<string> => new Set(linkedSources(rows, document).flatMap(source => connectionOf(rows, source)?.id ?? []))

/** What undoing this connection's finished setup would do, and to how many pots. Nothing once the server wouldn't allow it. `saved` is the budget without the bank. */
export function undoable(rows: AccountRows, saved: BudgetDocument, connection: AccountConnection): { pots: number; effect: ReturnType<typeof undoEffect> } | undefined {
  const finished = connection.finishedSetup
  if (!finished) return undefined
  // Every link of one setup counts from the same moment, and the last setup's is the latest.
  const starts = linkedSources(rows, saved).flatMap(source => connectionOf(rows, source)?.id === connection.id && source.row.countsFrom ? [isoTime(source.row.countsFrom)] : [])
  const countsFrom = starts.filter(at => Date.parse(at) <= Date.parse(finished.finishedAt)).sort().at(-1)
  if (!countsFrom) return undefined
  return { pots: starts.filter(at => at === countsFrom).length, effect: undoEffect(saved, accountDataFor(rows, saved), { finishedAt: finished.finishedAt, countsFrom, ...connection.connectedAt ? { connectedAt: connection.connectedAt } : {} }) }
}

/** A connection's accounts and pots. The other adult's linked pot can come without its account, and there is one connection for each provider, so it's theirs. */
export function sourcesOf(rows: AccountRows, connection: AccountConnection): Pick<AccountRows, 'accounts' | 'pots'> {
  const accounts = rows.accounts.filter(row => row.connectionId === connection.id)
  return { accounts, pots: rows.pots.filter(pot => accounts.some(row => row.id === pot.accountId) || pot.provider === connection.provider && pot.ownerAdultId === connection.adultId) }
}
/** Setup has been finished, and not undone since. */
export function isSetUp(rows: AccountRows, connection: AccountConnection): boolean {
  const { accounts, pots } = sourcesOf(rows, connection)
  return !!connection.finishedSetup || accounts.some(row => row.northAccountId) || pots.some(row => row.northPotId)
}
/** This adult's connection that has been read and waits only for them to finish setup. One they undid isn't waiting. */
export const waitingSetup = (rows: AccountRows, membershipId: string): AccountConnection | undefined => rows.stopped ? undefined
  : rows.connections.find(row => row.membershipId === membershipId && row.state === 'active' && !row.setupUndone && !isSetUp(rows, row))

/** The household's linked pots, each with the connection that feeds it, for `accountFreshness`. `membershipId` is the viewer's. */
export function linkedPots({ rows, refresh, outcomes }: Pick<Bank, 'rows' | 'refresh' | 'outcomes'>, document: Budget, membershipId: string): LinkedPot[] {
  if (!rows) return []
  const asked = new Set((rows.stopped ? rows.connections : refreshable(rows, membershipId)).map(row => row.id))
  return linkedSources(rows, document).map((source): LinkedPot => {
    const pot = { potId: source.potId, provider: source.row.provider }, row = connectionOf(rows, source)
    if (!row || row.state === 'ended') return pot
    const isAsked = refresh !== 'idle' && asked.has(row.id) && !(refresh === 'failed' && outcomes[row.id] === 'good')
    return { ...pot, connection: {
      id: row.id, ownerId: row.adultId, ...row.lastGoodUpdateAt ? { lastGoodAt: isoTime(row.lastGoodUpdateAt) } : {}, ...row.approvalEndsOn ? { approvalEndsOn: row.approvalEndsOn } : {},
      ...row.state === 'needs-approval' || row.state === 'awaiting-approval' ? { needsApproval: true } : {}, ...row.failing || row.state === 'failed' ? { failing: true } : {}, ...isAsked ? { refresh } : {},
    } }
  })
}

/** Only what's linked, for keeping on the device. What an adult hasn't linked isn't needed to show the budget. */
export function linkedOnly(rows: AccountRows): AccountRows {
  const pots = rows.pots.filter(row => row.northPotId)
  const accounts = rows.accounts.filter(row => row.northAccountId || pots.some(pot => pot.accountId === row.id))
  const linked = new Set([...pots, ...accounts.filter(row => row.northAccountId)].map(row => row.id))
  return { ...rows, accounts, pots, readings: rows.readings.filter(row => linked.has(row.sourceId)), moves: rows.moves.filter(row => linked.has(row.potId)) }
}
