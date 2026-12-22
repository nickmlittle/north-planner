// @vitest-environment jsdom
/** Plan's list: how it's grouped, what it says of each item now and next, and finding or adding in one box. */
import { useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { newBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { setItemPrice } from '../domain/itemPrices'
import { updateBudgetAtMonth } from '../domain/monthlyBudget'
import { PlanScreen } from './PlanScreen'
import { desktop, phone } from './PlanScreen.testkit'
import { setMonth } from '../test/months'

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.sessionStorage.clear(); window.localStorage.clear() })

/** Two adults, a joint and a personal account, two categories: enough to tell grouping by category from by destination. */
function household(): BudgetDocument {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  document.budget.accounts = [
    { id: 'joint', name: 'Current account', provider: 'Monzo', accountTypeId: 'current-account', ownerPersonIds: ['ada', 'ben'] },
    { id: 'ada-own', name: 'Current account', provider: 'Starling', accountTypeId: 'current-account', ownerPersonIds: ['ada'] },
  ]
  document.budget.categories = [{ id: 'bills', name: 'Bills' }, { id: 'fun', name: 'Fun' }]
  const item = (id: string, name: string, categoryId: string, accountId: string) => ({ id, name, categoryId, destination: { kind: 'account' as const, accountId }, frequency: 'monthly' as const, entryAmountPence: 100, amountPence: 100, funding: 'equal' as const })
  setMonth(document.budget, '2026-11', [
    item('rent', 'Rent', 'bills', 'joint'), item('gas', 'Gas', 'bills', 'joint'), item('phone', 'Phone', 'bills', 'ada-own'),
    item('cinema', 'Cinema', 'fun', 'joint'), item('books', 'Books', 'fun', 'ada-own'),
  ])
  return document
}
/** Rent goes up in January and again in March, Gas stops in February, and a trip starts in January. */
function changing(): BudgetDocument {
  const document = household()
  let budget = setItemPrice(setItemPrice(setItemPrice(document.budget, 'rent', { from: '2027-01', pence: 200 }), 'rent', { from: '2027-03', pence: 300 }), 'gas', { from: '2027-02', pence: null })
  budget = updateBudgetAtMonth(budget, '2027-01', items => [...items, { ...items[0]!, id: 'trip', name: 'Trip', categoryId: 'fun', entryAmountPence: 500, amountPence: 500 }])
  return { ...document, budget }
}
const show = (document = household(), props: Partial<Parameters<typeof PlanScreen>[0]> = {}) => render(<PlanScreen document={document} setDocument={vi.fn()} today="2026-11-10" {...props}/>)
const bands = () => [...document.querySelectorAll('.plan-group')].map(row => row.querySelector('.plan-group-name')!.textContent)
const names = () => [...document.querySelectorAll('.budget-v3-item-name')].map(button => button.textContent)
const find = () => screen.getByLabelText('Find or add an item')
const search = (value: string) => fireEvent.change(find(), { target: { value } })
const row = (name: string) => screen.getByRole('button', { name }).closest('tr')!

it('starts folded, with each group’s count, total and changes', () => {
  desktop()
  show(changing())
  expect(bands()).toEqual(['Bills 3', 'Fun 2'])
  expect(names()).toEqual([])
  expect(screen.getByRole('button', { name: 'Bills, 3 items, £3.00, 2 changes' })).toHaveAttribute('aria-expanded', 'false')
  expect(screen.getByRole('heading', { level: 2, name: '5 items' })).toBeVisible()
  expect(document.querySelector('.month-figure')).toHaveTextContent('£5.00 a month')
  fireEvent.click(screen.getByRole('button', { name: 'Expand all' }))
  expect(names()).toEqual(['Rent', 'Gas', 'Phone', 'Cinema', 'Books', 'Trip'])
  fireEvent.click(screen.getByRole('button', { name: 'Collapse all' }))
  expect(names()).toEqual([])
})

