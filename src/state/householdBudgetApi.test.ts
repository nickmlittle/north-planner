import { beforeEach, expect, it, vi } from 'vitest'
import { decodeBudgetDocument, exportV3Document, newBudgetDocument } from '../domain/budgetDocument'
import { getHouseholdBudgetRoute, readHouseholdBudget, submitHouseholdBudget } from './householdBudgetApi'

const backend = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }))
vi.mock('./supabase', () => ({ supabase: backend }))

const scope = { userId: 'user-1', householdId: 'household-1', membershipId: 'membership-1', adultId: 'ada' }
const accessArgs = { household_id: scope.householdId, expected_membership_id: scope.membershipId }
const document = { ...newBudgetDocument(), household: { name: 'North', adults: [{ id: 'ada', name: 'Ada' }] } }
const attempt = { baseRevision: 7, requestId: 'e8e0b670-6dad-44a4-a271-39424fba34df', document }
const ok = (data: unknown) => ({ data, error: null, status: 200 })
const failed = (code: string, status = 0) => ({ data: null, error: { code }, status })
beforeEach(() => vi.resetAllMocks())

it('uses only the route RPC and binds returned membership metadata to the supplied user', async () => {
  backend.rpc.mockResolvedValue(ok({
    kind: 'shared', household_id: scope.householdId, membership_id: scope.membershipId, adult_id: scope.adultId,
    active_adult_ids: ['ada'], protected_adult_ids: ['ben', 'ada'],
  }))
  await expect(getHouseholdBudgetRoute(scope.userId)).resolves.toEqual({
    kind: 'shared', scope, activeAdultIds: ['ada'], protectedAdultIds: ['ben', 'ada'],
  })
  expect(backend.rpc).toHaveBeenCalledExactlyOnceWith('get_household_budget_route')
})

it('requires an explicit personal route and distinguishes denial, transport, and malformed data', async () => {
  backend.rpc
    .mockResolvedValueOnce(ok({ kind: 'personal' }))
    .mockResolvedValueOnce(ok({ kind: 'unavailable' }))
    .mockResolvedValueOnce(failed('42501', 403))
    .mockRejectedValueOnce(new Error('Offline'))
    .mockResolvedValueOnce(ok({ kind: 'shared', household_id: 'h', membership_id: 'm', adult_id: 'ada', active_adult_ids: ['ada'], protected_adult_ids: ['ben'] }))
    .mockResolvedValueOnce(ok(null))
  for (const kind of ['personal', 'unavailable', 'unavailable', 'transport-error', 'invalid-data', 'invalid-data']) {
    await expect(getHouseholdBudgetRoute(scope.userId)).resolves.toEqual({ kind })
  }
  expect(backend.from).not.toHaveBeenCalled()
})

it('decodes both revisions and sends the expected membership ID with the read', async () => {
  const original = { ...document, planChecks: {} }
  backend.rpc
    .mockResolvedValueOnce(ok({ revision: 8, document: original, previous: { revision: 7, document } }))
    .mockResolvedValueOnce(ok({ revision: 7, document, previous: null }))
  await expect(readHouseholdBudget(scope)).resolves.toEqual({
    kind: 'loaded', current: { revision: 8, document: decodeBudgetDocument(original) },
    previous: { revision: 7, document },
  })
  expect(backend.rpc).toHaveBeenCalledExactlyOnceWith('read_household_budget_snapshot', accessArgs)
  await expect(readHouseholdBudget(scope)).resolves.toMatchObject({ kind: 'loaded', previous: null })
})

it.each([
  { revision: '8', document, previous: null },
  { revision: 0, document, previous: null },
  { revision: 8, document: { version: 2 }, previous: null },
  { revision: 8, document, previous: { revision: 8, document } },
  { revision: 8, document, previous: { revision: 7, document: null } },
  { revision: 8, document },
])('rejects malformed snapshots and previous versions', async snapshot => {
  backend.rpc.mockResolvedValue(ok(snapshot))
  await expect(readHouseholdBudget(scope)).resolves.toEqual({ kind: 'invalid-data' })
})

it('distinguishes read access denial from a transport failure without falling back', async () => {
  backend.rpc.mockResolvedValueOnce(failed('42501', 403)).mockResolvedValueOnce(failed(''))
  await expect(readHouseholdBudget(scope)).resolves.toEqual({ kind: 'unavailable' })
  await expect(readHouseholdBudget(scope)).resolves.toEqual({ kind: 'transport-error' })
  expect(backend.from).not.toHaveBeenCalled()
})

it('transmits the exact original payload and accepts a receipt replay after a later save', async () => {
  const original = { ...document, planChecks: { ignoredOnDecode: true } }
  const first = { ...attempt, document: original }
  const later = { ...attempt, requestId: '3a309b0c-aac3-4cf8-90d2-88dd31d34e35', baseRevision: 8 }
  backend.rpc.mockResolvedValueOnce(ok({ status: 'saved', revision: 8 }))
    .mockResolvedValueOnce(ok({ status: 'saved', revision: 9 }))
    .mockResolvedValueOnce(ok({ status: 'saved', revision: 8 }))
  await expect(submitHouseholdBudget(scope, first)).resolves.toEqual({ kind: 'saved', revision: 8 })
  await expect(submitHouseholdBudget(scope, later)).resolves.toEqual({ kind: 'saved', revision: 9 })
  await expect(submitHouseholdBudget(scope, first)).resolves.toEqual({ kind: 'saved', revision: 8 })
  const args = { ...accessArgs, expected_revision: 7, request_id: attempt.requestId, document: original }
  expect(backend.rpc).toHaveBeenNthCalledWith(1, 'save_household_budget', args)
  expect(backend.rpc).toHaveBeenNthCalledWith(2, 'save_household_budget', {
    ...accessArgs, expected_revision: 8, request_id: later.requestId, document,
  })
  expect(backend.rpc).toHaveBeenNthCalledWith(3, 'save_household_budget', args)
})

