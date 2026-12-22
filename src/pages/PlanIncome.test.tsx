// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest'
import { useState } from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { decodeBudgetDocument, newBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { budgetDateMarkers, resolveIncomeSources, type BudgetItem } from '../domain/monthlyBudget'
import { planExample } from '../test/planExample'
import { IncomeSheet } from './PlanIncome'
import { setMonths } from '../test/months'

afterEach(cleanup)

function seed() {
  const start = newBudgetDocument()
  start.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  start.budget.incomeSources = [
    { id: 'pay', personId: 'ada', name: 'Salary', type: 'employment', baseAmountPence: 400000, changes: {}, payday: { day: 28, ifNotWorkingDay: 'previous' } },
    { id: 'gift', personId: 'ada', name: 'Gift', type: 'additional', baseAmountPence: 1000, changes: {} },
  ]
  return start
}

function setup(start: BudgetDocument, now = '2026-11', from?: string) {
  let saved = start
  function Harness() {
    const [document, setDocument] = useState(start)
    const [open, setOpen] = useState(true)
    const [message, setMessage] = useState('')
    return <><p role="status">{message}</p>{open && <IncomeSheet document={document} now={now} from={from} onClose={() => setOpen(false)} notify={setMessage} setDocument={update => setDocument(current => { saved = typeof update === 'function' ? update(current) : update; return saved })}/>}</>
  }
  render(<Harness/>)
  return { saved: () => saved }
}
const edit = (name: string) => fireEvent.click(screen.getByRole('button', { name: `Edit ${name}` }))
const submit = (name: string) => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name }))

it('lists each source with its amount and payday', () => {
  setup(seed())
  const rows = within(screen.getByRole('list', { name: 'Income in November 2026' })).getAllByRole('listitem').map(item => item.textContent)
  expect(rows).toEqual(['Ada · Salary£4,000.00 a month, paid on the 28th or the working day before', 'Ada · Gift£10.00 a month, other income'])
})

it('changes a salary from a month on, saying the scope before saving', () => {
  const result = setup(seed(), '2026-12')
  edit('Ada · Salary')
  const dialog = screen.getByRole('dialog', { name: 'Ada · Salary' })
  expect(within(dialog).getByText(/^Changes apply: December 2026 onward\./)).toBeInTheDocument()
  expect(within(dialog).getByLabelText('Amount')).toHaveAccessibleDescription(/Changes apply: December 2026 onward/)
  fireEvent.change(within(dialog).getByLabelText('Amount'), { target: { value: '4,250.00' } })
  expect(within(dialog).getByRole('region', { name: 'What this changes' })).toHaveTextContent('From December: £4,010.00 to spare → £4,260.00 to spare')
  submit('Save income')
  expect(resolveIncomeSources(result.saved().budget, '2026-12')[0]!.amountPence).toBe(425000)
  expect(resolveIncomeSources(result.saved().budget, '2026-11')[0]!.amountPence).toBe(400000)
  expect(screen.getByRole('status')).toHaveTextContent('Income saved.')
})

it('sets a salary’s payday, shared by every month; other income has none', () => {
  const result = setup(seed())
  edit('Ada · Salary')
  const dialog = screen.getByRole('dialog')
  fireEvent.change(within(dialog).getByLabelText('Paid on day'), { target: { value: '25' } })
  fireEvent.change(within(dialog).getByLabelText('On a weekend or bank holiday'), { target: { value: 'next' } })
  submit('Save income')
  const saved = result.saved()
  expect(saved.budget.incomeSources[0]!.payday).toEqual({ day: 25, ifNotWorkingDay: 'next' })
  expect(saved.budget.incomeSources[0]!.changes).toEqual({})
  expect(decodeBudgetDocument(JSON.parse(JSON.stringify(saved)))).toEqual(saved)
  expect(decodeBudgetDocument({ ...saved, budget: { ...saved.budget, incomeSources: [{ ...saved.budget.incomeSources[0]!, payday: { day: 40, ifNotWorkingDay: 'next' } }] } })).toBeNull()
  edit('Ada · Gift')
  expect(within(screen.getByRole('dialog')).queryByLabelText('Paid on day')).not.toBeInTheDocument()
})

