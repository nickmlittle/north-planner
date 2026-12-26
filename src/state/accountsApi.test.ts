import { beforeEach, expect, it, vi } from 'vitest'
import { approveAgain, checkConnection, connect, disconnect, endLinks, finishSetup, finishSignIn, isHouseholdAdmin, leaveMove, pauseMoves, readAccountRows, readSetup, refresh, resumeEverything, retryMove, saveSetupDraft, sendMoves, stopEverything, stopMoves, turnOffMoves, turnOnMoves, undoSetup } from './accountsApi'

const backend = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn(), functions: { invoke: vi.fn() } }))
vi.mock('./supabase', () => ({ supabase: backend }))

const scope = { userId: 'user-1', householdId: 'household-1', membershipId: 'membership-1', adultId: 'ada' }
const access = { household_id: scope.householdId, expected_membership_id: scope.membershipId }
const sent = { household_id: scope.householdId, membership_id: scope.membershipId }
const ok = (data: unknown) => ({ data, error: null, status: 200 })
const refusedWith = (code: string, status = 400) => ({ data: null, error: { code }, status })

const rows = {
  connections: [{ id: 'connection-1', membership_id: 'membership-1', adult_id: 'ada', provider: 'made-up', state: 'active', signed_in: true, approval_ends_on: '2027-06-08', reaches_back_to: '2026-12-11T09:00:00+00:00', last_good_update_at: '2027-03-10T09:00:00+00:00' }],
  accounts: [{ id: 'account-1', provider: 'made-up', connection_id: 'connection-1', kind: 'current', currency: 'GBP', joint: true, closed: false, owner_adult_id: null, north_account_id: 'joint', counts_from: '2027-03-10T09:00:00+00:00', moved_before_pence: 0, missing_from: null, missing_to: null }],
  pots: [{ id: 'pot-1', source_account_id: 'account-1', provider: 'made-up', owner_adult_id: null, name: 'Meals', closed: false, spent_from_directly: false, north_pot_id: 'meals', counts_from: '2027-03-10T09:00:00+00:00', moved_before_pence: 0, held_at_start_pence: 0, unexplained_pence: 0 }],
  readings: [{ source_kind: 'pot', source_id: 'pot-1', pence: 4_200, currency: 'GBP', true_at: '2027-03-10T08:00:00+00:00', confirmed_at: '2027-03-10T09:00:00+00:00' }],
  moves: [{ source_account_id: 'account-1', provider_id: 'move-1', source_pot_id: 'pot-1', pence: 500, at: '2027-03-10T10:00:00+00:00', label: 'person', pair_id: null, from_other_account: false, sent_by: 'ada', after_payment_in: false, payment_in_by: null, accepted: null }],
  stopped: null,
}
const setup = {
  setup: { id: 'setup-1', run: 1, draft: {}, looked_back_at: '2027-03-10T09:00:00+00:00' }, finished: null,
  accounts: [{ id: 'account-1', provider: 'made-up', kind: 'current', currency: 'GBP', joint: true, closed: false, north_account_id: null }],
  pots: [{ id: 'pot-1', source_account_id: 'account-1', name: 'Meals', closed: false, spent_from_directly: false, north_pot_id: null, unexplained_pence: 0 }],
  readings: rows.readings, moves: [{ ...rows.moves[0], accepted: undefined }],
}

beforeEach(() => vi.resetAllMocks())

it('reads the household’s rows with the membership it expects, leaving out what isn’t set', async () => {
  backend.rpc.mockResolvedValue(ok(rows))
  await expect(readAccountRows(scope)).resolves.toEqual({
    kind: 'loaded',
    connections: [{ id: 'connection-1', membershipId: 'membership-1', adultId: 'ada', provider: 'made-up', state: 'active', signedIn: true, approvalEndsOn: '2027-06-08', reachesBackTo: '2026-12-11T09:00:00+00:00', lastGoodUpdateAt: '2027-03-10T09:00:00+00:00' }],
    accounts: [{ id: 'account-1', provider: 'made-up', connectionId: 'connection-1', kind: 'current', currency: 'GBP', joint: true, closed: false, northAccountId: 'joint', countsFrom: '2027-03-10T09:00:00+00:00', movedBeforePence: 0 }],
    pots: [{ id: 'pot-1', accountId: 'account-1', provider: 'made-up', name: 'Meals', closed: false, spentFromDirectly: false, northPotId: 'meals', countsFrom: '2027-03-10T09:00:00+00:00', movedBeforePence: 0, heldAtStartPence: 0, unexplainedPence: 0 }],
    readings: [{ kind: 'pot', sourceId: 'pot-1', pence: 4_200, currency: 'GBP', trueAt: '2027-03-10T08:00:00+00:00', confirmedAt: '2027-03-10T09:00:00+00:00' }],
    moves: [{ accountId: 'account-1', providerId: 'move-1', potId: 'pot-1', pence: 500, at: '2027-03-10T10:00:00+00:00', label: 'person', fromOtherAccount: false, sentBy: 'ada', afterPaymentIn: false }],
  })
  expect(backend.rpc).toHaveBeenCalledWith('read_account_rows', access)
})

