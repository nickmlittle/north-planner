// @vitest-environment jsdom
import { useState } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { newBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { monthPaydayPlans } from '../domain/monthStages'
import { paydaySteps } from '../domain/transferTicks'
import { saveUsualCover } from '../domain/usualCover'
import { Home } from './Home'
import { itemsIn, plannedMonths, setMonth, setMonths } from '../test/months'

const TODAY = '2026-12-18'
const at = '2026-12-18T08:00:00.000Z', before = '2026-12-01T09:00:00.000Z'

/** Whether the device asks for reduced motion. */
let reduced = false
beforeEach(() => {
  reduced = false
  vi.useFakeTimers()
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce') && reduced, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
  Element.prototype.animate = vi.fn(() => ({ finished: Promise.resolve(), cancel: () => {} }) as unknown as Animation)
})
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); delete (Element.prototype as Partial<Element>).animate; window.localStorage.clear() })

/** The months' moves, made at these times; a step can be left out. */
const ticked = (document: BudgetDocument, times: Record<string, string>, only: (key: string) => boolean = () => true): BudgetDocument => ({ ...document, ticks: { ...document.ticks, ...Object.fromEntries(Object.entries(times).map(([month, at]) => [month,
  Object.fromEntries(paydaySteps(monthPaydayPlans(document, month).plans).filter(step => only(step.key)).map(step => [step.key, { amountPence: step.amountPence, at }]))])) } })

/** Bills is £45 short with House as its usual cover, and nothing else needs doing but a renewal, if asked for. */
function household(renewal = false): BudgetDocument {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  document.workflow.setupComplete = true
  document.budget.accounts = [{ id: 'joint', name: 'Joint', provider: 'Monzo', ownerPersonIds: ['ada', 'ben'] }]
  document.budget.categories = [{ id: 'c', name: 'Home' }]
  document.budget.pots = ['Bills', 'House', 'Car'].map(name => ({ id: name.toLowerCase(), name, accountId: 'joint' }))
  // Enough to fit the plan, and not a salary, so Home asks nothing about pay.
  document.budget.incomeSources = ['ada', 'ben'].map(personId => ({ id: personId, personId, name: 'Freelance', type: 'additional' as const, baseAmountPence: 100000, changes: {} }))
  setMonths(document.budget, { '2026-11': [{ id: 'rent', name: 'Rent', categoryId: 'c', funding: 'equal', frequency: 'monthly', entryAmountPence: 42000, amountPence: 42000, destination: { kind: 'pot', potId: 'bills' }, bill: { paidBy: 'direct-debit', day: 20 } },
    ...renewal ? [{ id: 'insurance', name: 'Insurance', categoryId: 'c', funding: 'equal' as const, frequency: 'annually' as const, entryAmountPence: 6000, amountPence: 500, destination: { kind: 'pot' as const, potId: 'car' }, bill: { paidBy: 'direct-debit' as const, day: 21, month: 12 } }] : []] })
  document.card = { cards: [], transactions: [], rules: [], statements: {}, months: {}, imports: [], pots: Object.fromEntries(document.budget.pots.map(pot => [pot.id, { kind: 'carries-over' as const, checkedBalance: { pence: pot.id === 'bills' ? 37500 : 10000, at } }])),
    potMoves: [{ id: 'earlier', at, from: { kind: 'pot', potId: 'car' }, to: { kind: 'pot', potId: 'house' }, pence: 100 }] }
  // Both months' moves were made before today.
  document.ticks = ticked(document, { '2026-12': before, '2027-01': before }).ticks
  return saveUsualCover(document, 'bills', { kind: 'pot', potId: 'house' })
}
/** A pot's checked balance. Without one Home asks for it, when nothing presses more. */
const checked = (potId: string, pence?: number) => (document: BudgetDocument): BudgetDocument => ({ ...document, card: { ...document.card!, pots: { ...document.card!.pots, [potId]: { kind: 'carries-over', ...pence === undefined ? {} : { checkedBalance: { pence, at } } } } } })
const toDo = checked('car'), noToDo = checked('car', 10000)

let saved: BudgetDocument
let change: (next: (current: BudgetDocument) => BudgetDocument) => void
function Live({ initial, onChange }: { initial: BudgetDocument; onChange: (document: BudgetDocument, set: typeof change) => void }) {
  const [document, setDocument] = useState(initial)
  onChange(document, setDocument)
  return <Home document={document} setDocument={setDocument} today={TODAY} onOpen={() => {}}/>
}
const live = (initial: BudgetDocument) => render(<Live initial={initial} onChange={(next, set) => { saved = next; change = set }}/>)