it('adds a recurring source from the selected month, and shows an empty state with none', () => {
  const start = seed()
  start.budget.incomeSources = []
  const result = setup(start)
  expect(screen.getByText(/^No income yet\./)).toBeInTheDocument()
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Add income' }))
  const form = screen.getByRole('form', { name: 'Add income' })
  expect(within(form).getByText('New income applies: November 2026 onward.')).toBeInTheDocument()
  fireEvent.change(within(form).getByLabelText('Person'), { target: { value: 'ben' } })
  fireEvent.change(within(form).getByLabelText('Name'), { target: { value: 'Salary' } })
  fireEvent.change(within(form).getByLabelText('Monthly amount'), { target: { value: '3,000' } })
  submit('Add income')
  expect(resolveIncomeSources(result.saved().budget, '2026-11')).toMatchObject([{ personId: 'ben', name: 'Salary', type: 'employment', amountPence: 300000 }])
  expect(screen.getByText('Ben · Salary')).toBeInTheDocument()
})

it('shows what an income edit does to each person, with the joint items re-split by income', () => {
  setup(planExample(), '2027-02')
  edit('Ben · Salary')
  const dialog = screen.getByRole('dialog', { name: 'Ben · Salary' })
  fireEvent.change(within(dialog).getByLabelText('Amount'), { target: { value: '4,650.00' } })
  const impact = within(dialog).getByRole('region', { name: 'What this changes' })
  expect(impact).toHaveTextContent('From February: £16.00 to spare → £166.00 to spare')
  expect(within(impact).getAllByRole('listitem').map(row => row.textContent)).toEqual(['Ben: £9.11 to spare → £109.15 to spare', 'Ada: £6.89 to spare → £56.85 to spare'])
  expect(impact).toHaveTextContent('Joint items (£6,230.00) re-split by income: Ben 56.96% → 57.76%, +£49.96 · Ada 43.04% → 42.24%, −£49.96')
})

it('says each source’s own range, keeps budget dates, and drops an unsaved draft on Cancel', () => {
  const start = seed()
  start.household.adults = [{ id: 'nick', name: 'Nick' }, { id: 'immy', name: 'Immy' }]
  const rent: BudgetItem = { id: 'rent', name: 'Rent', categoryId: 'c', entryAmountPence: 10000, amountPence: 10000, frequency: 'monthly', destination: { kind: 'account', accountId: 'a' }, funding: 'equal' }
  setMonths(start.budget, { '2026-11': [rent], '2027-03': [{ ...rent, entryAmountPence: 11000, amountPence: 11000 }] })
  start.budget.incomeSources = [
    { id: 'pay', personId: 'nick', name: 'Salary', type: 'employment', baseAmountPence: 200000, changes: { '2027-02': 300000 } },
    { id: 'gift', personId: 'immy', name: 'Gift', type: 'additional', baseAmountPence: 10000, changes: { '2027-01': 20000 } },
  ]
  const result = setup(start, '2026-12')
  edit('Nick · Salary')
  let pay = within(screen.getByRole('dialog')).getByLabelText('Amount')
  expect(pay).toHaveAccessibleDescription('Changes apply: December 2026–January 2027. £0 stops a source.')
  expect(pay.parentElement).toHaveClass('budget-money-field')
  fireEvent.change(pay, { target: { value: '2200' } })
  submit('Cancel')
  edit('Nick · Salary')
  pay = within(screen.getByRole('dialog')).getByLabelText('Amount')
  expect(pay).toHaveValue('2,000.00')
  fireEvent.change(pay, { target: { value: '2,300.00' } })
  submit('Save income')
  edit('Immy · Gift')
  expect(within(screen.getByRole('dialog')).getByLabelText('Amount')).toHaveAccessibleDescription('Changes apply: December 2026. £0 stops a source.')
  expect(result.saved().budget.incomeSources[0]?.changes).toEqual({ '2026-12': 230000, '2027-02': 300000 })
  expect(result.saved().budget.incomeSources[1]?.changes).toEqual({ '2027-01': 20000 })
  // Income changes never create a budget date.
  expect(budgetDateMarkers(result.saved().budget)).toEqual(['2026-11', '2027-03'])
})

