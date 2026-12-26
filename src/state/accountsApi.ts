import type { UncountedTick } from '../domain/accountData'
import type { MoveProcess } from '../domain/byHandSeen'
import { TRANSFER_STATES, type MoveEnd, type Transfer, type Transfers } from '../domain/northMoves'
import type { SetupAnswers } from '../domain/setup/setupData'
import type { HouseholdBudgetScope } from './householdBudgetApi'
import { supabase } from './supabase'

const CONNECTION_STATES = ['awaiting-approval', 'catching-up', 'active', 'needs-approval', 'failed', 'ended'] as const
const MOVE_LABELS = ['person', 'round-up', 'bill', 'salary-sorter', 'other'] as const
export type ConnectionState = typeof CONNECTION_STATES[number]
export type SourceKind = 'account' | 'pot'

export type AccountConnection = {
  id: string; membershipId: string; adultId: string; provider: string; state: ConnectionState; signedIn: boolean
  approvalEndsOn?: string; reachesBackTo?: string; lastGoodUpdateAt?: string
  /** Three updates have failed since the last good one. */
  failing?: true
  connectedAt?: string
  /** When it ends by itself, while no setup is finished. */
  endsAt?: string
  /** The last finished setup. `canUndo`: until money next moves in or out of what it linked. */
  finishedSetup?: { id: string; finishedAt: string; canUndo: boolean }
  /** The last setup was undone, and none has been started since. */
  setupUndone?: true
}
/** `northAccountId` and what follows it are there once the account is linked. */
export type SourceAccountRow = {
  id: string; provider: string; connectionId?: string; kind: 'current' | 'investment'; currency: string; joint: boolean; closed: boolean; ownerAdultId?: string
  northAccountId?: string; countsFrom?: string; movedBeforePence?: number; missingFrom?: string; missingTo?: string
}
/** The other adult's linked pot comes without its name. */
export type SourcePotRow = {
  id: string; accountId: string; provider: string; ownerAdultId?: string; name?: string; closed: boolean; spentFromDirectly: boolean; unexplainedPence: number
  northPotId?: string; countsFrom?: string; movedBeforePence?: number; heldAtStartPence?: number
  /** Payday steps ticked by hand that setup was told not to go by. */
  uncountedTicks?: UncountedTick[]
}
export type ReadingRow = { kind: SourceKind; sourceId: string; pence: number; currency: string; trueAt: string; confirmedAt: string }
export type MoveRow = {
  accountId: string; providerId: string; potId: string; pence: number; at: string; label: typeof MOVE_LABELS[number]; pairId?: string; fromOtherAccount: boolean
  sentBy?: string; afterPaymentIn: boolean; paymentInBy?: string
  /** North made it, to or from the main balance. */
  byNorth?: true
  /** The first half of one of North's between two pots, while the second hasn't been seen. */
  northHalf?: true
  /** From before the link counts, agreed during setup. */
  accepted?: unknown
}
export type AccountRows = {
  connections: AccountConnection[]; accounts: SourceAccountRow[]; pots: SourcePotRow[]; readings: ReadingRow[]; moves: MoveRow[]
  stopped?: { at: string; byAdultId?: string }
  /** The moves North was asked to make, and who has that turned on. Only the unsettled ones are kept on the device (`unsettled`). */
  transfers?: Transfers
}
export type SetupRows = {
  setup: { id: string; run: number; draft: Record<string, unknown>; lookedBackAt: string }; finished?: { id: string; finishedAt: string }
  accounts: Pick<SourceAccountRow, 'id' | 'provider' | 'kind' | 'currency' | 'joint' | 'closed' | 'northAccountId'>[]
  pots: Pick<SourcePotRow, 'id' | 'accountId' | 'name' | 'closed' | 'spentFromDirectly' | 'northPotId' | 'unexplainedPence'>[]
  readings: ReadingRow[]; moves: MoveRow[]
}
export type SourceRef = { kind: SourceKind; sourceId: string }
type Failed = { kind: 'failed' }
/** `refused`: the household's rules turned it down, so trying again won't help. `failed`: it may not have arrived. */
type Refused = { kind: 'refused'; reason?: string; /** The move it was about. */ id?: string }
export type AccountRowsRead = ({ kind: 'loaded' } & AccountRows) | Failed
export type SetupRead = ({ kind: 'loaded' } & SetupRows) | Refused | Failed
export type AccountChange = { kind: 'done' } | Refused | Failed
/** `go`: the address where the person signs in to the provider. */
export type ConnectAnswer = { kind: 'go'; address: string } | Refused | Failed

