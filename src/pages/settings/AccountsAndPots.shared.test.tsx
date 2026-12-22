// @vitest-environment jsdom
// A pot's form is open while the other adult changes the budget, through the real shared editor.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react'
import { newBudgetDocument, type BudgetDocument } from '../../domain/budgetDocument'
import { destinationKey, emptyCardTracker } from '../../domain/cardTracker'
import type { BudgetDestination } from '../../domain/monthlyBudget'
import { removePot } from '../../domain/potRemoval'
import { heldMessage } from '../../state/sharedEditing'
import { renderShared } from '../shared.testkit'
import { AccountsAndPots } from './AccountsAndPots'

const api = vi.hoisted(() => ({ getHouseholdBudgetRoute: vi.fn(), readHouseholdBudget: vi.fn(), submitHouseholdBudget: vi.fn() }))
vi.mock('../../state/householdBudgetApi', async original => ({ ...await original<typeof import('../../state/householdBudgetApi')>(), ...api }))

/** Past the save's wait. */
const settle = () => act(() => vi.advanceTimersByTimeAsync(1100))
beforeEach(() => { vi.resetAllMocks(); vi.useFakeTimers() })
afterEach(() => { cleanup(); vi.useRealTimers(); localStorage.clear(); sessionStorage.clear() })

/** Ada and Ben's joint account: Bills, with House and Car to cover it. */
function household(): BudgetDocument {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  document.workflow.setupComplete = true
  document.budget.accounts = [{ id: 'joint', name: 'Joint', provider: 'Monzo', ownerPersonIds: ['ada', 'ben'] }]
  document.budget.pots = [{ id: 'bills', name: 'Bills', accountId: 'joint' }, { id: 'house', name: 'House', accountId: 'joint' }, { id: 'car', name: 'Car', accountId: 'joint' }]
  document.card = { ...emptyCardTracker(), pots: { bills: { kind: 'carries-over' } } }
  return document
}

it.each<[string, BudgetDestination, (document: BudgetDocument) => BudgetDocument]>([
  ['is deleted', { kind: 'pot', potId: 'car' }, document => { const result = removePot(document, 'car'); return result.removed ? result.document : document }],
  ['gives way to a main pot on its account', { kind: 'account', accountId: 'joint' }, document => ({ ...document, budget: { ...document.budget, pots: document.budget.pots.map(row => row.id === 'house' ? { ...row, main: true } : row) } })],
])('holds a pot’s form, its usual cover as chosen, when the choice %s under it', async (_, choice, theirs) => {
  const app = renderShared(api, household(), (document, setDocument) => <AccountsAndPots document={document} setDocument={setDocument} notify={() => {}}/>)
  await settle()
  fireEvent.click(screen.getByRole('button', { name: /^Bills/ }))
  const dialog = () => screen.getByRole('dialog')
  const select = () => within(dialog()).getByRole('combobox', { name: 'Usual cover' })
  fireEvent.change(select(), { target: { value: destinationKey(choice) } })
  await app.otherSaves(theirs)
  await settle()
  expect(select()).toHaveValue(destinationKey(choice))
  const theirBudget = app.server.document
  fireEvent.click(within(dialog()).getByRole('button', { name: 'Save pot' }))
  expect(within(dialog()).getByRole('alert')).toHaveTextContent(heldMessage)
  expect(select()).toHaveValue(destinationKey(choice))
  await settle()
  expect(app.server.document).toEqual(theirBudget)
  expect(app.editor.current.drafts.map(draft => draft.document.card!.pots.bills!.usualCover)).toEqual([choice])
})
