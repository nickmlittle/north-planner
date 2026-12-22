// @vitest-environment jsdom
/** Changing a price under its row: now or from a later month, a stop, and taking a planned change away. */
import { useEffect, useState } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { newBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { setItemPrice } from '../domain/itemPrices'
import { resolveIncomeSources, updateBudgetAtMonth, type BudgetItem } from '../domain/monthlyBudget'
import { itemsIn } from '../test/months'
import { PlanScreen } from './PlanScreen'
import { desktop, phone } from './PlanScreen.testkit'

beforeEach(() => desktop())
afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.sessionStorage.clear(); window.localStorage.clear() })

const row = (id: string, name: string, pence: number, extra: Partial<BudgetItem> = {}): BudgetItem => ({ id, name, categoryId: 'home', entryAmountPence: pence, amountPence: pence, frequency: 'monthly', destination: { kind: 'pot', potId: 'bills' }, funding: 'equal', ...extra })
function plan(): BudgetDocument {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  document.budget = { ...document.budget, accounts: [{ id: 'joint', name: 'Joint', provider: 'Monzo', accountTypeId: 'current-account', ownerPersonIds: ['ada', 'ben'] }],
    pots: [{ id: 'bills', name: 'Bills', accountId: 'joint' }], categories: [{ id: 'home', name: 'Home' }],
    incomeSources: [{ id: 'pay-ada', personId: 'ada', name: 'Salary', type: 'employment', baseAmountPence: 50000, changes: {} }, { id: 'pay-ben', personId: 'ben', name: 'Salary', type: 'employment', baseAmountPence: 50000, changes: {} }] }
  let budget = updateBudgetAtMonth(document.budget, '2026-10', () => [
    row('energy', 'Electricity and gas', 14800), row('film', 'Film club', 299), row('gym', 'Gym', 3800),
    row('car', 'Car insurance', 5100, { entryAmountPence: 61200, frequency: 'annually' }),
    row('gift', 'Presents', 4000, { funding: 'fixed', contributions: [{ personId: 'ada', amountPence: 1000 }, { personId: 'ben', amountPence: 3000 }] }),
  ])
  budget = setItemPrice(setItemPrice(budget, 'film', { from: '2027-06', pence: 899 }), 'gym', { from: '2027-03', pence: null })
  return { ...document, budget: updateBudgetAtMonth(budget, '2027-01', items => [...items, row('trip', 'Summer holiday', 25000)]) }
}
let saved: BudgetDocument
function Live() { const [document, setDocument] = useState(plan); useEffect(() => { saved = document }, [document]); return <PlanScreen document={document} setDocument={setDocument} today="2026-12-08"/> }
const show = () => { render(<Live/>); fireEvent.click(screen.getByRole('button', { name: /^Home,/ })) }
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))
const line = (name: string) => screen.getByRole('form', { name: `Change ${name}` })
const amount = (name: string) => within(line(name)).getByLabelText('New amount')
const from = (name: string, month: string) => fireEvent.change(within(line(name)).getByLabelText('From'), { target: { value: month } })
const pence = (id: string, month: string) => itemsIn(saved.budget, month).find(item => item.id === id)?.amountPence

