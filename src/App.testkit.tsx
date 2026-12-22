/** Helpers shared by App's test files. */
import { expect, vi } from 'vitest'
import { fireEvent, screen, within } from '@testing-library/react'
import { newBudgetDocument } from './domain/budgetDocument'
import { emptyCardTracker } from './domain/cardTracker'
import { itemsIn, setMonth } from './test/months'

/**
 * Loads the screens App opens lazily. App's tests are split across files, and each file starts with none loaded: a screen's
 * first load can outlast a one-second wait on a CI runner. Preloading puts every file where the first test leaves the rest.
 */
export const preloadScreens = () => Promise.all([
  import('./pages/Home'), import('./pages/PlanScreen'), import('./pages/SpendingScreen'), import('./pages/CheckPots'), import('./pages/PaydayFlow'), import('./pages/TransfersFlow'),
  import('./pages/SortPage'), import('./pages/MovesPage'), import('./pages/SettingsPage'),
])

/** February 2026, when `savedTransferDocument`'s plan is this month's. Each file's afterEach puts the clock back. */
export const inFebruary = () => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 1, 10, 9)) }

export async function completeSetup() {
  fireEvent.change(screen.getByLabelText('Household name'), { target: { value: 'Alex household' } })
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
  fireEvent.change(screen.getByLabelText('Adult 1 name'), { target: { value: 'Alex' } })
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
  fireEvent.click(screen.getByRole('button', { name: 'Skip for now' }))
  await screen.findByRole('region', { name: 'Next' })
}

// A lazy page's first load can take a moment in jsdom.
export const planHeading = () => screen.findByRole('heading', { level: 1, name: /^Plan(, |$)/ }, { timeout: 5000 })

export const spendingHeading = async () => (await screen.findAllByRole('heading', { level: 1, name: 'Spending' }, { timeout: 5000 }))[0]!

export const paydayHeading = () => screen.findByRole('heading', { level: 1, name: /^Payday, / }, { timeout: 5000 })

export function expectNoBudgetNavigation() {
  expect(screen.queryByRole('navigation', { name: 'Mobile navigation' })).not.toBeInTheDocument()
  const sidebar = within(screen.getByRole('navigation', { name: 'Main navigation' }))
  expect(sidebar.getAllByRole('button').map(button => button.getAttribute('aria-label'))).toEqual(['Settings'])
}

export function savedTransferDocument() {
  const saved = newBudgetDocument()
  saved.household = { name: 'Alex household', adults: [{ id: 'alex', name: 'Alex' }, { id: 'sam', name: 'Sam' }] }
  saved.workflow.setupComplete = true
  saved.budget.accounts = [{ id: 'account-1', name: 'Current account', provider: 'Monzo', accountTypeId: 'current-account', ownerPersonIds: ['alex'] }]
  saved.budget.categories = [{ id: 'bills', name: 'Bills' }]
  setMonth(saved.budget, '2026-02', [{ id: 'bill', name: 'Rent', categoryId: 'bills', destination: { kind: 'account', accountId: 'account-1' }, entryAmountPence: 10000, amountPence: 10000, frequency: 'monthly', funding: 'equal' }])
  return saved
}

export function savedMixedTransferDocument() {
  const saved = savedTransferDocument()
  saved.budget.pots = [{ id: 'bills-pot', name: 'Bills pot', accountId: 'account-1' }]
  setMonth(saved.budget, '2026-02', [...itemsIn(saved.budget, '2026-02'), { id: 'power', name: 'Power', categoryId: 'bills', destination: { kind: 'pot', potId: 'bills-pot' }, entryAmountPence: 5000, amountPence: 5000, frequency: 'monthly', funding: 'equal' }])
  return saved
}

export function withCard() {
  const saved = savedTransferDocument()
  saved.card = { ...emptyCardTracker(), cards: [{ id: 'amex', name: 'Amex', closeDay: 24, dueDaysAfterClose: 25, payFromAccountId: 'account-1', cardholders: [] }] }
  return saved
}
