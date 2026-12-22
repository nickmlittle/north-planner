// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { newBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { emptyCardTracker } from '../domain/cardTracker'
import type { BudgetDestination } from '../domain/monthlyBudget'
import { saveUsualCover } from '../domain/usualCover'
import { usualCoverOptions } from './cardLabels'
import { UsualCoverForm } from './UsualCoverForm'

afterEach(cleanup)
const at = '2026-12-18T08:00:00.000Z'
const pot = (potId: string): BudgetDestination => ({ kind: 'pot', potId })

/** Bills with House (£100), Car (£20), the Amex pot, and a savings account that is its main pot. */
function household(): BudgetDocument {
  const document = newBudgetDocument()
  document.household.adults = [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }]
  document.budget.accounts = [{ id: 'joint', name: 'Joint', ownerPersonIds: ['ada', 'ben'] }, { id: 'savings', name: 'Savings', ownerPersonIds: ['ada'] }]
  document.budget.pots = [...['Bills', 'House', 'Car', 'Amex'].map(name => ({ id: name.toLowerCase(), name, accountId: 'joint' })), { id: 'saved', name: 'Saved', accountId: 'savings', main: true }]
  const checked = (pence: number) => ({ kind: 'carries-over' as const, checkedBalance: { pence, at } })
  document.card = { ...emptyCardTracker(), pots: { house: checked(10000), car: checked(2000) },
    cards: [{ id: 'amex', name: 'Amex', closeDay: 24, dueDaysAfterClose: 25, payFromAccountId: 'joint', cardholders: [], setAside: { potId: 'amex', fromCloseDate: '2026-02-28' } }] }
  return document
}

it('offers every pot and account but the pot itself, the Amex pot and an account that is its main pot', () => {
  expect(usualCoverOptions(household(), 'bills').flatMap(group => group.options.map(option => option.value))).toEqual(['account:joint', 'pot:car', 'pot:house', 'pot:saved'])
})

it('starts the form on the saved cover, and hands back the choice or none', () => {
  const onSave = vi.fn()
  render(<UsualCoverForm id="cover" document={saveUsualCover(household(), 'bills', pot('house'))} potId="bills" onSave={onSave}/>)
  const select = screen.getByLabelText('Take it from')
  expect(select).toHaveValue('pot:house')
  expect(within(select).getAllByRole('option').at(-1)).toHaveTextContent('No usual cover')
  fireEvent.change(select, { target: { value: 'pot:car' } })
  fireEvent.submit(document.getElementById('cover')!)
  fireEvent.change(select, { target: { value: '' } })
  fireEvent.submit(document.getElementById('cover')!)
  expect(onSave.mock.calls).toEqual([[pot('car')], [undefined]])
})