const pass = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })
const region = () => screen.getByRole('region', { name: 'Next' })
const heading = () => within(region()).getByRole('heading', { level: 2 })
const doneCard = () => region().querySelector<HTMLElement>('.home-next--done')
const cardUndo = () => within(region()).queryByRole('button', { name: 'Undo' })
const toast = () => screen.queryByText('£45.00 moved to Bills')
const toastUndo = () => within(toast()!).getByRole('button', { name: 'Undo' })
/** Cover Bills from the card's Find. */
const cover = () => {
  fireEvent.click(within(region()).getByRole('button', { name: 'Find £45' }))
  pass(500)
  fireEvent.click(screen.getByRole('button', { name: 'I’ve moved £45' }))
  expect(heading()).toHaveTextContent('Bills is covered')
}
const folded = (propertyName = 'max-height') => fireEvent.transitionEnd(doneCard()!, { propertyName })
const calm = () => {
  expect(doneCard()).toBeNull()
  expect(region()).toHaveTextContent(/^Nothing needs you todayBills is covered$/)
}
const shortAgain = () => {
  expect(heading()).toHaveTextContent('Bills is £45 short')
  expect(saved.card!.potMoves!.map(move => move.id)).toEqual(['earlier'])
}

it('holds for two seconds with its Undo in a toast, then folds away', () => {
  live(household())
  cover()
  expect(cardUndo()).toBeNull()
  expect(toastUndo()).toBeInTheDocument()
  pass(1999)
  expect(doneCard()).not.toHaveClass('is-clearing')
  expect(region()).not.toHaveTextContent('Nothing needs you today')
  pass(1)
  expect(doneCard()).toHaveClass('is-clearing')
  folded('opacity')
  expect(doneCard()).toHaveClass('is-clearing')
  folded()
  calm()
  pass(10000)
  calm()
})

it('finishes the fold itself when the browser never says it ended', () => {
  live(household())
  cover()
  pass(2000)
  pass(599)
  expect(doneCard()).toHaveClass('is-clearing')
  pass(1)
  calm()
})

it('goes straight to the calm line with reduced motion', () => {
  reduced = true
  live(household())
  cover()
  pass(1999)
  expect(doneCard()).toBeInTheDocument()
  pass(1)
  calm()
})

it.each([['before the fold', 500], ['during it', 2100], ['after it', 3000]])('Undo in the toast %s brings the short card back', (_, ms) => {
  live(household())
  cover()
  pass(ms)
  fireEvent.click(toastUndo())
  shortAgain()
  pass(5000)
  shortAgain()
  expect(toast()).toBeNull()
})

it('stays, with its Undo and no toast, while something else would lead', () => {
  live(toDo(household()))
  cover()
  expect(toast()).toBeNull()
  pass(12000)
  expect(heading()).toHaveTextContent('Bills is covered')
  expect(doneCard()).not.toHaveClass('is-clearing')
  fireEvent.click(cardUndo()!)
  shortAgain()
})

it.each([['during the hold', 1000], ['during the fold', 2100]])('stays for good when something arrives %s, even once that goes', (_, ms) => {
  live(household())
  cover()
  pass(ms)
  act(() => change(toDo))
  expect(cardUndo()).toBeInTheDocument()
  expect(doneCard()).not.toHaveClass('is-clearing')
  expect(doneCard()!.style.maxHeight).toBe('')
  expect(toast()).toBeInTheDocument()
  pass(10000)
  expect(heading()).toHaveTextContent('Bills is covered')
  expect(toast()).toBeNull()
  act(() => change(noToDo))
  pass(10000)
  expect(toast()).toBeNull()
  expect(doneCard()).not.toHaveClass('is-clearing')
  fireEvent.click(cardUndo()!)
  shortAgain()
})

it('leaves the last to-do its own toast and Undo, and stays with its own', () => {
  live(household(true))
  cover()
  expect(toast()).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: /^Same price/ }))
  expect(screen.getByText('Insurance: same price')).toHaveClass('toast')
  expect(toast()).toBeNull()
  pass(5000)
  expect(doneCard()).not.toHaveClass('is-clearing')
  fireEvent.click(within(screen.getByText('Insurance: same price')).getByRole('button', { name: 'Undo' }))
  expect(saved.bills?.renewals?.insurance).toBeUndefined()
  expect(heading()).toHaveTextContent('Bills is covered')
  fireEvent.click(cardUndo()!)
  shortAgain()
})