it('says when a connection was made, when it ends by itself, which setup can be undone, and which ticks not to go by', async () => {
  backend.rpc.mockResolvedValue(ok({ ...rows,
    connections: [{ ...rows.connections[0], connected_at: '2027-03-01T09:00:00+00:00', ends_at: null, finished_setup: { id: 'setup-1', finished_at: '2027-03-02T09:00:00+00:00', can_undo: true }, setup_undone: true }],
    pots: [{ ...rows.pots[0], uncounted_ticks: [{ month: '2027-03', step_key: 'household:move:meals' }] }] }))
  const answer = await readAccountRows(scope)
  if (answer.kind !== 'loaded') throw new Error(answer.kind)
  expect(answer.connections[0]).toMatchObject({ connectedAt: '2027-03-01T09:00:00+00:00', finishedSetup: { id: 'setup-1', finishedAt: '2027-03-02T09:00:00+00:00', canUndo: true }, setupUndone: true })
  expect(answer.connections[0]).not.toHaveProperty('endsAt')
  expect(answer.pots[0]!.uncountedTicks).toEqual([{ month: '2027-03', stepKey: 'household:move:meals' }])
})

it('says when a connection keeps failing, and nothing of one that isn’t', async () => {
  const read = async (failing?: unknown) => {
    backend.rpc.mockResolvedValue(ok({ ...rows, connections: [{ ...rows.connections[0], failing }] }))
    const answer = await readAccountRows(scope)
    return answer.kind === 'loaded' ? answer.connections[0]!.failing : answer.kind
  }
  expect([await read(true), await read(false), await read(), await read('yes')]).toEqual([true, undefined, undefined, 'failed'])
})

it('says who stopped updates', async () => {
  backend.rpc.mockResolvedValue(ok({ ...rows, stopped: { at: '2027-03-10T09:00:00+00:00', by_adult_id: 'ben' } }))
  await expect(readAccountRows(scope)).resolves.toMatchObject({ stopped: { at: '2027-03-10T09:00:00+00:00', byAdultId: 'ben' } })
})

it.each([
  ['a denied read', refusedWith('42501', 403)], ['a server error', refusedWith('XX000', 500)], ['no answer', ok(null)],
  ['a missing list', ok({ ...rows, pots: undefined })],
  ['an amount that isn’t whole pence', ok({ ...rows, readings: [{ ...rows.readings[0], pence: 1.5 }] })],
  ['a time that isn’t one', ok({ ...rows, moves: [{ ...rows.moves[0], at: 'soon' }] })],
  ['a label it doesn’t know', ok({ ...rows, moves: [{ ...rows.moves[0], label: 'new' }] })],
  ['a state it doesn’t know', ok({ ...rows, connections: [{ ...rows.connections[0], state: 'new' }] })],
])('fails the whole read on %s', async (_name, answer) => {
  backend.rpc.mockResolvedValue(answer)
  await expect(readAccountRows(scope)).resolves.toEqual({ kind: 'failed' })
})

it('fails when the request can’t be sent', async () => {
  backend.rpc.mockRejectedValue(new Error('offline'))
  backend.functions.invoke.mockRejectedValue(new Error('offline'))
  await expect(readAccountRows(scope)).resolves.toEqual({ kind: 'failed' })
  await expect(connect(scope, 'made-up')).resolves.toEqual({ kind: 'failed' })
  await expect(undoSetup(scope, 'setup-1')).resolves.toEqual({ kind: 'failed' })
})