it('shows Now and Next change', () => {
  desktop()
  show(changing())
  fireEvent.click(screen.getByRole('button', { name: 'Expand all' }))
  const cells = (name: string) => [...row(name).querySelectorAll('td')].map(cell => cell.textContent)
  expect(screen.getAllByRole('columnheader').map(cell => cell.textContent)).toEqual(['Collapse all', 'Now', 'Next change'])
  expect(cells('Rent')).toEqual(['£1.00', '£2.00from January, +1 later'])
  expect(cells('Gas')).toEqual(['£1.00', 'Stopsfrom February'])
  expect(cells('Trip')).toEqual(['Not yet', 'Starts, £5.00from January'])
  expect(cells('Phone')).toEqual(['£1.00', 'Plan a change'])
})

it('says the next change under the name on a phone', () => {
  phone()
  show(changing())
  fireEvent.click(screen.getByRole('button', { name: /^Bills,/ }))
  fireEvent.click(screen.getByRole('button', { name: /^Fun,/ }))
  expect(row('Rent').querySelector('th')).toHaveTextContent('then £2.00 from January, +1 later')
  expect(row('Gas').querySelector('th')).toHaveTextContent('Stops from February')
  expect(row('Trip').querySelector('th')).toHaveTextContent('Starts January at £5.00')
  expect(row('Phone').querySelector('th')).toHaveTextContent('Equal split · Destination: Starling Ada')
  expect(screen.queryByRole('button', { name: /^(Expand|Collapse) all$/ })).toBeNull()
  expect(screen.queryByRole('group', { name: 'Group items by' })).toBeNull()
})

it('an earlier month lists what it had, with nothing to press but its groups', () => {
  desktop()
  show(changing(), { month: '2026-11', today: '2027-04-10', onMonthChange: vi.fn() })
  fireEvent.click(screen.getByRole('button', { name: 'Expand all' }))
  expect(screen.getAllByRole('columnheader').map(cell => cell.textContent)).toEqual(['Collapse all', 'November'])
  expect(names()).toEqual(['Rent', 'Gas', 'Phone', 'Cinema', 'Books'])
  expect(within(screen.getByRole('table')).getAllByRole('button').map(button => button.textContent)).toEqual(['Collapse all', 'Bills 3', 'Fun 2'])
  search('Now TV')
  expect(screen.queryByRole('button', { name: /^Add/ })).toBeNull()
})

it('keeps what was opened for the rest of the session, and each grouping its own', () => {
  desktop()
  const first = show()
  fireEvent.click(screen.getByRole('button', { name: /^Bills,/ }))
  first.unmount()
  const second = show()
  expect(names()).toEqual(['Rent', 'Gas', 'Phone'])
  const switcher = screen.getByRole('group', { name: 'Group items by' })
  fireEvent.click(within(switcher).getByRole('button', { name: 'Destination' }))
  expect(screen.getByRole('table', { name: 'Budget items by destination' })).toBeInTheDocument()
  expect(bands()).toEqual(['Monzo Joint 3', 'Starling Ada 2'])
  expect(names()).toEqual([])
  fireEvent.click(screen.getByRole('button', { name: /^Starling Ada,/ }))
  // The group names the destination, so each item names its category instead.
  expect(row('Phone').querySelector('th')).toHaveTextContent('Equal split · Category: Bills')
  second.unmount()
  show()
  expect(screen.getByRole('button', { name: 'Destination' })).toHaveAttribute('aria-pressed', 'true')
  expect(names()).toEqual(['Phone', 'Books'])
})

it('falls back to Category when this device previously saved Dates', () => {
  desktop()
  localStorage.setItem('north.plan.grouping', 'dates')
  show()
  expect(within(screen.getByRole('group', { name: 'Group items by' })).getByRole('button', { name: 'Category' })).toHaveAttribute('aria-pressed', 'true')
})

it.each([['a phone', phone], ['a wide screen', desktop]])('a search lists matches with no groups, on %s', (_, width) => {
  width()
  show()
  search('bills')
  expect(bands()).toEqual([])
  expect(names()).toEqual(['Rent', 'Gas', 'Phone'])
  search('starling')
  expect(names()).toEqual(['Phone', 'Books'])
  search('')
  expect(bands()).toEqual(['Bills 3', 'Fun 2'])
})