it('takes the toast with it when the card’s own Undo is pressed', () => {
  live(household())
  cover()
  act(() => change(toDo))
  fireEvent.click(cardUndo()!)
  shortAgain()
  expect(toast()).toBeNull()
})

it('leaves another toast alone when the card’s own Undo is pressed', () => {
  live(household(true))
  cover()
  fireEvent.click(screen.getByRole('button', { name: /^Same price/ }))
  fireEvent.click(cardUndo()!)
  shortAgain()
  expect(screen.getByText('Insurance: same price')).toBeInTheDocument()
  cleanup()

  live(household())
  cover()
  act(() => change(document => ({ ...toDo(document), budget: household(true).budget })))
  expect(toast()).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: /^Same price/ }))
  fireEvent.click(cardUndo()!)
  shortAgain()
  expect(screen.getByText('Insurance: same price')).toBeInTheDocument()
})

it('doesn’t come back when its pot goes short again and is paid up by someone else', () => {
  for (const start of [household(), toDo(household())]) {
    live(start)
    cover()
    act(() => change(checked('bills', 37000)))
    expect(heading()).toHaveTextContent('Bills is £5 short')
    act(() => change(checked('bills', 37500)))
    expect(doneCard()).toBeNull()
    expect(region()).not.toHaveTextContent('Bills is covered')
    cleanup()
  }
})

it('keeps a later find’s card when an earlier one’s Undo is pressed in its toast', () => {
  live(household())
  cover()
  // House now owes £80, so what it gave leaves it £25 short; a renewal is left after that.
  act(() => change(document => {
    const budget = household(true).budget
    setMonth(budget, '2026-11', [...itemsIn(budget, '2026-11'), { id: 'water', name: 'Water', categoryId: 'c', funding: 'equal', frequency: 'monthly', entryAmountPence: 8000, amountPence: 8000, destination: { kind: 'pot', potId: 'house' }, bill: { paidBy: 'direct-debit', day: 22 } }])
    return ticked({ ...document, budget }, { '2026-12': before, '2027-01': before })
  }))
  fireEvent.click(within(region()).getByRole('button', { name: 'Find £25' }))
  pass(500)
  fireEvent.click(screen.getByRole('radio', { name: /^Car/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Take it from here' }))
  fireEvent.click(screen.getByRole('button', { name: 'Sent it' }))
  expect(heading()).toHaveTextContent('House is covered')
  // Someone else has since topped Bills up and removed the first find's move, so its Undo changes nothing.
  const [, first, second] = saved.card!.potMoves!
  act(() => change(document => { const next = checked('bills', 42000)(document); return { ...next, card: { ...next.card!, potMoves: next.card!.potMoves!.filter(move => move.id !== first!.id) } } }))
  fireEvent.click(toastUndo())
  expect(heading()).toHaveTextContent('House is covered')
  fireEvent.click(cardUndo()!)
  expect(saved.card!.potMoves!.map(move => move.id)).not.toContain(second!.id)
})

/** House owes more than it holds. */
const houseShort = (document: BudgetDocument) => ticked({ ...document, budget: { ...document.budget, ...plannedMonths({ '2026-11': [...itemsIn(document.budget, '2026-11'),
  { id: 'water', name: 'Water', categoryId: 'c', funding: 'equal', frequency: 'monthly', entryAmountPence: 8000, amountPence: 8000, destination: { kind: 'pot', potId: 'house' }, bill: { paidBy: 'direct-debit', day: 22 } }] }) } }, { '2026-12': before, '2027-01': before })
/** Ada's January moves are made today and nobody else's are, so her moves lead. */
const movesLead = (document: BudgetDocument) => ticked(document, { '2027-01': at }, key => key.startsWith('ada:'))

it.each<[string, typeof toDo, string]>([
  ['another pot goes short', houseShort, 'House is £25 short'],
  ['its own pot goes short again', checked('bills', 37000), 'Bills is £5 short'],
  ['payday moves lead', movesLead, 'Your moves are done'],
])('leaves its Undo in a toast when %s, one at a time', (_, takeOver, title) => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  // Its first toast is still up: that one finishes in its own time.
  live(household())
  cover()
  pass(1000)
  act(() => change(takeOver))
  expect(heading()).toHaveTextContent(title)
  pass(6900)
  expect(screen.getAllByText('£45.00 moved to Bills')).toHaveLength(1)
  pass(200)
  expect(toast()).toBeNull()
  cleanup()

  // It stood with its own Undo after that toast had gone.
  live(household())
  cover()
  act(() => change(toDo))
  pass(9000)
  expect(toast()).toBeNull()
  act(() => change(takeOver))
  expect(heading()).toHaveTextContent(title)
  fireEvent.click(toastUndo())
  expect(saved.card!.potMoves!.map(move => move.id)).toEqual(['earlier'])
  cleanup()

  // It had already cleared, and its Undo with it.
  live(household())
  cover()
  pass(2600)
  pass(9000)
  act(() => change(takeOver))
  expect(heading()).toHaveTextContent(title)
  expect(toast()).toBeNull()
})

it.each<[string, (document: BudgetDocument) => BudgetDocument, string, string, string]>([
  ['its own pot', document => document, 'Bills', 'Rent', 'Bills is £80 short'],
  ['another pot', document => checked('house', 20000)(houseShort(document)), 'House', 'Water', 'House is £345 short'],
])('leaves the press that makes %s short its own toast and Undo', (_, start, pot, bill, title) => {
  live(toDo(start(household())))
  cover()
  const press = (name: string) => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name }))
  fireEvent.click(document.querySelector<HTMLElement>(`li[data-pot="${pot.toLowerCase()}"] button`)!)
  press(`Mark ${bill} as paid`)
  fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '500' } })
  fireEvent.click(screen.getByRole('radio', { name: 'No, take it off now' }))
  press('Mark as paid')
  expect(heading()).toHaveTextContent(title)
  expect(toast()).toBeNull()
  fireEvent.click(within(screen.getByText(`${bill} marked paid`)).getByRole('button', { name: 'Undo' }))
  expect(heading()).not.toHaveTextContent(title)
  expect(toast()).toBeNull()
})

