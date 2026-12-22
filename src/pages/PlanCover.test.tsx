// @vitest-environment jsdom
/** Adding an item that its pot can't pay for this month: Plan offers to cover it, in the same sheet. */
import { useEffect, useState } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { newBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { updateBudgetAtMonth, type BudgetDestination, type BudgetItem } from '../domain/monthlyBudget'
import { recordPotMove } from '../domain/topUp'
import { saveUsualCover } from '../domain/usualCover'
import { itemsIn } from '../test/months'
import { PlanScreen } from './PlanScreen'
import { desktop } from './PlanScreen.testkit'

beforeEach(() => { vi.useFakeTimers({ toFake: ['performance'] }) })
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); window.localStorage.clear() })
/** Past the guard against a double tap. */
const settle = () => vi.advanceTimersByTime(500)
const TODAY = '2026-12-08', at = '2026-12-08T08:00:00.000Z'
const pot = (potId: string): BudgetDestination => ({ kind: 'pot', potId })

/** Subscriptions holds nothing spare; House has £100 and Car £5. `subs` null: never checked. */
function household({ subs = 0, usual }: { subs?: number | null; usual?: string } = {}): BudgetDocument {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  const film: BudgetItem = { id: 'film', name: 'Film club', categoryId: 'c', funding: 'equal', frequency: 'monthly', entryAmountPence: 299, amountPence: 299, destination: pot('subs') }
  document.budget = updateBudgetAtMonth({ ...document.budget, categories: [{ id: 'c', name: 'Subscriptions' }],
    accounts: [{ id: 'joint', name: 'Joint', provider: 'Monzo', ownerPersonIds: ['ada', 'ben'] }],
    pots: [{ id: 'subs', name: 'Subscriptions', accountId: 'joint' }, { id: 'house', name: 'House', accountId: 'joint' }, { id: 'car', name: 'Car', accountId: 'joint' }] }, '2026-10', () => [film])
  const checked = (pence: number) => ({ kind: 'carries-over' as const, checkedBalance: { pence, at } })
  document.card = { cards: [], transactions: [], rules: [], statements: {}, months: {}, imports: [], pots: { subs: subs === null ? { kind: 'carries-over' } : checked(subs), house: checked(10000), car: checked(500) } }
  return usual ? saveUsualCover(document, 'subs', pot(usual)) : document
}
let saved: BudgetDocument
/** Someone else's save arriving. */
let arrives: (change: (document: BudgetDocument) => BudgetDocument) => void
function Live({ initial }: { initial: BudgetDocument }) {
  const [document, setDocument] = useState(initial)
  useEffect(() => { arrives = change => act(() => setDocument(current => saved = change(current))) }, [])
  return <PlanScreen document={document} setDocument={next => setDocument(current => saved = typeof next === 'function' ? next(current) : next)} today={TODAY} onMonthChange={() => {}}/>
}
function add(initial: BudgetDocument, { date, price = '7.99' }: { date?: string; price?: string } = {}) {
  saved = initial
  render(<Live initial={initial}/>)
  fireEvent.change(screen.getByLabelText('Find or add an item'), { target: { value: 'Now TV' } })
  fireEvent.click(screen.getByRole('button', { name: 'Add “Now TV”' }))
  const form = within(screen.getByRole('dialog'))
  fireEvent.change(form.getByLabelText('Price'), { target: { value: price } })
  if (date) fireEvent.change(form.getByLabelText('First payment'), { target: { value: date } })
  fireEvent.click(form.getByRole('button', { name: 'Add item' }))
}
const step = () => screen.getByRole('dialog', { name: 'Move £7.99 to Subscriptions' })
const press = (name: string) => fireEvent.click(within(step()).getByRole('button', { name }))
const moves = () => saved.card!.potMoves?.map(move => [move.from, move.to, move.pence])
const added = () => itemsIn(saved.budget, '2026-12').some(item => item.name === 'Now TV')
const onItem = () => expect(screen.getByRole('button', { name: 'Now TV' })).toHaveFocus()

it('suggests the usual cover, and Change opens one select', () => {
  add(household({ usual: 'house' }))
  expect(step()).toHaveTextContent('Now TV is in your plan. Subscriptions needs £7.99 more this month.')
  expect(step().querySelector('.guess')).toHaveTextContent('From House£100.00 there · your usual coverChange')
  expect(within(step()).getByRole('group', { name: 'Move £7.99 to Subscriptions' })).toHaveFocus()
  expect(within(step()).queryByRole('combobox')).toBeNull()
  press('Change')
  const select = within(step()).getByLabelText('Take it from')
  expect(select).toHaveFocus()
  expect(select).toHaveValue('pot:house')
  expect(within(select).getAllByRole('option').map(option => option.textContent)).toEqual(['Joint', 'House · £100.00 there', 'Car · £5.00 there'])
  expect(added()).toBe(true)
})

it('with none, asks with the select and nothing chosen', () => {
  add(household())
  const select = within(step()).getByLabelText('Take it from')
  expect(select).toHaveValue('')
  const moved = within(step()).getByRole('button', { name: 'I’ve moved £7.99' })
  expect(moved).toBeDisabled()
  fireEvent.change(select, { target: { value: 'pot:house' } })
  settle()
  fireEvent.click(moved)
  expect(moves()).toEqual([[pot('house'), pot('subs'), 799]])
})

it('says may be short when the balance isn’t known', () => {
  add(household({ subs: null, usual: 'house' }))
  expect(step()).toHaveTextContent('Now TV is in your plan. Subscriptions may be short this month.')
  settle()
  press('I’ve moved £7.99')
  expect(screen.getByText('£7.99 moved to Subscriptions from House')).toBeInTheDocument()
})