it('asks the function for each operation, as this household and membership', async () => {
  const invoke = backend.functions.invoke
  invoke.mockResolvedValue(ok({ address: 'https://bank.example/approve?state=x' }))
  await expect(connect(scope, 'made-up')).resolves.toEqual({ kind: 'go', address: 'https://bank.example/approve?state=x' })
  await expect(approveAgain(scope, 'connection-1')).resolves.toEqual({ kind: 'go', address: 'https://bank.example/approve?state=x' })
  invoke.mockResolvedValue(ok({ signed_in: true }))
  await expect(finishSignIn(scope, 'ticket-1')).resolves.toEqual({ kind: 'done' })
  invoke.mockResolvedValue(ok({ state: 'catching-up' }))
  await expect(checkConnection(scope, 'connection-1')).resolves.toEqual({ kind: 'loaded', state: 'catching-up' })
  invoke.mockResolvedValue(ok({ outcomes: [{ connection_id: 'connection-1', outcome: 'good' }] }))
  await expect(refresh(scope)).resolves.toEqual({ kind: 'done', outcomes: [{ connectionId: 'connection-1', outcome: 'good' }] })
  invoke.mockResolvedValue(ok({ ended: true, access_ended: false, data_deleted: true }))
  await expect(disconnect(scope, 'connection-1', true)).resolves.toEqual({ kind: 'done', accessEnded: false, dataDeleted: true })
  invoke.mockResolvedValue(ok({ stopped: true }))
  await expect(stopEverything(scope)).resolves.toEqual({ kind: 'done' })
  invoke.mockResolvedValue(ok({ stopped: false }))
  await expect(resumeEverything(scope)).resolves.toEqual({ kind: 'done' })
  expect(invoke.mock.calls).toEqual([
    { action: 'connect', provider: 'made-up' }, { action: 'approve-again', connection_id: 'connection-1' }, { action: 'finish-sign-in', ticket: 'ticket-1' }, { action: 'check', connection_id: 'connection-1' }, { action: 'refresh' },
    { action: 'disconnect', connection_id: 'connection-1', delete_data: true }, { action: 'stop' }, { action: 'resume' },
  ].map(body => ['accounts', { body: { ...body, ...sent } }]))
})

it('tells a refusal from a failure', async () => {
  const invoke = backend.functions.invoke
  invoke.mockResolvedValue(ok({ refused: 'already-connected' }))
  await expect(connect(scope, 'made-up')).resolves.toEqual({ kind: 'refused', reason: 'already-connected' })
  invoke.mockResolvedValue(ok({ refused: 'other-sign-in' }))
  await expect(finishSignIn(scope, 'ticket-1')).resolves.toEqual({ kind: 'refused', reason: 'other-sign-in' })
  invoke.mockResolvedValue({ data: null, error: { name: 'FunctionsHttpError' } })
  await expect(connect(scope, 'made-up')).resolves.toEqual({ kind: 'failed' })
  await expect(stopEverything(scope)).resolves.toEqual({ kind: 'failed' })
})

it.each(['javascript:alert(1)', 'data:text/html,x', '/somewhere', ''])('goes nowhere but a web address: %s', async address => {
  backend.functions.invoke.mockResolvedValue(ok({ address }))
  await expect(connect(scope, 'made-up')).resolves.toEqual({ kind: 'failed' })
})