it('saves £165.00 from January and leaves December alone', () => {
  show()
  press('Change Electricity and gas, £148.00 now')
  expect(amount('Electricity and gas')).toHaveValue('148.00')
  expect(amount('Electricity and gas')).toHaveFocus()
  expect(within(line('Electricity and gas')).getByLabelText('From')).toHaveDisplayValue('Now')
  fireEvent.change(amount('Electricity and gas'), { target: { value: '165' } })
  from('Electricity and gas', '2027-01')
  expect(within(line('Electricity and gas')).getByRole('status')).toHaveTextContent('January: £470.01 to spare → £453.01 to spare. Stays at this until you change it.')
  fireEvent.click(within(line('Electricity and gas')).getByRole('button', { name: 'Save' }))
  expect([pence('energy', '2026-12'), pence('energy', '2027-01')]).toEqual([14800, 16500])
  expect(screen.queryByRole('form')).toBeNull()
  expect(screen.getByRole('button', { name: 'Electricity and gas' })).toHaveFocus()
  expect(screen.getByText('Electricity and gas: £165.00 from January')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Electricity and gas: then £165.00 from January. Change' })).toHaveTextContent('£165.00from January')
})

it('says a price set now runs until the change already planned, which still happens', () => {
  show()
  press(/^Change Film club/)
  fireEvent.change(amount('Film club'), { target: { value: '3.99' } })
  expect(within(line('Film club')).getByRole('status')).toHaveTextContent('Now: £720.01 to spare → £719.01 to spare. Runs until June, when it goes to £8.99.')
  fireEvent.submit(line('Film club'))
  expect(['2026-11', '2026-12', '2027-05', '2027-06'].map(month => pence('film', month))).toEqual([299, 399, 399, 899])
})

it('says how far over the plan is, before and after', () => {
  show()
  press(/^Change Film club/)
  fireEvent.change(amount('Film club'), { target: { value: '802.99' } })
  expect(within(line('Film club')).getByRole('status')).toHaveTextContent('Now: £720.01 to spare → £79.99 over.')
  fireEvent.submit(line('Film club'))
  press(/^Change Film club/)
  fireEvent.change(amount('Film club'), { target: { value: '803' } })
  expect(within(line('Film club')).getByRole('status')).toHaveTextContent('Now: £79.99 over → £80.00 over.')
})

it('opens a next change on that change, moves it without leaving a copy, and can take it away', () => {
  show()
  press('Film club: then £8.99 from June. Change')
  expect(amount('Film club')).toHaveValue('8.99')
  expect(within(line('Film club')).getByLabelText('From')).toHaveValue('2027-06')
  from('Film club', '2027-08')
  fireEvent.submit(line('Film club'))
  expect(['2027-06', '2027-07', '2027-08'].map(month => pence('film', month))).toEqual([299, 299, 899])
  press(/^Film club: then/)
  fireEvent.click(within(line('Film club')).getByRole('button', { name: 'Remove this change' }))
  expect(pence('film', '2027-08')).toBe(299)
  expect(screen.getByText('Film club: change removed')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Film club' })).toHaveFocus()
})

it('plans a change from next month where there’s none, and stops an item from a month', () => {
  show()
  press('Plan a later change to Electricity and gas')
  const form = line('Electricity and gas')
  expect(within(form).getByLabelText('From')).toHaveValue('2027-01')
  expect(within(form).queryByRole('button', { name: 'Remove this change' })).toBeNull()
  fireEvent.click(within(form).getByRole('button', { name: 'It stops instead' }))
  expect(within(form).queryByLabelText('New amount')).toBeNull()
  expect(within(form).getByRole('status')).toHaveTextContent('Gone from then on.')
  fireEvent.click(within(form).getByRole('button', { name: 'Set an amount instead' }))
  expect(amount('Electricity and gas')).toHaveValue('148.00')
  fireEvent.click(within(form).getByRole('button', { name: 'It stops instead' }))
  fireEvent.submit(form)
  expect([pence('energy', '2026-12'), pence('energy', '2027-01')]).toEqual([14800, undefined])
  expect(screen.getByText('Electricity and gas: stops from January')).toBeVisible()
})

it('a stop started from now moves on to next month, and says what it takes with it', () => {
  show()
  press(/^Change Film club/)
  fireEvent.click(within(line('Film club')).getByRole('button', { name: 'It stops instead' }))
  expect(within(line('Film club')).getByLabelText('From')).toHaveValue('2027-01')
  expect(within(line('Film club')).getByRole('status')).toHaveTextContent('Gone from then on. This also removes the change to £8.99 in June 2027.')
})

it('an amount instead of a planned stop keeps the item going', () => {
  show()
  press('Gym: Stops from March. Change')
  fireEvent.click(within(line('Gym')).getByRole('button', { name: 'Set an amount instead' }))
  fireEvent.change(amount('Gym'), { target: { value: '42' } })
  fireEvent.submit(line('Gym'))
  expect(['2027-02', '2027-03', '2027-09'].map(month => pence('gym', month))).toEqual([3800, 4200, 4200])
})

it('keeps an unreadable amount open, and Cancel and Escape change nothing', () => {
  show()
  const before = saved
  press(/^Change Film club/)
  fireEvent.change(amount('Film club'), { target: { value: 'lots' } })
  fireEvent.submit(line('Film club'))
  expect(within(line('Film club')).getByText('Enter £0 or more, like 12.50.')).toBeVisible()
  expect(amount('Film club')).toHaveFocus()
  fireEvent.click(within(line('Film club')).getByRole('button', { name: 'Cancel' }))
  expect(screen.queryByRole('form')).toBeNull()
  expect(screen.getByRole('button', { name: 'Film club' })).toHaveFocus()
  press(/^Change Film club/)
  fireEvent.keyDown(amount('Film club'), { key: 'Escape' })
  expect(screen.queryByRole('form')).toBeNull()
  expect(saved).toBe(before)
})

it('a yearly item, a fixed split and one that hasn’t started open the form instead', () => {
  show()
  for (const name of [/^Change Car insurance/, /^Plan a later change to Car insurance/, /^Change Presents/, /^Summer holiday: Starts January at £250\.00\. Change/]) {
    press(name)
    expect(screen.queryByRole('form', { name: /^Change / })).toBeNull()
    expect(screen.getByRole('dialog', { name: 'Edit item' })).toBeInTheDocument()
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Edit item' })).getByRole('button', { name: 'Cancel' }))
  }
})

it('works from the phone’s one column', () => {
  phone()
  show()
  expect(screen.queryByRole('button', { name: /^Plan a later change/ })).toBeNull()
  expect(screen.getByRole('button', { name: 'Film club: then £8.99 from June. Change' })).toHaveTextContent('then £8.99 from June')
  press(/^Change Electricity and gas/)
  fireEvent.change(amount('Electricity and gas'), { target: { value: '150' } })
  fireEvent.submit(line('Electricity and gas'))
  expect(pence('energy', '2026-12')).toBe(15000)
})

/** Film club as it is now, but different from June. */
const later = (change: Partial<BudgetItem>) => {
  const document = plan()
  return { ...document, budget: updateBudgetAtMonth(document.budget, '2027-06', items => items.map(item => item.id === 'film' ? { ...item, ...change } : item)) }
}
const YEARLY: Partial<BudgetItem> = { frequency: 'annually', entryAmountPence: 9900, amountPence: 825 }
const FIXED: Partial<BudgetItem> = { funding: 'fixed', entryAmountPence: 1000, amountPence: 1000, contributions: [{ personId: 'ada', amountPence: 400 }, { personId: 'ben', amountPence: 600 }] }
function LiveWith({ initial }: { initial: BudgetDocument }) { const [document, setDocument] = useState(initial); useEffect(() => { saved = document }, [document]); return <PlanScreen document={document} setDocument={setDocument} today="2026-12-08"/> }

it.each([['yearly', YEARLY], ['fixed amounts', FIXED]])('a later change to %s opens the form, as one number isn’t enough', (_, change) => {
  render(<LiveWith initial={later(change)}/>)
  fireEvent.click(screen.getByRole('button', { name: /^Home,/ }))
  press(/^Film club: then/)
  expect(screen.queryByRole('form', { name: 'Change Film club' })).toBeNull()
  expect(screen.getByRole('dialog', { name: 'Edit item' })).toBeInTheDocument()
})

it.each([['yearly', YEARLY, 'It’s paid yearly then.'], ['fixed amounts', FIXED, 'It’s split by fixed amounts then.']])('doesn’t say it saved a price in a month that’s %s', (_, change, why) => {
  render(<LiveWith initial={later(change)}/>)
  fireEvent.click(screen.getByRole('button', { name: /^Home,/ }))
  press(/^Change Film club/)
  const before = saved
  fireEvent.change(amount('Film club'), { target: { value: '12' } })
  from('Film club', '2027-08')
  fireEvent.submit(line('Film club'))
  expect(within(line('Film club')).getByRole('alert')).toHaveTextContent(why)
  expect(saved).toBe(before)
})

it.each(['the form', 'Income'])('%s left open into a new month changes that month, not the one gone', what => {
  const Dated = ({ today }: { today: string }) => { const [document, setDocument] = useState(plan); useEffect(() => { saved = document }, [document]); return <PlanScreen document={document} setDocument={setDocument} today={today}/> }
  const { rerender } = render(<Dated today="2026-12-31"/>)
  fireEvent.click(screen.getByRole('button', { name: /^Home,/ }))
  const before = saved, pay = (month: string) => resolveIncomeSources(saved.budget, month)[0]!.amountPence
  if (what === 'Income') { fireEvent.click(screen.getAllByRole('button', { name: /^Change( .*income)?$/ })[0]!); press('Edit Ada · Salary') }
  else press('Electricity and gas')
  const field = screen.getByLabelText(what === 'Income' ? 'Amount' : 'Price')
  fireEvent.change(field, { target: { value: '165' } })
  rerender(<Dated today="2027-01-01"/>)
  expect(saved).toBe(before)
  fireEvent.submit(field.closest('form')!)
  expect(what === 'Income' ? [pay('2026-12'), pay('2027-01')] : [pence('energy', '2026-12'), pence('energy', '2027-01')]).toEqual([what === 'Income' ? 50000 : 14800, 16500])
})

it('closes when the month turns under it, and saves nothing', () => {
  const Dated = ({ today }: { today: string }) => { const [document, setDocument] = useState(plan); useEffect(() => { saved = document }, [document]); return <PlanScreen document={document} setDocument={setDocument} today={today}/> }
  const { rerender } = render(<Dated today="2026-12-31"/>)
  fireEvent.click(screen.getByRole('button', { name: /^Home,/ }))
  press(/^Change Electricity and gas/)
  const before = saved
  rerender(<Dated today="2027-01-01"/>)
  expect(screen.queryByRole('form')).toBeNull()
  expect(saved).toBe(before)
})