type Json = Record<string, unknown>
class Unreadable extends Error {}
const record = (value: unknown): value is Json => value !== null && typeof value === 'object' && !Array.isArray(value)

/** Reads one row's fields, or gives up on the whole answer. */
function fields(row: unknown) {
  if (!record(row)) throw new Unreadable()
  const need = <T>(value: T | undefined): T => { if (value === undefined) throw new Unreadable(); return value }
  const optional = <T>(name: string, valid: (value: unknown) => value is T): Record<string, T> | undefined => {
    const value = row[name] ?? undefined
    if (value === undefined) return undefined
    if (!valid(value)) throw new Unreadable()
    return { [name]: value }
  }
  const text = (value: unknown): value is string => typeof value === 'string' && value.length > 0
  const time = (value: unknown): value is string => text(value) && !Number.isNaN(Date.parse(value))
  const pence = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value)
  const flag = (value: unknown): value is boolean => typeof value === 'boolean'
  const maybe = <T>(valid: (value: unknown) => value is T) => (name: string) => optional(name, valid)?.[name]
  const all = { text: maybe(text), time: maybe(time), pence: maybe(pence), flag: maybe(flag) }
  return {
    maybe: all,
    text: (name: string) => need(all.text(name)), time: (name: string) => need(all.time(name)), pence: (name: string) => need(all.pence(name)), flag: (name: string) => need(all.flag(name)),
    oneOf: <T extends string>(name: string, allowed: readonly T[]) => need(allowed.find(value => value === row[name])),
  }
}

/** Leaves out what isn't set, so a missing value has one form. */
const set = <T extends object>(value: T): T => Object.fromEntries(Object.entries(value).filter(([, held]) => held !== undefined)) as T
const rowsOf = <T>(value: unknown, read: (row: unknown) => T): T[] => {
  if (!Array.isArray(value)) throw new Unreadable()
  return value.map(read)
}