it('reads a setup, and changes it, as this membership', async () => {
  backend.rpc.mockResolvedValue(ok(setup))
  const read = await readSetup(scope, 'connection-1', '2027-03-01T00:00:00Z')
  expect(read).toMatchObject({ kind: 'loaded', setup: { id: 'setup-1', run: 1, draft: {}, lookedBackAt: '2027-03-10T09:00:00+00:00' }, pots: [{ id: 'pot-1', accountId: 'account-1', name: 'Meals' }] })
  backend.rpc.mockResolvedValue({ data: null, error: null, status: 204 })
  const links = [{ kind: 'pot' as const, sourceId: 'pot-1', northId: 'meals' }]
  await expect(saveSetupDraft(scope, 'setup-1', { links: {} })).resolves.toEqual({ kind: 'done' })
  await expect(finishSetup(scope, 'setup-1', { lookedBackAt: 'then', links, acceptedMoves: [{ accountId: 'account-1', providerId: 'move-1' }], movedBefore: [{ kind: 'pot', sourceId: 'pot-1', pence: 100 }], heldAtStart: [{ sourceId: 'pot-1', pence: 50 }], uncountedTicks: [{ sourceId: 'pot-1', month: '2027-03', stepKey: 'household:move:meals' }] })).resolves.toEqual({ kind: 'done' })
  await expect(undoSetup(scope, 'setup-1')).resolves.toEqual({ kind: 'done' })
  await expect(endLinks(scope, [{ kind: 'pot', sourceId: 'pot-1' }])).resolves.toEqual({ kind: 'done' })
  const membership = { expected_membership_id: scope.membershipId }
  expect(backend.rpc.mock.calls).toEqual([
    ['read_setup', { connection_id: 'connection-1', ...membership, since: '2027-03-01T00:00:00Z' }],
    ['save_setup_draft', { setup_id: 'setup-1', ...membership, draft: { links: {} } }],
    ['finish_setup', { setup_id: 'setup-1', ...membership, expected_looked_back_at: 'then', links: [{ source_kind: 'pot', source_id: 'pot-1', north_id: 'meals' }],
      accepted_payday_moves: [{ source_account_id: 'account-1', provider_id: 'move-1' }], moved_before: [{ source_kind: 'pot', source_id: 'pot-1', pence: 100 }], held_at_start: [{ source_id: 'pot-1', pence: 50 }], uncounted_ticks: [{ source_id: 'pot-1', month: '2027-03', step_key: 'household:move:meals' }] }],
    ['undo_setup', { setup_id: 'setup-1', ...membership }],
    ['end_links', { ...access, links: [{ source_kind: 'pot', source_id: 'pot-1' }] }],
  ])
})

it.each([['42501', 'failed'], ['22023', 'refused'], ['XX000', 'failed']])('takes %s as %s', async (code, kind) => {
  backend.rpc.mockResolvedValue(refusedWith(code))
  await expect(undoSetup(scope, 'setup-1')).resolves.toEqual({ kind })
  await expect(readSetup(scope, 'connection-1', '2027-03-01T00:00:00Z')).resolves.toEqual({ kind })
})

it('knows a household admin from their own membership, and takes anything else for no', async () => {
  const row = vi.fn(), eq = vi.fn(() => ({ maybeSingle: row })), select = vi.fn(() => ({ eq }))
  backend.from.mockReturnValue({ select })
  row.mockResolvedValueOnce(ok({ role: 'owner' })).mockResolvedValueOnce(ok({ role: 'member' })).mockResolvedValueOnce(refusedWith('42501')).mockRejectedValueOnce(new Error('offline'))
  const answers = []
  for (let time = 0; time < 4; time += 1) answers.push(await isHouseholdAdmin(scope))
  expect(answers).toEqual([true, false, false, false])
  expect(backend.from).toHaveBeenCalledWith('household_memberships')
  expect(eq).toHaveBeenCalledWith('id', scope.membershipId)
})

const transfers = {
  on_adult_ids: ['ada'], per_move_pence: 1000000, per_day_pence: 5000000, used_today_pence: 6240, seen: 1, record: 'as-read',
  list: [{ id: 't-1', process: 'amex', adult_id: 'ada', from: { kind: 'pot', source_id: 'pot-1' }, to: { kind: 'account', source_id: 'account-1' }, pence: 6240, started_at: '2027-03-10T09:00:00+00:00', state: 'half-made', reason: 'some-new-reason', can_retry: true, can_leave: false, bank_moves: [] }],
}

it('reads the moves North was asked to make, with any reason, and none from a server that has none', async () => {
  const read = async (given: unknown) => { backend.rpc.mockResolvedValue(ok({ ...rows, transfers: given })); const answer = await readAccountRows(scope); return answer.kind === 'loaded' ? answer.transfers : answer.kind }
  expect(await read(transfers)).toEqual({
    onAdultIds: ['ada'], perMovePence: 1000000, perDayPence: 5000000, usedTodayPence: 6240, seen: 1, record: 'as-read',
    list: [{ id: 't-1', process: 'amex', adultId: 'ada', from: { kind: 'pot', sourceId: 'pot-1' }, to: { kind: 'account', sourceId: 'account-1' }, pence: 6240, startedAt: '2027-03-10T09:00:00+00:00', state: 'half-made', reason: 'some-new-reason', canRetry: true, canLeave: false, bankMoves: [] }],
  })
  expect(await read(undefined)).toBeUndefined()
  // A state it doesn't know could be money on its way, so nothing is shown from it.
  expect(await read({ ...transfers, list: [{ ...transfers.list[0], state: 'lost' }] })).toBe('failed')
  expect(await read({ ...transfers, seen: null })).toBe('failed')
  expect(await read({ ...transfers, record: undefined })).toBe('failed')
})

