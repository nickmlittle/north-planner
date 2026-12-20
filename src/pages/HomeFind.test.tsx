// @vitest-environment jsdom
import { useState } from 'react'
import { afterEach, expect, it } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { newBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { potBalance } from '../domain/potBalances'
import { Home } from './Home'

afterEach(() => { cleanup(); window.localStorage.clear() })
const TODAY = '2026-12-18'
const at = '2026-12-18T08:00:00.000Z'

/** Bills is £45 short for insurance on the 20th; House and Car have money. */
function household(): BudgetDocument {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  document.workflow.setupComplete = true
  document.budget.accounts = [{ id: 'joint', name: 'Joint', provider: 'Monzo', ownerPersonIds: ['ada', 'ben'] }]
  document.budget.categories = [{ id: 'c', name: 'Home' }]
  document.budget.pots = ['Bills', 'House', 'Car'].map(name => ({ id: name.toLowerCase(), name, accountId: 'joint' }))
  document.budget.snapshots = { '2026-11': { items: [{ id: 'insurance', name: 'Car insurance', categoryId: 'c', funding: 'equal', frequency: 'annually', entryAmountPence: 42000, amountPence: 3500, destination: { kind: 'pot', potId: 'bills' }, bill: { paidBy: 'direct-debit', day: 20, month: 12 } }] } }
  document.card = { cards: [], transactions: [], rules: [], statements: {}, months: {}, imports: [], pots: Object.fromEntries(document.budget.pots.map(pot => [pot.id, { kind: 'carries-over' as const, checkedBalance: { pence: pot.id === 'bills' ? 37500 : 10000, at } }])) }
  return document
}

let saved: BudgetDocument
let change: (next: (current: BudgetDocument) => BudgetDocument) => void
function Live({ initial, onChange }: { initial: BudgetDocument; onChange: (document: BudgetDocument, set: typeof change) => void }) {
  const [document, setDocument] = useState(initial)
  onChange(document, setDocument)
  return <Home document={document} setDocument={setDocument} today={TODAY} onOpen={() => {}}/>
}

const live = (initial: BudgetDocument) => <Live initial={initial} onChange={(next, set) => { saved = next; change = set }}/>

const card = () => screen.getByRole('region', { name: 'Next' })
const heading = () => within(card()).getByRole('heading', { level: 2 })
const sheet = () => screen.getByRole('dialog', { name: 'Bills' })
const cardFind = (label = 'Find £45') => fireEvent.click(within(card()).getByRole('button', { name: label }))
/** Take `amount` (or all that's still to find) from a source, and send it. */
const send = (source: RegExp, amount?: string) => {
  if (amount) fireEvent.change(within(sheet()).getByLabelText('Amount'), { target: { value: amount } })
  fireEvent.click(within(sheet()).getByRole('radio', { name: source }))
  fireEvent.click(within(sheet()).getByRole('button', { name: 'Take it from here' }))
  const buttons = within(sheet()).getAllByRole('button', { name: 'Sent it' })
  fireEvent.click(buttons.at(-1)!)
}
const spare = () => potBalance(saved, 'bills', TODAY).balancePence

it('says Bills is covered and where from, and Undo restores the short card and only those moves', () => {
  const initial = household()
  initial.card!.potMoves = [{ id: 'earlier', at, from: { kind: 'pot', potId: 'car' }, to: { kind: 'pot', potId: 'house' }, pence: 100 }]
  render(live(initial))
  cardFind()
  send(/^House/)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(heading()).toHaveTextContent('Bills is covered')
  expect(card()).toHaveTextContent('£45 moved from House')
  expect(card()).toHaveFocus()
  expect(screen.queryByText(/moved to Bills/)).toBeNull()
  fireEvent.click(within(card()).getByRole('button', { name: 'Undo' }))
  expect(heading()).toHaveTextContent('Bills is £45 short')
  expect(saved.card!.potMoves).toEqual(initial.card!.potMoves)
})

it('names every source, and undoes them all', () => {
  render(live(household()))
  cardFind()
  send(/^House/, '20.00')
  // Not covered until the whole shortfall is found.
  expect(card()).not.toHaveTextContent('covered')
  send(/^Car/)
  expect(card()).toHaveTextContent('£45 moved from House and Car')
  fireEvent.click(within(card()).getByRole('button', { name: 'Undo' }))
  expect(saved.card!.potMoves).toBeUndefined()
})

it('keeps what was sent before the sheet was left, when the same source covers the rest', () => {
  render(live(household()))
  cardFind()
  send(/^House/, '20.00')
  fireEvent.click(within(sheet()).getByRole('button', { name: 'Cancel' }))
  fireEvent.click(within(sheet()).getByRole('button', { name: /^Find £25/ }))
  send(/^House/)
  expect(saved.card!.potMoves).toHaveLength(2)
  expect(spare()).toBe(42000)
  expect(card()).toHaveTextContent('£45 moved from House')
})

it('drops the covered card once its moves are gone', () => {
  render(live(household()))
  cardFind()
  send(/^House/)
  act(() => change(current => ({ ...current, card: { ...current.card!, potMoves: [] } })))
  expect(heading()).toHaveTextContent('Bills is £45 short')
})

it('lasts only until you leave Home', () => {
  const view = render(live(household()))
  cardFind()
  send(/^House/)
  view.unmount()
  render(live(saved))
  expect(card()).not.toHaveTextContent('covered')
})

it('says nothing on the card when the money was found from the pot itself, keeping the toast', () => {
  render(live(household()))
  fireEvent.click(document.querySelector<HTMLElement>('li[data-pot="bills"] button')!)
  fireEvent.click(within(sheet()).getByRole('button', { name: 'Find £45.00 for Bills' }))
  send(/^House/)
  expect(card()).not.toHaveTextContent('covered')
  expect(screen.getByText('£45.00 moved to Bills')).toBeInTheDocument()
})

it('leads with a pot the move made short, keeping Undo in a toast', () => {
  const initial = household()
  // House holds £100 and owes £80 on the 22nd, so taking £45 leaves it short.
  initial.budget.snapshots['2026-11']!.items.push({ id: 'water', name: 'Water', categoryId: 'c', funding: 'equal', frequency: 'monthly', entryAmountPence: 8000, amountPence: 8000, destination: { kind: 'pot', potId: 'house' }, bill: { paidBy: 'direct-debit', day: 22 } })
  render(live(initial))
  cardFind()
  send(/^House/)
  expect(heading()).toHaveTextContent('House is £25 short')
  expect(screen.getByText('£45.00 moved to Bills')).toHaveClass('toast')
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
  expect(heading()).toHaveTextContent('Bills is £45 short')
  expect(saved.card!.potMoves).toBeUndefined()
})

it('keeps every move sent before Start again', () => {
  render(live(household()))
  cardFind()
  const every = () => { for (const source of [/^Joint/, /^House/, /^Car/]) send(source, '1.00') }
  every()
  fireEvent.click(within(sheet()).getByRole('button', { name: 'Start again' }))
  // Only what's left of the £45: the £3 already sent isn't asked for again.
  expect(within(sheet()).getByRole('group', { name: 'Where do you want to take £42.00 from?' })).toBeInTheDocument()
  every()
  expect(saved.card!.potMoves!.map(move => move.pence)).toEqual([100, 100, 100, 100, 100, 100])
  expect(spare()).toBe(38100)
})

it('says nothing about a pot that has gone', () => {
  render(live(household()))
  cardFind()
  send(/^House/)
  act(() => change(current => ({ ...current, budget: { ...current.budget, pots: current.budget.pots.filter(pot => pot.id !== 'bills') } })))
  expect(card()).not.toHaveTextContent('covered')
})
