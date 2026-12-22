// @vitest-environment jsdom
import { useState } from 'react'
import { afterEach, expect, it } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { newBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { Home } from './Home'
import { setMonths } from '../test/months'

afterEach(() => { cleanup(); window.localStorage.clear() })
const TODAY = '2026-12-18'
const at = '2026-12-18T08:00:00.000Z'

/** Five joint pots, Bills short, and two of Ada’s own. */
function household(pins?: string[]): BudgetDocument {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  document.workflow.setupComplete = true
  document.budget.accounts = [{ id: 'joint', name: 'Joint', provider: 'Monzo', ownerPersonIds: ['ada', 'ben'] }, { id: 'hers', name: 'Ada’s', provider: 'Monzo', ownerPersonIds: ['ada'] }]
  document.budget.categories = [{ id: 'c', name: 'Home' }]
  const joint = ['Bills', 'Car', 'Gifts', 'Holidays', 'Repairs']
  document.budget.pots = [...joint.map(name => ({ id: name.toLowerCase(), name, accountId: 'joint' })), { id: 'bikes', name: 'Bikes', accountId: 'hers' }, { id: 'books', name: 'Books', accountId: 'hers' }]
  setMonths(document.budget, { '2026-11': [{ id: 'insurance', name: 'Car insurance', categoryId: 'c', funding: 'equal', frequency: 'annually', entryAmountPence: 42000, amountPence: 3500, destination: { kind: 'pot', potId: 'bills' }, bill: { paidBy: 'direct-debit', day: 20, month: 12 } }] })
  document.card = { cards: [], transactions: [], rules: [], statements: {}, months: {}, imports: [], pots: Object.fromEntries(document.budget.pots.map(pot => [pot.id, { kind: 'carries-over' as const, checkedBalance: { pence: pot.id === 'bills' ? 15000 : 10000, at } }])) }
  if (pins) document.pins = pins
  return document
}

let saved: BudgetDocument
let change: (next: (current: BudgetDocument) => BudgetDocument) => void
function Live({ initial, onChange }: { initial: BudgetDocument; onChange: (document: BudgetDocument, set: typeof change) => void }) {
  const [document, setDocument] = useState(initial)
  onChange(document, setDocument)
  return <Home document={document} setDocument={setDocument} today={TODAY} onOpen={() => {}}/>
}
const renderLive = (initial: BudgetDocument) => render(<Live initial={initial} onChange={(next, set) => { saved = next; change = set }}/>)

const section = (name: string) => screen.getByRole('region', { name })
const rows = (name: string) => [...section(name).querySelectorAll<HTMLElement>('li[data-pot]')].map(row => row.dataset.pot)
const rowButton = (potId: string) => document.querySelector<HTMLElement>(`li[data-pot="${potId}"] button`)!
const open = (potId: string) => { const button = rowButton(potId); button.focus(); fireEvent.click(button); return screen.getByRole('dialog') }
const press = (name: string) => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name }))
const undo = () => fireEvent.click(screen.getByRole('button', { name: 'Undo' }))

it('pins a pot, putting the rest behind All household pots, which expands and collapses', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  renderLive(household())
  expect(rows('Household')).toHaveLength(5)
  expect(within(open('car')).getByText('Pins on household pots show for both of you.')).toBeInTheDocument()
  press('Pin to Home')
  expect(saved.pins).toEqual(['car'])
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByText('Car pinned')).toHaveClass('toast')
  expect(rows('Household')).toEqual(['bills', 'car'])
  expect(rowButton('car')).toHaveFocus()
  const more = within(section('Household')).getByRole('button', { name: 'All household pots · 3 more' })
  expect(more).toHaveAttribute('aria-expanded', 'false')
  fireEvent.click(more)
  expect(more).toHaveAttribute('aria-expanded', 'true')
  expect(more).toHaveTextContent('Show pinned only')
  expect(rows('Household')).toHaveLength(5)
  fireEvent.click(more)
  expect(rows('Household')).toEqual(['bills', 'car'])
  // Nothing of Ada’s own is pinned, so all of hers still show.
  expect(rows('Yours')).toHaveLength(2)
})

it('warns that unpinning the only pin shows every pot, and Undo pins it again', () => {
  renderLive(household(['car']))
  expect(within(open('car')).getByText(/unpinning shows all 5 pots/)).toBeInTheDocument()
  press('Unpin from Home')
  expect(saved.pins).toBeUndefined()
  expect(rows('Household')).toHaveLength(5)
  expect(rowButton('car')).toHaveFocus()
  expect(screen.getByText('Car unpinned')).toHaveClass('toast')
  undo()
  expect(saved.pins).toEqual(['car'])
  expect(rows('Household')).toEqual(['bills', 'car'])
  expect(rowButton('car')).toHaveFocus()
})