it('the find box shows with one item, and not before there’s a plan', () => {
  const document = household()
  setMonth(document.budget, '2026-11', [{ id: 'one', name: 'Rent', categoryId: 'bills', destination: { kind: 'account', accountId: 'joint' }, frequency: 'monthly', entryAmountPence: 100, amountPence: 100, funding: 'equal' }])
  show(document)
  expect(find()).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /^Filter/ })).toBeNull()
  cleanup()
  document.budget.items = []
  show(document)
  expect(screen.queryByLabelText('Find or add an item')).toBeNull()
})

it('offers Add “Now TV” after the matches, unless an item has exactly that name', () => {
  desktop()
  show()
  search('Now TV')
  expect(screen.getByRole('heading', { level: 2, name: 'Not in your plan' })).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Add “Now TV”' }))
  expect(within(screen.getByRole('dialog', { name: 'Add item' })).getByLabelText('Name')).toHaveValue('Now TV')
  cleanup()
  show()
  search('ga')
  expect(names()).toEqual(['Gas'])
  expect(screen.getByRole('button', { name: 'Add “ga”' })).toBeInTheDocument()
  search(' gas ')
  expect(screen.queryByRole('button', { name: /^Add “/ })).toBeNull()
})

it('Return opens the first match’s price, or Add with the name when nothing matches', () => {
  desktop()
  show()
  search('gas')
  fireEvent.keyDown(find(), { key: 'Enter' })
  expect(within(screen.getByRole('form', { name: 'Change Gas' })).getByLabelText('New amount')).toHaveFocus()
  cleanup()
  show()
  fireEvent.keyDown(find(), { key: 'Enter' })
  expect(screen.queryByRole('form')).toBeNull()
  search('Now TV')
  fireEvent.keyDown(find(), { key: 'Enter' })
  expect(within(screen.getByRole('dialog', { name: 'Add item' })).getByLabelText('Name')).toHaveValue('Now TV')
})

it('someone’s items keep their chip while searching, and say when it hides a match', () => {
  desktop()
  show(household(), { reviewPersonId: 'ada' })
  expect(names()).toEqual(['Phone', 'Books'])
  search('Cinema')
  expect(names()).toEqual([])
  expect(screen.getByText('No items match “Cinema” in Ada’s accounts')).toBeVisible()
  expect(screen.queryByRole('button', { name: /^Add “/ })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Remove filter: Ada’s accounts' }))
  expect(names()).toEqual(['Cinema'])
})

it('lists a name’s match before one by account or category, so Return changes the one meant', () => {
  desktop()
  // Every account here is a Current account.
  show({ ...household(), budget: { ...household().budget, items: [...household().budget.items].reverse() } })
  search('rent')
  expect(names()[0]).toBe('Rent')
  expect(names()).toHaveLength(5)
  fireEvent.keyDown(find(), { key: 'Enter' })
  expect(screen.getByRole('form', { name: 'Change Rent' })).toBeInTheDocument()
})

it.each([['a phone', phone], ['a wide screen', desktop]])('renames a category, or adds one, from a group’s ⋯, on %s', (_, width) => {
  width()
  let saved: BudgetDocument | undefined
  function Live() { const [document, setDocument] = useState(household()); saved = document; return <PlanScreen document={document} setDocument={setDocument} today="2026-11-10"/> }
  render(<Live/>)
  fireEvent.click(screen.getByRole('button', { name: 'More actions for Fun' }))
  fireEvent.click(screen.getByRole('menuitem', { name: 'Rename Fun' }))
  const dialog = screen.getByRole('dialog', { name: 'Rename Fun' })
  fireEvent.change(within(dialog).getByLabelText('Category name'), { target: { value: 'Going out' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save category' }))
  expect(bands()).toEqual(['Bills 3', 'Going out 2'])
  fireEvent.click(screen.getByRole('button', { name: 'More actions for Bills' }))
  fireEvent.click(screen.getByRole('menuitem', { name: 'Add a category' }))
  fireEvent.change(within(screen.getByRole('dialog', { name: 'Add a category' })).getByLabelText('Category name'), { target: { value: 'Holidays' } })
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Add a category' })).getByRole('button', { name: 'Add category' }))
  expect(saved!.budget.categories.map(category => category.name)).toEqual(['Bills', 'Going out', 'Holidays'])
})