const connectionRow = (value: unknown): AccountConnection => {
  const row = fields(value), finished = (value as Json).finished_setup ? fields((value as Json).finished_setup) : undefined
  return set({
    id: row.text('id'), membershipId: row.text('membership_id'), adultId: row.text('adult_id'), provider: row.text('provider'), state: row.oneOf('state', CONNECTION_STATES), signedIn: row.flag('signed_in'),
    approvalEndsOn: row.maybe.time('approval_ends_on'), reachesBackTo: row.maybe.time('reaches_back_to'), lastGoodUpdateAt: row.maybe.time('last_good_update_at'),
    failing: row.maybe.flag('failing') || undefined, connectedAt: row.maybe.time('connected_at'), endsAt: row.maybe.time('ends_at'),
    finishedSetup: finished && { id: finished.text('id'), finishedAt: finished.time('finished_at'), canUndo: finished.maybe.flag('can_undo') ?? false },
    setupUndone: row.maybe.flag('setup_undone') || undefined,
  })
}
const accountRow = (value: unknown): SourceAccountRow => {
  const row = fields(value)
  return set({
    id: row.text('id'), provider: row.text('provider'), connectionId: row.maybe.text('connection_id'), kind: row.oneOf('kind', ['current', 'investment']), currency: row.text('currency'),
    joint: row.flag('joint'), closed: row.flag('closed'), ownerAdultId: row.maybe.text('owner_adult_id'), northAccountId: row.maybe.text('north_account_id'),
    countsFrom: row.maybe.time('counts_from'), movedBeforePence: row.maybe.pence('moved_before_pence'), missingFrom: row.maybe.time('missing_from'), missingTo: row.maybe.time('missing_to'),
  })
}
const setupPotRow = (value: unknown): SetupRows['pots'][number] => {
  const row = fields(value)
  return set({
    id: row.text('id'), accountId: row.text('source_account_id'), name: row.maybe.text('name'),
    closed: row.flag('closed'), spentFromDirectly: row.flag('spent_from_directly'), unexplainedPence: row.pence('unexplained_pence'), northPotId: row.maybe.text('north_pot_id'),
  })
}
const potRow = (value: unknown): SourcePotRow => {
  const row = fields(value)
  return set({
    ...setupPotRow(value), provider: row.text('provider'), ownerAdultId: row.maybe.text('owner_adult_id'),
    countsFrom: row.maybe.time('counts_from'), movedBeforePence: row.maybe.pence('moved_before_pence'), heldAtStartPence: row.maybe.pence('held_at_start_pence'),
    uncountedTicks: (value as Json).uncounted_ticks ? rowsOf((value as Json).uncounted_ticks, tick => ({ month: fields(tick).text('month'), stepKey: fields(tick).text('step_key') })) : undefined,
  })
}
const readingRow = (value: unknown): ReadingRow => {
  const row = fields(value)
  return { kind: row.oneOf('source_kind', ['account', 'pot']), sourceId: row.text('source_id'), pence: row.pence('pence'), currency: row.text('currency'), trueAt: row.time('true_at'), confirmedAt: row.time('confirmed_at') }
}
const moveRow = (value: unknown): MoveRow => {
  const row = fields(value)
  return set({
    accountId: row.text('source_account_id'), providerId: row.text('provider_id'), potId: row.text('source_pot_id'), pence: row.pence('pence'), at: row.time('at'), label: row.oneOf('label', MOVE_LABELS),
    pairId: row.maybe.text('pair_id'), fromOtherAccount: row.flag('from_other_account'), sentBy: row.maybe.text('sent_by'), afterPaymentIn: row.flag('after_payment_in'),
    paymentInBy: row.maybe.text('payment_in_by'), byNorth: (value as Json).by_north === true || undefined, northHalf: (value as Json).north_half === true || undefined, accepted: (value as Json).accepted ?? undefined,
  })
}
const endRow = (value: unknown): MoveEnd => ({ kind: fields(value).oneOf('kind', ['account', 'pot']), sourceId: fields(value).text('source_id') })
const transferRow = (value: unknown): Transfer => {
  const row = fields(value), { from, to } = value as Json
  return set({
    id: row.text('id'), process: row.oneOf('process', ['amex', 'payday']), adultId: row.text('adult_id'), from: endRow(from), to: endRow(to), pence: row.pence('pence'), startedAt: row.time('started_at'),
    state: row.oneOf('state', TRANSFER_STATES), reason: row.maybe.text('reason'), canRetry: row.flag('can_retry'), canLeave: row.flag('can_leave'),
    bankMoves: rowsOf((value as Json).bank_moves, move => ({ sourceAccountId: fields(move).text('source_account_id'), providerId: fields(move).text('provider_id') })),
  })
}
const transferRows = (value: unknown): Transfers => {
  const row = fields(value), { on_adult_ids: on, list } = value as Json
  return {
    onAdultIds: rowsOf(on, id => { if (typeof id !== 'string') throw new Unreadable(); return id }), perMovePence: row.pence('per_move_pence'), perDayPence: row.pence('per_day_pence'),
    usedTodayPence: row.pence('used_today_pence'), seen: row.pence('seen'), record: row.text('record'), list: rowsOf(list, transferRow),
  }
}

const membership = (scope: HouseholdBudgetScope) => ({ expected_membership_id: scope.membershipId })
const household = (scope: HouseholdBudgetScope) => ({ household_id: scope.householdId, ...membership(scope) })

/** Runs one database function. An answer that can't be read is a failure, never part of one. */
async function ask<T extends { kind: string }>(name: string, args: Json, read: (data: unknown) => T): Promise<T | { kind: 'refused' } | Failed> {
  if (!supabase) return { kind: 'failed' }
  try {
    const { data, error } = await supabase.rpc(name, args)
    if (error) return { kind: error.code === '22023' ? 'refused' : 'failed' }
    return read(data)
  } catch {
    return { kind: 'failed' }
  }
}
const done = () => ({ kind: 'done' as const })

/** What both adults may see: connections, accounts and pots, their latest readings, and the moves that count. */
export async function readAccountRows(scope: HouseholdBudgetScope): Promise<AccountRowsRead> {
  const read = await ask('read_account_rows', household(scope), (data): AccountRowsRead => {
    if (!record(data)) return { kind: 'failed' }
    const stopped = data.stopped ? fields(data.stopped) : undefined
    return set({
      kind: 'loaded' as const, connections: rowsOf(data.connections, connectionRow), accounts: rowsOf(data.accounts, accountRow), pots: rowsOf(data.pots, potRow),
      readings: rowsOf(data.readings, readingRow), moves: rowsOf(data.moves, moveRow), stopped: stopped && set({ at: stopped.time('at'), byAdultId: stopped.maybe.text('by_adult_id') }),
      transfers: data.transfers ? transferRows(data.transfers) : undefined,
    })
  })
  return read.kind === 'refused' ? { kind: 'failed' } : read
}

