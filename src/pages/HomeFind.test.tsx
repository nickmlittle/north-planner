// @vitest-environment jsdom
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { newBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import type { BudgetDestination } from '../domain/monthlyBudget'
import { potBalance } from '../domain/potBalances'
import { saveUsualCover, usualCover } from '../domain/usualCover'
import { Home } from './Home'
import { itemsIn, setMonth, setMonths } from '../test/months'

beforeEach(() => { vi.useFakeTimers({ toFake: ['performance'] }) })
afterEach(() => { cleanup(); vi.useRealTimers(); window.localStorage.clear() })
/** Past the guard against a double tap. */
const settle = () => vi.advanceTimersByTime(500)
const TODAY = '2026-12-18'
const at = '2026-12-18T08:00:00.000Z'

/** Bills is £45 short for insurance on the 20th; House and Car have money, and Jar has £1. */
function household(): BudgetDocument {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  document.workflow.setupComplete = true
  document.budget.accounts = [{ id: 'joint', name: 'Joint', provider: 'Monzo', ownerPersonIds: ['ada', 'ben'] }]
  document.budget.categories = [{ id: 'c', name: 'Home' }]
  document.budget.pots = ['Bills', 'House', 'Car', 'Jar'].map(name => ({ id: name.toLowerCase(), name, accountId: 'joint' }))
  setMonths(document.budget, { '2026-11': [{ id: 'insurance', name: 'Car insurance', categoryId: 'c', funding: 'equal', frequency: 'annually', entryAmountPence: 42000, amountPence: 3500, destination: { kind: 'pot', potId: 'bills' }, bill: { paidBy: 'direct-debit', day: 20, month: 12 } }] })
  document.card = { cards: [], transactions: [], rules: [], statements: {}, months: {}, imports: [], pots: Object.fromEntries(document.budget.pots.map(pot => [pot.id, { kind: 'carries-over' as const, checkedBalance: { pence: pot.id === 'bills' ? 37500 : pot.id === 'jar' ? 100 : 10000, at } }])) }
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
const sheet = () => screen.getByRole('dialog', { name: /^(Find £\S+ for )?Bills$/ })
const cardFind = (label = 'Find £45') => fireEvent.click(within(card()).getByRole('button', { name: label }))
/** Take `amount` (or all that's still to find) from a source, and send it. Less than all of it needs the picker, which a source that holds too little opens. */
const send = (source: RegExp, amount?: string) => {
  const select = within(sheet()).queryByLabelText<HTMLSelectElement>('Take it from')
  if (select && !amount) {
    fireEvent.change(select, { target: { value: within(select).getByRole<HTMLOptionElement>('option', { name: source }).value } })
    settle()
    fireEvent.click(within(sheet()).getByRole('button', { name: /^I’ve moved/ }))
    return
  }
  if (select) fireEvent.change(select, { target: { value: 'pot:jar' } })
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
  settle()
  fireEvent.click(within(sheet()).getByRole('button', { name: 'Cancel' }))
  settle()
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
  setMonth(initial.budget, '2026-11', [...itemsIn(initial.budget, '2026-11'), { id: 'water', name: 'Water', categoryId: 'c', funding: 'equal', frequency: 'monthly', entryAmountPence: 8000, amountPence: 8000, destination: { kind: 'pot', potId: 'house' }, bill: { paidBy: 'direct-debit', day: 22 } }])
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
  const every = () => { for (const source of [/^Joint/, /^House/, /^Car/, /^Jar/]) send(source, '1.00') }
  every()
  fireEvent.click(within(sheet()).getByRole('button', { name: 'Start again' }))
  // Only what's left of the £45: the £4 already sent isn't asked for again.
  expect(within(sheet()).getByRole('group', { name: 'Where do you want to take £41.00 from?' })).toBeInTheDocument()
  every()
  expect(saved.card!.potMoves!.map(move => move.pence)).toEqual([100, 100, 100, 100, 100, 100, 100, 100])
  expect(spare()).toBe(38300)
})

it('says nothing about a pot that has gone', () => {
  render(live(household()))
  cardFind()
  send(/^House/)
  act(() => change(current => ({ ...current, budget: { ...current.budget, pots: current.budget.pots.filter(pot => pot.id !== 'bills') } })))
  expect(card()).not.toHaveTextContent('covered')
})

it('says and undoes all it took when some was sent before Cancel', () => {
  render(live(household()))
  fireEvent.click(document.querySelector<HTMLElement>('li[data-pot="bills"] button')!)
  fireEvent.click(within(sheet()).getByRole('button', { name: 'Find £45.00 for Bills' }))
  send(/^House/, '20.00')
  settle()
  fireEvent.click(within(sheet()).getByRole('button', { name: 'Cancel' }))
  settle()
  fireEvent.click(within(sheet()).getByRole('button', { name: 'Find £25.00 for Bills' }))
  send(/^Car/)
  expect(screen.getByText('£45.00 moved to Bills')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
  expect(saved.card!.potMoves).toBeUndefined()
})

it('says and undoes only its own moves when the pot is found for again in the same panel', () => {
  render(live(household()))
  fireEvent.click(document.querySelector<HTMLElement>('li[data-pot="bills"] button')!)
  fireEvent.click(within(sheet()).getByRole('button', { name: 'Find £45.00 for Bills' }))
  send(/^House/)
  act(() => change(current => ({ ...current, card: { ...current.card!, pots: { ...current.card!.pots, bills: { kind: 'carries-over', checkedBalance: { pence: 36500, at } } } } })))
  settle()
  fireEvent.click(within(sheet()).getByRole('button', { name: /^Find £\d+\.00 for Bills$/ }))
  const left = 42000 - spare()!
  send(/^Car/)
  expect(screen.getByText(`£${left / 100}.00 moved to Bills`)).toBeInTheDocument()
  expect(saved.card!.potMoves).toHaveLength(2)
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
  expect(saved.card!.potMoves!.map(move => [move.from, move.pence])).toEqual([[{ kind: 'pot', potId: 'house' }, 4500]])
})

// ——— A usual cover ———

describe('with a usual cover', () => {
  const pot = (potId: string): BudgetDestination => ({ kind: 'pot', potId })
  const withCover = (cover = pot('house')) => saveUsualCover(household(), 'bills', cover)
  const find = () => screen.getByRole('dialog', { name: 'Find £45 for Bills' })
  const form = () => screen.getByRole('dialog', { name: 'Usual cover for Bills' })
  const press = (name: string, inside = find()) => fireEvent.click(within(inside).getByRole('button', { name }))
  const chosen = () => within(screen.getByRole('dialog')).getAllByRole('radio').filter(radio => (radio as HTMLInputElement).checked)
  const suggested = () => find().querySelector('.guess')?.textContent
  const select = () => within(find()).getByLabelText('Take it from')
  const takeFrom = (value: string) => { if (!within(find()).queryByLabelText('Take it from')) press('Change'); fireEvent.change(select(), { target: { value } }) }
  const picker = () => within(sheet()).getByRole('group', { name: 'Where do you want to take £45.00 from?' })
  const moves = () => saved.card!.potMoves?.map(move => [move.from, move.to, move.pence])

  it('covers the pot in one tap, and only on that tap', () => {
    render(live(withCover()))
    cardFind()
    expect(suggested()).toBe('From House£100.00 there · your usual coverChange')
    expect(within(find()).queryByRole('combobox')).toBeNull()
    expect(within(find()).getByRole('group', { name: 'Find £45 for Bills' })).toHaveFocus()
    settle()
    expect(moves()).toBeUndefined()
    const button = within(find()).getByRole('button', { name: 'I’ve moved £45' })
    fireEvent.click(button)
    fireEvent.click(button)
    expect(moves()).toEqual([[pot('house'), pot('bills'), 4500]])
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(heading()).toHaveTextContent('Bills is covered')
    expect(card()).toHaveTextContent('£45 moved from House')
  })

  it('records nothing on a double tap of the card’s Find', () => {
    render(live(withCover()))
    cardFind()
    press('I’ve moved £45')
    expect(moves()).toBeUndefined()
    expect(find()).toBeInTheDocument()
  })

  it('takes from another source without changing the usual cover', () => {
    render(live(withCover()))
    cardFind()
    takeFrom('pot:car')
    settle()
    press('I’ve moved £45')
    expect(moves()).toEqual([[pot('car'), pot('bills'), 4500]])
    expect(usualCover(saved, 'bills')).toEqual(pot('house'))
  })

  it('says so in a toast from the pot’s own panel, and Undo removes only that move', () => {
    const initial = withCover()
    initial.card!.potMoves = [{ id: 'earlier', at, from: pot('car'), to: pot('house'), pence: 100 }]
    render(live(initial))
    fireEvent.click(document.querySelector<HTMLElement>('li[data-pot="bills"] button')!)
    press('Find £45.00 for Bills', sheet())
    settle()
    press('I’ve moved £45')
    expect(sheet()).toHaveTextContent('Covered')
    expect(screen.getByText('£45.00 moved to Bills')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(saved.card!.potMoves).toEqual(initial.card!.potMoves)
  })

  it('goes back to the pot on Cancel', () => {
    render(live(withCover()))
    cardFind()
    settle()
    press('Cancel')
    expect(sheet()).toHaveTextContent('£45.00 short')
    expect(moves()).toBeUndefined()
  })

  it('gives the picker, with the usual cover first and chosen, when it holds too little', () => {
    const initial = withCover()
    initial.card!.pots.house = { kind: 'carries-over', checkedBalance: { pence: 2000, at } }
    render(live(initial))
    cardFind()
    const first = within(picker()).getAllByRole('radio')[0]!
    expect(first).toHaveAccessibleName(/^House.*Usual cover for Bills$/)
    expect(chosen()).toEqual([first])
    // It can't cover it all, so the amount can be lowered and the rest found elsewhere.
    fireEvent.change(within(sheet()).getByLabelText('Amount'), { target: { value: '20.00' } })
    fireEvent.click(within(sheet()).getByRole('button', { name: 'Take it from here' }))
    expect(sheet()).toHaveTextContent('£25.00 still to find')
    expect(chosen()).toEqual([])
  })

  it.each([['none is set', () => household()], ['it has been deleted', () => withCover(pot('gone'))]])('asks with one select, and nothing chosen, when %s', (_, start) => {
    render(live(start()))
    cardFind()
    expect(select()).toHaveValue('')
    expect(within(select()).getAllByRole('option').map(option => option.textContent)).toEqual(['Choose a pot or account', 'Joint', 'House · £100.00 there', 'Car · £100.00 there', 'Jar · £1.00 there'])
    expect(within(find()).getByRole('button', { name: 'I’ve moved £45' })).toBeDisabled()
    expect(within(find()).queryByRole('button', { name: 'Change the usual cover' })).toBeNull()
  })

  it('changes the usual cover and comes back to Find with it chosen', () => {
    render(live(withCover()))
    cardFind()
    settle()
    press('Change the usual cover')
    expect(within(form()).getByLabelText('Take it from')).toHaveValue('pot:house')
    expect(form()).toContainElement(document.activeElement as HTMLElement)
    fireEvent.change(within(form()).getByLabelText('Take it from'), { target: { value: 'pot:car' } })
    settle()
    press('Save', form())
    expect(usualCover(saved, 'bills')).toEqual(pot('car'))
    expect(suggested()).toBe('From Car£100.00 there · your usual coverChange')
    expect(within(find()).getByRole('group', { name: 'Find £45 for Bills' })).toHaveFocus()
    // A double tap on Save isn't a tap on what took its place.
    press('I’ve moved £45')
    expect(moves()).toBeUndefined()
  })

  it('comes back to the select with no usual cover', () => {
    render(live(withCover()))
    cardFind()
    settle()
    press('Change the usual cover')
    fireEvent.change(within(form()).getByLabelText('Take it from'), { target: { value: '' } })
    settle()
    press('Save', form())
    expect(usualCover(saved, 'bills')).toBeUndefined()
    expect(select()).toHaveValue('')
  })

  it('changes nothing on Cancel, not even the source chosen', () => {
    const initial = withCover()
    render(live(initial))
    cardFind()
    takeFrom('pot:car')
    settle()
    press('Change the usual cover')
    fireEvent.change(within(form()).getByLabelText('Take it from'), { target: { value: 'pot:car' } })
    settle()
    press('Cancel', form())
    expect(saved).toEqual(initial)
    expect(select()).toHaveValue('pot:car')
  })

  it('does one thing on a double tap of the card’s Find, Change, or Save', () => {
    render(live(withCover()))
    cardFind()
    press('Cancel')
    takeFrom('pot:car')
    settle()
    press('Change the usual cover')
    press('Save', form())
    expect(form()).toBeInTheDocument()
    settle()
    press('Cancel', form())
    expect(select()).toHaveValue('pot:car')
    settle()
    press('Change the usual cover')
    settle()
    press('Save', form())
    press('Change the usual cover')
    expect(find()).toBeInTheDocument()
  })

  it('does one thing on a double tap of the pot’s own Find, or of Cancel, in either layout', () => {
    for (const initial of [withCover(), household()]) {
      render(live(initial))
      fireEvent.click(document.querySelector<HTMLElement>('li[data-pot="bills"] button')!)
      press('Find £45.00 for Bills', sheet())
      const open = screen.getByRole('dialog')
      press('Cancel', open)
      expect(within(open).getByRole('button', { name: 'I’ve moved £45' })).toBeInTheDocument()
      settle()
      press('Cancel', open)
      press('Find £45.00 for Bills', sheet())
      expect(within(open).queryByRole('button', { name: 'I’ve moved £45' })).not.toBeInTheDocument()
      cleanup()
    }
  })

  it('keeps Copy, and once copied holds the amount and where it’s from', () => {
    Object.assign(navigator, { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } })
    render(live(withCover()))
    cardFind()
    press('Copy £45')
    act(() => change(current => saveUsualCover({ ...current, card: { ...current.card!, pots: { ...current.card!.pots, house: { kind: 'carries-over', checkedBalance: { pence: 100, at } }, bills: { kind: 'carries-over', checkedBalance: { pence: 41000, at } } } } }, 'bills', pot('car'))))
    expect(select()).toHaveValue('pot:house')
    settle()
    press('I’ve moved £45')
    expect(moves()).toEqual([[pot('house'), pot('bills'), 4500]])
  })

  it('opens the picker for a source that holds too little', () => {
    render(live(withCover()))
    cardFind()
    takeFrom('pot:jar')
    expect(within(picker()).getByRole('radio', { name: /^Jar/ })).toBeChecked()
    expect(within(sheet()).getByLabelText('Amount')).toHaveValue('45.00')
  })

  it('still closes at once', () => {
    render(live(withCover()))
    cardFind()
    press('Close')
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