it('asks the function that moves money, and no other, and says which move was refused', async () => {
  const from = { seen: 4, record: 'as-read', revision: 7 }
  const invoke = backend.functions.invoke, move = { id: 'm-1', from: { kind: 'pot' as const, sourceId: 'pot-1' }, to: { kind: 'account' as const, sourceId: 'account-1' }, pence: 500 }
  invoke.mockResolvedValue(ok({ started: true }))
  await expect(sendMoves(scope, 'amex', from, [move])).resolves.toEqual({ kind: 'done' })
  expect(invoke).toHaveBeenLastCalledWith('transfers', { body: { ...sent, action: 'send', process: 'amex', seen: 4, record: 'as-read', budget_revision: 7, moves: [{ id: 'm-1', from: { kind: 'pot', source_id: 'pot-1' }, to: { kind: 'account', source_id: 'account-1' }, pence: 500 }] } })
  await expect(retryMove(scope, 't-1', from)).resolves.toEqual({ kind: 'done' })
  expect(invoke).toHaveBeenLastCalledWith('transfers', { body: { ...sent, action: 'retry', transfer_id: 't-1', record: 'as-read', budget_revision: 7 } })
  invoke.mockResolvedValue(ok({ left: true }))
  await expect(leaveMove(scope, 't-1')).resolves.toEqual({ kind: 'done' })
  invoke.mockResolvedValue(ok({ paused: true }))
  await expect(pauseMoves(scope, 'payday')).resolves.toEqual({ kind: 'done' })
  expect(invoke).toHaveBeenLastCalledWith('transfers', { body: { ...sent, action: 'pause', process: 'payday' } })
  invoke.mockResolvedValue(ok({ refused: 'over-move-limit', id: 'm-1' }))
  await expect(sendMoves(scope, 'amex', from, [move])).resolves.toEqual({ kind: 'refused', reason: 'over-move-limit', id: 'm-1' })
  // Anything but a plain yes isn't one.
  invoke.mockResolvedValue(ok({}))
  await expect(sendMoves(scope, 'amex', from, [move])).resolves.toEqual({ kind: 'failed' })
})

it('keeps the bank’s own moves behind each one, and North’s mark on those to or from a main balance', async () => {
  const seen = { source_account_id: 'account-1', provider_id: 'tx-1' }, row = { source_account_id: 'account-1', provider_id: 'tx-1', source_pot_id: 'pot-1', pence: 500, at: '2027-03-10T09:00:00+00:00', label: 'person', from_other_account: false, after_payment_in: false }
  backend.rpc.mockResolvedValue(ok({ ...rows, moves: [row, { ...row, provider_id: 'tx-2', by_north: true }, { ...row, provider_id: 'tx-3', north_half: true }], transfers: { ...transfers, list: [{ ...transfers.list[0], bank_moves: [seen] }] } }))
  const read = await readAccountRows(scope)
  if (read.kind !== 'loaded') throw new Error(read.kind)
  expect(read.transfers!.list[0]!.bankMoves).toEqual([{ sourceAccountId: 'account-1', providerId: 'tx-1' }])
  expect(read.moves.map(move => [move.byNorth, move.northHalf])).toEqual([[undefined, undefined], [true, undefined], [undefined, true]])
})

it('turns moving money on and off only on the server’s plain word', async () => {
  const invoke = backend.functions.invoke, calls = [[turnOnMoves, 'turn-on', { on: true }, { on: false }], [turnOffMoves, 'turn-off', { on: false }, { on: true }], [stopMoves, 'stop', { stopped: true }, { stopped: false }]] as const
  for (const [call, action, yes, no] of calls) {
    invoke.mockResolvedValue(ok(yes))
    await expect(call(scope)).resolves.toEqual({ kind: 'done' })
    expect(invoke).toHaveBeenLastCalledWith('transfers', { body: { ...sent, action } })
    for (const answer of [no, {}]) { invoke.mockResolvedValue(ok(answer)); await expect(call(scope)).resolves.toEqual({ kind: 'failed' }) }
  }
  invoke.mockResolvedValue(ok({ refused: 'sign-in-again' }))
  await expect(turnOnMoves(scope)).resolves.toEqual({ kind: 'refused', reason: 'sign-in-again' })
})