/** Everything a connection has found, for its owner to link. `since` is the earliest move wanted. */
export function readSetup(scope: HouseholdBudgetScope, connectionId: string, since: string): Promise<SetupRead> {
  return ask('read_setup', { connection_id: connectionId, ...membership(scope), since }, (data): SetupRead => {
    if (!record(data) || !record(data.setup)) return { kind: 'failed' }
    const setup = fields(data.setup)
    const finished = data.finished ? fields(data.finished) : undefined
    return set({
      kind: 'loaded' as const, setup: { id: setup.text('id'), run: setup.pence('run'), draft: record(data.setup.draft) ? data.setup.draft : {}, lookedBackAt: setup.time('looked_back_at') },
      finished: finished && { id: finished.text('id'), finishedAt: finished.time('finished_at') },
      accounts: rowsOf(data.accounts, accountRow), pots: rowsOf(data.pots, setupPotRow),
      readings: rowsOf(data.readings, readingRow), moves: rowsOf(data.moves, moveRow),
    })
  })
}

export const saveSetupDraft = (scope: HouseholdBudgetScope, setupId: string, draft: Json): Promise<AccountChange> =>
  ask('save_setup_draft', { setup_id: setupId, ...membership(scope), draft }, done)

/** The only way a link is made: all of them, or none. */
export const finishSetup = (scope: HouseholdBudgetScope, setupId: string, answers: SetupAnswers): Promise<AccountChange> =>
  ask('finish_setup', {
    setup_id: setupId, ...membership(scope), expected_looked_back_at: answers.lookedBackAt,
    links: answers.links.map(row => ({ source_kind: row.kind, source_id: row.sourceId, north_id: row.northId })),
    accepted_payday_moves: answers.acceptedMoves.map(row => set({ source_account_id: row.accountId, provider_id: row.providerId, answer: row.answer })),
    moved_before: answers.movedBefore.map(row => ({ source_kind: row.kind, source_id: row.sourceId, pence: row.pence })),
    held_at_start: answers.heldAtStart.map(row => ({ source_id: row.sourceId, pence: row.pence })),
    uncounted_ticks: answers.uncountedTicks.map(row => ({ source_id: row.sourceId, month: row.month, step_key: row.stepKey })),
  }, done)

export const undoSetup = (scope: HouseholdBudgetScope, setupId: string): Promise<AccountChange> =>
  ask('undo_setup', { setup_id: setupId, ...membership(scope) }, done)

export const endLinks = (scope: HouseholdBudgetScope, links: SourceRef[]): Promise<AccountChange> =>
  ask('end_links', { ...household(scope), links: links.map(row => ({ source_kind: row.kind, source_id: row.sourceId })) }, done)

/** Asks a function that talks to providers. No provider is ever asked from the browser. */
async function operate<T extends { kind: string }>(scope: HouseholdBudgetScope, body: Json, read: (data: Json) => T | undefined, name: 'accounts' | 'transfers' = 'accounts'): Promise<T | Refused | Failed> {
  if (!supabase) return { kind: 'failed' }
  try {
    const answer: { data: unknown; error: unknown } = await supabase.functions.invoke(name, { body: { ...body, household_id: scope.householdId, membership_id: scope.membershipId } })
    if (answer.error || !record(answer.data)) return { kind: 'failed' }
    if (typeof answer.data.refused === 'string') return { kind: 'refused', reason: answer.data.refused, ...typeof answer.data.id === 'string' ? { id: answer.data.id } : {} }
    return read(answer.data) ?? { kind: 'failed' }
  } catch {
    return { kind: 'failed' }
  }
}

function signIn({ address }: Json): ConnectAnswer | undefined {
  // The browser is sent here, so nothing but a web address will do.
  return typeof address === 'string' && /^https?:\/\/[^/]/.test(address) && URL.canParse(address) ? { kind: 'go', address } : undefined
}
export const connect = (scope: HouseholdBudgetScope, provider: string): Promise<ConnectAnswer> => operate(scope, { action: 'connect', provider }, signIn)
export const approveAgain = (scope: HouseholdBudgetScope, connectionId: string): Promise<ConnectAnswer> => operate(scope, { action: 'approve-again', connection_id: connectionId }, signIn)

/** `ticket` is what the bank's return gave this browser. Only the person who started the sign-in can finish it. */
export const finishSignIn = (scope: HouseholdBudgetScope, ticket: string): Promise<AccountChange> => operate(scope, { action: 'finish-sign-in', ticket }, data => data.signed_in === true ? done() : undefined)