it.each([
  null,
  { status: 'saved', revision: 7 },
  { status: 'saved', revision: 9 },
  { status: 'saved', revision: '8' },
  { status: 'conflict', revision: 7 },
])('retains an uncertain attempt for malformed acknowledgements', async acknowledgement => {
  backend.rpc.mockResolvedValue(ok(acknowledgement))
  await expect(submitHouseholdBudget(scope, attempt)).resolves.toEqual({ kind: 'uncertain', reason: 'invalid-data' })
})

it('distinguishes conflict, access denial, invalid arguments and uncertain transport outcomes', async () => {
  backend.rpc
    .mockResolvedValueOnce(ok({ status: 'conflict', revision: 8 }))
    .mockResolvedValueOnce(failed('42501', 403))
    .mockResolvedValueOnce(failed('22023', 400))
    .mockResolvedValueOnce(failed(''))
    .mockRejectedValueOnce(new Error('Response lost'))
  for (const outcome of [
    { kind: 'conflict', revision: 8 },
    { kind: 'unavailable' },
    { kind: 'invalid-data' },
    { kind: 'uncertain', reason: 'transport-error' },
    { kind: 'uncertain', reason: 'transport-error' },
  ]) await expect(submitHouseholdBudget(scope, attempt)).resolves.toEqual(outcome)
  expect(backend.from).not.toHaveBeenCalled()
})

it('rejects a malformed outgoing document and revision before invoking a save', async () => {
  const invalid = { ...document, budget: { ...document.budget, accounts: [{ id: '', name: '', ownerPersonIds: [] }] } }
  await expect(submitHouseholdBudget(scope, { ...attempt, document: invalid })).resolves.toEqual({ kind: 'invalid-data' })
  await expect(submitHouseholdBudget(scope, { ...attempt, baseRevision: -1 })).resolves.toEqual({ kind: 'invalid-data' })
  expect(backend.rpc).not.toHaveBeenCalled()
})

it('reports malformed nested budget data as invalid', async () => {
  const budget = {
    ...document.budget,
    accounts: [{ id: 'account', name: 'Account', ownerPersonIds: [] }],
    categories: [{ id: 'category', name: 'Category' }],
    importedBaseline: [{
      id: 'item', name: 'Item', categoryId: 'category', entryAmountPence: 100,
      frequency: 'monthly', amountPence: 100, destination: { kind: 'account', accountId: 'account' },
      funding: 'custom', customShares: null,
    }],
  }
  const malformed = { ...document, budget }
  backend.rpc.mockResolvedValue(ok({ revision: 7, document: malformed, previous: null }))
  await expect(readHouseholdBudget(scope)).resolves.toEqual({ kind: 'invalid-data' })
  await expect(submitHouseholdBudget(scope, {
    ...attempt, document: malformed as unknown as typeof document,
  })).resolves.toEqual({ kind: 'invalid-data' })
  expect(backend.rpc).toHaveBeenCalledExactlyOnceWith('read_household_budget_snapshot', accessArgs)
})

it('classifies a successful HTTP response with unreadable JSON as invalid data', async () => {
  backend.rpc.mockResolvedValue({
    data: null, error: { message: 'Unexpected token in JSON' }, status: 200,
  })
  await expect(getHouseholdBudgetRoute(scope.userId)).resolves.toEqual({ kind: 'invalid-data' })
  await expect(readHouseholdBudget(scope)).resolves.toEqual({ kind: 'invalid-data' })
  await expect(submitHouseholdBudget(scope, attempt)).resolves.toEqual({ kind: 'uncertain', reason: 'invalid-data' })
  expect(backend.from).not.toHaveBeenCalled()
})

it('opens a shared budget saved before version 4, and one whose version before it was', async () => {
  const old = exportV3Document(document)
  backend.rpc
    .mockResolvedValueOnce(ok({ revision: 8, document: old, previous: { revision: 7, document: old } }))
    .mockResolvedValueOnce(ok({ revision: 9, document, previous: { revision: 8, document: old } }))
  await expect(readHouseholdBudget(scope)).resolves.toEqual({ kind: 'loaded', current: { revision: 8, document }, previous: { revision: 7, document } })
  await expect(readHouseholdBudget(scope)).resolves.toEqual({ kind: 'loaded', current: { revision: 9, document }, previous: { revision: 8, document } })
})

it('resends an unresolved save exactly as it was written, whatever version it is', async () => {
  const old = exportV3Document(document)
  backend.rpc.mockResolvedValue(ok({ status: 'saved', revision: 8 }))
  await expect(submitHouseholdBudget(scope, { ...attempt, document: old })).resolves.toEqual({ kind: 'saved', revision: 8 })
  expect(backend.rpc.mock.calls[0]![1].document).toBe(old)
})