it('drops the note for good once something leads, or its moves go', () => {
  for (const [away, back] of [[toDo, noToDo], [checked('bills', 1000), checked('bills', 37500)]] as const) {
    live(household())
    cover()
    pass(2600)
    calm()
    act(() => change(away))
    expect(region()).not.toHaveTextContent('Bills is covered')
    act(() => change(back))
    expect(region()).toHaveTextContent('Nothing needs you today')
    expect(region()).not.toHaveTextContent('Bills is covered')
    cleanup()
  }
})

it('says only that nothing needs you once you leave Home and come back', () => {
  const view = live(household())
  cover()
  pass(2600)
  view.unmount()
  live(saved)
  expect(region()).toHaveTextContent('Nothing needs you today')
  expect(region()).not.toHaveTextContent('Bills is covered')
})

it('keeps focus on the card’s region, and leaves it alone anywhere else', () => {
  live(household())
  cover()
  expect(region()).toHaveFocus()
  pass(2600)
  calm()
  expect(region()).toHaveFocus()
  cleanup()

  live(household())
  cover()
  const undo = toastUndo()
  act(() => undo.focus())
  pass(2600)
  calm()
  expect(undo).toHaveFocus()
})

it('never clears “Your moves are done” or “January is funded”', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  live(household())
  cover()
  pass(1000)
  // January's last move is made: the covered card stays, and what's behind it does too.
  act(() => change(document => ticked(document, { '2027-01': at })))
  pass(20000)
  expect(heading()).toHaveTextContent('Bills is covered')
  expect(doneCard()).not.toHaveClass('is-clearing')
  fireEvent.click(cardUndo()!)
  expect(heading()).toHaveTextContent('January is funded')
  pass(20000)
  expect(heading()).toHaveTextContent('January is funded')
  expect(doneCard()).not.toHaveClass('is-clearing')
  cleanup()

  live(household())
  cover()
  pass(1000)
  act(() => change(document => ticked(document, { '2027-01': at }, key => key.startsWith('ada:'))))
  expect(heading()).toHaveTextContent('Your moves are done')
  pass(20000)
  expect(heading()).toHaveTextContent('Your moves are done')
  expect(doneCard()).not.toHaveClass('is-clearing')
})
