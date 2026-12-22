// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { newBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { setItemPrice } from '../domain/itemPrices'
import { updateBudgetAtMonth, updateIncomeAtMonth, type BudgetItem } from '../domain/monthlyBudget'
import { planAhead } from '../domain/planAhead'
import { PlanAhead } from './PlanAhead'

afterEach(cleanup)
const NOW = '2026-12'
const row = (id: string, name: string, pence: number): BudgetItem => ({ id, name, categoryId: 'c', entryAmountPence: pence, amountPence: pence, frequency: 'monthly', destination: { kind: 'pot', potId: 'subs' }, funding: 'equal' })
function plan(): BudgetDocument {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  document.budget = { ...document.budget, accounts: [{ id: 'joint', name: 'Joint', provider: 'Monzo', accountTypeId: 'current-account', ownerPersonIds: ['ada', 'ben'] }],
    pots: [{ id: 'subs', name: 'Subscriptions', accountId: 'joint' }, { id: 'bills', name: 'Bills', accountId: 'joint' }], categories: [{ id: 'c', name: 'Home' }],
    incomeSources: [{ id: 'pay-ada', personId: 'ada', name: 'Salary', type: 'employment', baseAmountPence: 5000, changes: {} }] }
  let budget = updateBudgetAtMonth(document.budget, '2026-10', () => [row('film', 'Film club', 299), row('gym', 'Gym', 1000)])
  budget = setItemPrice(budget, 'film', { from: '2027-06', pence: 899 })
  budget = setItemPrice(budget, 'gym', { from: '2027-02', pence: null })
  budget = updateBudgetAtMonth(budget, '2027-01', items => [...items, row('trip', 'Summer holiday', 2500)])
  budget = updateBudgetAtMonth(budget, '2027-03', items => items.map(item => item.id === 'film' ? { ...item, destination: { kind: 'pot', potId: 'bills' }, funding: 'proportional' } : item))
  budget = updateIncomeAtMonth(budget, '2027-04', 'pay-ada', 1000)
  return { ...document, budget }
}
const show = (props: Partial<Parameters<typeof PlanAhead>[0]> = {}) => {
  const document = plan(), calls = { onItem: vi.fn(), onPay: vi.fn(), onOpenPayday: vi.fn(), onLookBack: vi.fn() }
  render(<PlanAhead document={document} now={NOW} today="2026-12-08" shown={NOW} months={planAhead(document, NOW)} payday="2027-01" {...calls} {...props}/>)
  return calls
}
const month = (name: RegExp) => screen.getByRole('heading', { level: 3, name }).closest('section')!

it('says what each later month changes, and what it leaves', () => {
  show()
  expect(screen.getAllByRole('heading', { level: 3 }).map(heading => heading.textContent)).toEqual(['January£12.01 to spare', 'February£22.01 to spare', 'March£22.01 to spare', 'April£17.99 over', 'June£23.99 over'])
  expect(month(/^January/)).toHaveTextContent('Summer holidayStarts at £25.00')
  expect(month(/^February/)).toHaveTextContent('GymStops, was £10.00')
  expect(month(/^March/)).toHaveTextContent('Film clubMoves to Bills · Income ratio')
  expect(month(/^April/)).toHaveTextContent('Ada’s Salary£50.00 → £10.00')
  expect(month(/^June/)).toHaveTextContent('Film club£2.99 → £8.99')
  expect(within(month(/^April/)).getByText('£17.99 over')).toHaveClass('status--attention')
})

it('opens an item, a person’s pay and Payday', () => {
  const calls = show()
  fireEvent.click(within(month(/^June/)).getByRole('button', { name: /^Film club/ }))
  expect(calls.onItem).toHaveBeenCalledWith('film', '2027-06')
  fireEvent.click(within(month(/^April/)).getByRole('button', { name: /^Ada’s Salary/ }))
  expect(calls.onPay).toHaveBeenCalledWith('ada', '2027-04')
  fireEvent.click(screen.getByRole('button', { name: /^Payday for January/ }))
  expect(calls.onOpenPayday).toHaveBeenCalledWith('2027-01')
})

it('looks back over the last six months, and closes with Escape', () => {
  const { onLookBack } = show(), open = screen.getByRole('button', { name: /^Look back/ })
  fireEvent.click(open)
  const picker = screen.getByRole('dialog', { name: 'Choose an earlier month' })
  expect(within(picker).getAllByRole('button').map(button => button.getAttribute('aria-label'))).toEqual(['June 2026', 'July 2026', 'August 2026', 'September 2026', 'October 2026', 'November 2026'])
  fireEvent.keyDown(picker, { key: 'Escape' })
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(open).toHaveFocus()
  fireEvent.click(open)
  fireEvent.click(screen.getByRole('button', { name: 'November 2026' }))
  expect(onLookBack).toHaveBeenCalledWith('2026-11')
})

it('has no look back where there’s no room for one, and no months while looking back', () => {
  show({ onLookBack: undefined })
  expect(screen.queryByRole('button', { name: /^Look back/ })).toBeNull()
  cleanup()
  show({ months: null, shown: '2026-11' })
  expect(screen.queryByRole('heading')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: /^Look back/ }))
  expect(screen.getByRole('button', { name: 'November 2026' })).toHaveAttribute('aria-current', 'true')
})