it('sets where a salary lands, from the person’s own and joint accounts, and shows it on the row', () => {
  const document = seed()
  document.budget.accounts = [
    { id: 'joint', name: 'Joint', provider: 'Monzo', ownerPersonIds: ['ada', 'ben'] },
    { id: 'ada-own', name: 'Current account', provider: 'Starling', accountTypeId: 'current-account', ownerPersonIds: ['ada'] },
    { id: 'ben-own', name: 'Current account', provider: 'Nationwide', accountTypeId: 'current-account', ownerPersonIds: ['ben'] },
  ]
  const result = setup(document)
  edit('Ada · Salary')
  const select = within(screen.getByRole('dialog')).getByLabelText('Pay lands in') as HTMLSelectElement
  // Ada's own account first, then joint ones; Ben's isn't offered.
  expect([...select.options].map(option => option.textContent)).toEqual(['Not set', 'Starling Ada', 'Joint'])
  fireEvent.change(select, { target: { value: 'ada-own' } })
  submit('Save income')
  expect(result.saved().budget.incomeSources[0]!.landsInAccountId).toBe('ada-own')
  expect(screen.getByText(/into Starling Ada/)).toBeInTheDocument()
  edit('Ada · Salary')
  fireEvent.change(within(screen.getByRole('dialog')).getByLabelText('Pay lands in'), { target: { value: '' } })
  submit('Save income')
  expect(result.saved().budget.incomeSources[0]!.landsInAccountId).toBeUndefined()
})

const field = (name: string) => within(screen.getByRole('dialog')).getByLabelText(name)
const from = (month: string) => fireEvent.change(field('From'), { target: { value: month } })
const paid = (document: BudgetDocument, month: string) => resolveIncomeSources(document.budget, month).map(source => source.amountPence)

it('changes pay from March and leaves February', () => {
  const result = setup(seed(), '2026-12')
  edit('Ada · Salary')
  expect(field('From')).toHaveDisplayValue('Now')
  fireEvent.change(field('Amount'), { target: { value: '4,250.00' } })
  from('2027-03')
  expect(field('Amount')).toHaveValue('4,250.00')
  submit('Save income')
  expect([paid(result.saved(), '2027-02')[0], paid(result.saved(), '2027-03')[0]]).toEqual([400000, 425000])
  // The list still says now, so the message says when.
  expect(screen.getByRole('status')).toHaveTextContent('Income saved from March.')
})

it('opens with From on the linked month', () => {
  setup(seed(), '2026-12', '2027-03')
  expect(screen.getByRole('dialog', { name: 'Income, March 2027' })).toBeInTheDocument()
  edit('Ada · Salary')
  expect(field('From')).toHaveValue('2027-03')
  submit('Cancel')
  submit('Add income')
  expect(field('From')).toHaveValue('2027-03')
})

it('shows each month’s amount until one is typed, and the effect names the month chosen', () => {
  const start = seed()
  start.budget.incomeSources[0]!.changes = { '2027-02': 420000 }
  const result = setup(start, '2026-12')
  edit('Ada · Salary')
  from('2027-04')
  expect(field('Amount')).toHaveValue('4,200.00')
  expect(screen.queryByRole('region', { name: 'What this changes' })).toBeNull()
  fireEvent.change(field('Amount'), { target: { value: '4,500.00' } })
  expect(screen.getByRole('region', { name: 'What this changes' })).toHaveTextContent('From April: £4,210.00 to spare → £4,510.00 to spare')
  expect(field('Amount')).toHaveAccessibleDescription(/^Changes apply: April 2027 onward/)
  fireEvent.change(field('Amount'), { target: { value: '4,200.00' } })
  submit('Save income')
  expect(result.saved().budget.incomeSources[0]!.changes).toEqual({ '2027-02': 420000 })
})

it('adding income starts from the month chosen, and it can’t be changed from before it starts', () => {
  const result = setup(seed(), '2026-12', '2027-03')
  submit('Add income')
  fireEvent.change(field('Name'), { target: { value: 'Rent from lodger' } })
  fireEvent.change(field('Monthly amount'), { target: { value: '500' } })
  from('2027-02')
  expect(screen.getByText('New income applies: February 2027 onward.')).toBeInTheDocument()
  submit('Add income')
  expect([paid(result.saved(), '2027-01'), paid(result.saved(), '2027-02')]).toEqual([[400000, 1000], [400000, 1000, 50000]])
  edit('Ada · Rent from lodger')
  expect((field('From') as HTMLSelectElement).options[0]).toHaveValue('2027-02')
})

it('From starts at now for a source that began earlier, so no past month can change', () => {
  const start = seed()
  start.budget.incomeSources[0]!.baseEffectiveFrom = '2024-10'
  setup(start, '2026-12')
  edit('Ada · Salary')
  const months = within(screen.getByLabelText('From')).getAllByRole('option').map(option => (option as HTMLOptionElement).value)
  expect(months).toHaveLength(24)
  expect([months[0], months.at(-1)]).toEqual(['2026-12', '2028-11'])
})