/** Also starts the server's own wait again, if it stopped part-way. */
export const checkConnection = (scope: HouseholdBudgetScope, connectionId: string) => operate(scope, { action: 'check', connection_id: connectionId }, ({ state }) => {
  const known = CONNECTION_STATES.find(row => row === state)
  return known && { kind: 'loaded' as const, state: known }
})

export type RefreshOutcome = 'good' | 'limited' | 'failed' | 'approve-again' | 'busy' | 'stopped' | 'waiting'
export const refresh = (scope: HouseholdBudgetScope) => operate(scope, { action: 'refresh' }, ({ outcomes }) => Array.isArray(outcomes)
  ? { kind: 'done' as const, outcomes: outcomes.filter(record).map(row => ({ connectionId: String(row.connection_id), outcome: row.outcome as RefreshOutcome })) } : undefined)

export const disconnect = (scope: HouseholdBudgetScope, connectionId: string, deleteData: boolean) =>
  operate(scope, { action: 'disconnect', connection_id: connectionId, delete_data: deleteData }, data => data.ended === true
    ? { kind: 'done' as const, accessEnded: data.access_ended === true, dataDeleted: data.data_deleted === true } : undefined)

export const stopEverything = (scope: HouseholdBudgetScope): Promise<AccountChange> => operate(scope, { action: 'stop' }, data => data.stopped === true ? done() : undefined)
export const resumeEverything = (scope: HouseholdBudgetScope): Promise<AccountChange> => operate(scope, { action: 'resume' }, data => data.stopped === false ? done() : undefined)

/** One move to ask for. `id` is the page's own, so the same press sent twice is one move. */
export type MoveToMake = { id: string; from: MoveEnd; to: MoveEnd; pence: number }
const endOf = ({ kind, sourceId }: MoveEnd) => ({ kind, source_id: sourceId })
const started = (data: Json) => data.started === true ? done() : undefined
/** What a list was worked out from: the rows' own `seen` and `record`, and the saved budget's revision. The server moves nothing once any of it has changed. */
export type DrawnFrom = { seen: number; record: string; revision: number }
/** Asks North to make every one of these, or none. They are made after the answer. */
export const sendMoves = (scope: HouseholdBudgetScope, process: MoveProcess, { seen, record, revision }: DrawnFrom, moves: readonly MoveToMake[]): Promise<AccountChange> =>
  operate(scope, { action: 'send', process, seen, record, budget_revision: revision, moves: moves.map(({ id, from, to, pence }) => ({ id, from: endOf(from), to: endOf(to), pence })) }, started, 'transfers')
/** Tries one again with the keys it had, or finishes its second half. */
export const retryMove = (scope: HouseholdBudgetScope, transferId: string, { record, revision }: DrawnFrom): Promise<AccountChange> => operate(scope, { action: 'retry', transfer_id: transferId, record, budget_revision: revision }, started, 'transfers')
/** Leaves the money where it is, for the person to see to. */
export const leaveMove = (scope: HouseholdBudgetScope, transferId: string): Promise<AccountChange> => operate(scope, { action: 'leave', transfer_id: transferId }, data => data.left === true ? done() : undefined, 'transfers')
/** Finishes the move being made and starts no more of that list, whoever pressed for it. */
export const pauseMoves = (scope: HouseholdBudgetScope, process: MoveProcess): Promise<AccountChange> => operate(scope, { action: 'pause', process }, data => data.paused === true ? done() : undefined, 'transfers')

/** Lets North move money when this adult presses. Refused with `sign-in-again` unless they signed in to North within 10 minutes. */
export const turnOnMoves = (scope: HouseholdBudgetScope): Promise<AccountChange> => operate(scope, { action: 'turn-on' }, data => data.on === true ? done() : undefined, 'transfers')
export const turnOffMoves = (scope: HouseholdBudgetScope): Promise<AccountChange> => operate(scope, { action: 'turn-off' }, data => data.on === false ? done() : undefined, 'transfers')
/** Turns it off for every adult. The next call to the bank isn't made. */
export const stopMoves = (scope: HouseholdBudgetScope): Promise<AccountChange> => operate(scope, { action: 'stop' }, data => data.stopped === true ? done() : undefined, 'transfers')

/** Whether this person is a household admin, who can unlink what a removed adult left linked. The server decides again when it's done. */
export async function isHouseholdAdmin(scope: HouseholdBudgetScope): Promise<boolean> {
  if (!supabase) return false
  try {
    const { data } = await supabase.from('household_memberships').select('role').eq('id', scope.membershipId).maybeSingle()
    return record(data) && data.role === 'owner'
  } catch {
    return false
  }
}