it('gives focus to All household pots when the row is hidden', () => {
  renderLive(household(['car', 'gifts']))
  const sheet = open('gifts')
  expect(within(sheet).queryByText(/unpinning shows all/)).toBeNull()
  press('Unpin from Home')
  expect(document.querySelector('li[data-pot="gifts"]')).toBeNull()
  expect(within(section('Household')).getByRole('button', { name: 'All household pots · 3 more' })).toHaveFocus()
  undo()
  expect(rowButton('gifts')).toHaveFocus()
})

it('undoes only the pin, keeping edits made since', () => {
  renderLive(household())
  open('car')
  press('Pin to Home')
  act(() => change(current => ({ ...current, household: { ...current.household, name: 'Renamed' }, pins: [...current.pins!, 'gifts'] })))
  undo()
  expect(saved.household.name).toBe('Renamed')
  expect(saved.pins).toEqual(['gifts'])
  // Its row is now hidden behind the pin made since.
  expect(within(section('Household')).getByRole('button', { name: /^All household pots/ })).toHaveFocus()
})

it('says only you see a pin on your own pot, under All your pots', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  renderLive(household())
  expect(within(open('bikes')).getByText('Only your Home shows this pin.')).toBeInTheDocument()
  press('Pin to Home')
  expect(within(section('Yours')).getByRole('button', { name: 'All your pots · 1 more' })).toBeInTheDocument()
})

it('names whose Home a personal pin shows on, on a shared computer', () => {
  renderLive(household(['bikes']))
  expect(within(section('Ada')).getByRole('button', { name: 'All Ada’s pots · 1 more' })).toBeInTheDocument()
  expect(within(open('bikes')).getByText(/^Only Ada’s Home shows this pin\./)).toBeInTheDocument()
})

it('collapses again once nothing is hidden', () => {
  renderLive(household(['car']))
  fireEvent.click(within(section('Household')).getByRole('button', { name: /^All household pots/ }))
  open('car')
  press('Unpin from Home')
  open('gifts')
  press('Pin to Home')
  expect(rows('Household')).toEqual(['bills', 'gifts'])
  expect(within(section('Household')).getByRole('button', { name: 'All household pots · 3 more' })).toHaveAttribute('aria-expanded', 'false')
})

it('expands below the pots already shown', () => {
  renderLive(household(['holidays']))
  fireEvent.click(within(section('Household')).getByRole('button', { name: /^All household pots/ }))
  expect(rows('Household')).toEqual(['bills', 'holidays', 'car', 'gifts', 'repairs'])
})

it('says only your Home shows a pin in a household of one', () => {
  const document = household()
  document.household.adults = document.household.adults.slice(0, 1)
  document.budget.accounts[0]!.ownerPersonIds = ['ada']
  renderLive(document)
  expect(within(open('car')).getByText('Only your Home shows this pin.')).toBeInTheDocument()
})

it('offers no pin for a linked pot Home doesn’t list', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  const initial = household()
  initial.budget.accounts.push({ id: 'his', name: 'Ben’s', provider: 'Monzo', ownerPersonIds: ['ben'] })
  initial.budget.pots.push({ id: 'boat', name: 'Boat', accountId: 'his' })
  initial.card!.pots.boat = { kind: 'carries-over', checkedBalance: { pence: 10000, at } }
  render(<Home document={initial} setDocument={() => {}} today={TODAY} onOpen={() => {}} potId="boat" onPotChange={() => {}}/>)
  const sheet = screen.getByRole('dialog', { name: 'Boat' })
  expect(within(sheet).queryByRole('button', { name: /Pin to Home|Unpin from Home/ })).toBeNull()
})

it('tells apart two pots of one name in a section by their accounts', () => {
  const initial = household()
  initial.budget.accounts.push({ id: 'saver', name: 'Saver', provider: 'Monzo', ownerPersonIds: ['ada', 'ben'] })
  initial.budget.pots.push({ id: 'car2', name: 'Car', accountId: 'saver' })
  initial.card!.pots.car2 = { kind: 'carries-over', checkedBalance: { pence: 100, at } }
  renderLive(initial)
  const names = ['car', 'car2'].map(id => document.querySelector(`li[data-pot="${id}"] .tracker__name`)!.textContent)
  expect(names).toEqual(['Car · Joint', 'Car · Saver'])
})