it('a source that holds too little opens the picker that can lower the amount', () => {
  add(household())
  fireEvent.change(within(step()).getByLabelText('Take it from'), { target: { value: 'pot:car' } })
  const picker = within(step()).getByRole('group', { name: 'Where do you want to take £7.99 from?' })
  expect(within(picker).getByRole('radio', { name: /^Car/ })).toBeChecked()
  // Another choice there doesn't take the picker away.
  fireEvent.click(within(picker).getByRole('radio', { name: /^House/ }))
  fireEvent.click(within(picker).getByRole('radio', { name: /^Car/ }))
  fireEvent.change(within(step()).getByLabelText('Amount'), { target: { value: '5.00' } })
  press('Take it from here')
  press('Sent it')
  expect(moves()).toEqual([[pot('car'), pot('subs'), 500]])
  expect(step()).toHaveTextContent('£2.99 still to find')
  fireEvent.click(within(step()).getByRole('radio', { name: /^House/ }))
  press('Take it from here')
  fireEvent.click(within(step()).getAllByRole('button', { name: 'Sent it' }).at(-1)!)
  expect(moves()).toHaveLength(2)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByText('Subscriptions is covered: £7.99 from Car and House')).toBeInTheDocument()
})

it('leaving with some of it moved says so, and Undo takes that back', () => {
  add(household())
  fireEvent.change(within(step()).getByLabelText('Take it from'), { target: { value: 'pot:car' } })
  fireEvent.change(within(step()).getByLabelText('Amount'), { target: { value: '5.00' } })
  press('Take it from here')
  press('Sent it')
  settle()
  press('Not now')
  expect(screen.getByText('£5 moved to Subscriptions from Car')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
  expect(moves()).toBeUndefined()
})

it('I’ve moved saves one move, even pressed twice, with Undo', () => {
  add(household({ usual: 'house' }))
  const button = within(step()).getByRole('button', { name: 'I’ve moved £7.99' })
  // Still the double tap on Add item.
  fireEvent.click(button)
  expect(moves()).toBeUndefined()
  settle()
  fireEvent.click(button)
  fireEvent.click(button)
  expect(moves()).toEqual([[pot('house'), pot('subs'), 799]])
  expect(screen.queryByRole('dialog')).toBeNull()
  onItem()
  expect(screen.getByText('Subscriptions is covered: £7.99 from House')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
  expect(moves()).toBeUndefined()
  expect(added()).toBe(true)
})

it.each(['Not now', 'Close'])('%s saves no move and keeps the item', name => {
  add(household({ usual: 'house' }))
  settle()
  press(name)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(moves()).toBeUndefined()
  expect(added()).toBe(true)
  expect(screen.getByText('Now TV added')).toBeInTheDocument()
  onItem()
})

it('no step when the pot has enough, or the first payment is in a later month', () => {
  for (const [initial, options] of [[household({ subs: 5000 }), {}], [household(), { date: '2027-01-08' }]] as const) {
    add(initial, options)
    expect(screen.queryByRole('dialog')).toBeNull()
    onItem()
    cleanup()
  }
})

const benMoves = (pence: number) => arrives(document => recordPotMove(document, { id: 'find:ben', from: pot('car'), to: pot('subs'), pence }, new Date(at)))

it('asks only for what’s left when someone else moves some of it', () => {
  add(household({ usual: 'house' }))
  settle()
  benMoves(300)
  const left = screen.getByRole('dialog', { name: 'Move £4.99 to Subscriptions' })
  expect(left).toHaveTextContent('Subscriptions needs £4.99 more this month.')
  settle()
  fireEvent.click(within(left).getByRole('button', { name: 'I’ve moved £4.99' }))
  expect(moves()).toEqual([[pot('car'), pot('subs'), 300], [pot('house'), pot('subs'), 499]])
  expect(screen.getByText('Subscriptions is covered: £4.99 from House')).toBeInTheDocument()
})

it('closes once someone else has covered it, and says so', () => {
  add(household({ usual: 'house' }))
  settle()
  benMoves(799)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(moves()).toHaveLength(1)
  expect(screen.getByText('Now TV added. Subscriptions is already covered.')).toBeInTheDocument()
  onItem()
})

it('keeps an amount already taken from a source, whoever covers it meanwhile', () => {
  add(household())
  fireEvent.change(within(step()).getByLabelText('Take it from'), { target: { value: 'pot:car' } })
  press('Take it from here')
  benMoves(799)
  press('Sent it')
  expect(moves()).toEqual([[pot('car'), pot('subs'), 799], [pot('car'), pot('subs'), 799]])
})

it('keeps the source it showed when someone changes the usual cover', () => {
  add(household({ usual: 'house' }))
  settle()
  arrives(document => saveUsualCover(document, 'subs', { kind: 'account', accountId: 'joint' }))
  expect(step().querySelector('.guess')).toHaveTextContent('From House')
  settle()
  press('I’ve moved £7.99')
  expect(moves()).toEqual([[pot('house'), pot('subs'), 799]])
})

it('gives way beside the list to the next thing pressed', () => {
  desktop()
  add(household({ usual: 'house' }))
  settle()
  fireEvent.click(screen.getAllByRole('button', { name: 'Add item' })[0]!)
  expect(screen.getByRole('dialog', { name: 'Add item' })).toBeInTheDocument()
  expect(screen.getByText('Now TV added')).toBeInTheDocument()
  expect(added()).toBe(true)
})

it('takes the focus to the picker when that replaces the select', () => {
  add(household())
  const select = within(step()).getByLabelText('Take it from')
  select.focus()
  fireEvent.change(select, { target: { value: 'pot:car' } })
  expect(within(step()).getByRole('group', { name: 'Move £7.99 to Subscriptions' })).toHaveFocus()
})
