// @vitest-environment jsdom
import { useState } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { newBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import type { HomeLead } from '../domain/homeFocus'
import { monthPaydayPlans } from '../domain/monthStages'
import { paydaySteps } from '../domain/transferTicks'
import { saveUsualCover } from '../domain/usualCover'
import { Home } from './Home'
import { HomeNext } from './HomeNext'

const TODAY = '2026-12-18'
const at = '2026-12-18T08:00:00.000Z'

/** Whether the device asks for reduced motion. */
let reduced = false
beforeEach(() => {
  reduced = false
  vi.useFakeTimers()
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce') && reduced, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
  Element.prototype.animate = vi.fn(() => ({ finished: Promise.resolve(), cancel: () => {} }) as unknown as Animation)
})
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); delete (Element.prototype as Partial<Element>).animate; window.localStorage.clear() })

/** Bills is £45 short with House as its usual cover, and nothing else needs doing. */
function household(): BudgetDocument {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  document.workflow.setupComplete = true
  document.budget.accounts = [{ id: 'joint', name: 'Joint', provider: 'Monzo', ownerPersonIds: ['ada', 'ben'] }]
  document.budget.categories = [{ id: 'c', name: 'Home' }]
  document.budget.pots = ['Bills', 'House', 'Car'].map(name => ({ id: name.toLowerCase(), name, accountId: 'joint' }))
  // Enough to fit the plan, and not a salary, so Home asks nothing about pay.
  document.budget.incomeSources = ['ada', 'ben'].map(personId => ({ id: personId, personId, name: 'Freelance', type: 'additional' as const, baseAmountPence: 100000, changes: {} }))
  document.budget.snapshots = { '2026-11': { items: [{ id: 'rent', name: 'Rent', categoryId: 'c', funding: 'equal', frequency: 'monthly', entryAmountPence: 42000, amountPence: 42000, destination: { kind: 'pot', potId: 'bills' }, bill: { paidBy: 'direct-debit', day: 20 } }] } }
  document.card = { cards: [], transactions: [], rules: [], statements: {}, months: {}, imports: [], pots: Object.fromEntries(document.budget.pots.map(pot => [pot.id, { kind: 'carries-over' as const, checkedBalance: { pence: pot.id === 'bills' ? 37500 : 10000, at } }])),
    potMoves: [{ id: 'earlier', at, from: { kind: 'pot', potId: 'car' }, to: { kind: 'pot', potId: 'house' }, pence: 100 }] }
  // Both months' moves were made before today.
  document.ticks = Object.fromEntries(['2026-12', '2027-01'].map(month => [month, Object.fromEntries(paydaySteps(monthPaydayPlans(document, month).plans).map(step => [step.key, { amountPence: step.amountPence, at: '2026-12-01T09:00:00.000Z' }]))]))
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

it.each([['during the hold', 1000], ['during the fold', 2100]])('stays when something arrives %s, and holds afresh once that goes', (_, ms) => {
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
  // One toast for each find.
  expect(toast()).toBeNull()
  pass(1999)
  expect(doneCard()).not.toHaveClass('is-clearing')
  pass(601)
  calm()
})

it('takes the toast with it when the card’s own Undo is pressed', () => {
  live(household())
  cover()
  act(() => change(toDo))
  fireEvent.click(cardUndo()!)
  shortAgain()
  expect(toast()).toBeNull()
})

it('says it once when another pot goes short during the hold', () => {
  live(household())
  cover()
  pass(7000)
  act(() => change(checked('bills', 37000)))
  expect(heading()).toHaveTextContent('Bills is £5 short')
  pass(1000)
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

it('keeps focus on the region when the card’s focused Undo goes', () => {
  live(toDo(household()))
  cover()
  act(() => cardUndo()!.focus())
  act(() => change(noToDo))
  expect(region()).toHaveFocus()
})

it.each<[string, HomeLead]>([
  ['Your moves are done', { kind: 'moves', month: '2026-12', left: { count: 0, pence: 0, check: 0 } as Extract<HomeLead, { kind: 'moves' }>['left'] }],
  ['January is funded', { kind: 'funded', month: '2027-01', fact: '' }],
])('never clears “%s”', (title, lead) => {
  const none = () => {}
  render(<HomeNext lead={lead} side="Yours" household={false} person="ada" today={TODAY} nameOf={id => id} cardName={undefined}
    onOpen={none} onOpenPot={none} onCheck={none} onPlan={none} onFind={none} onSamePrice={none} onTransfers={none} onPayIn={none} onPayNotYet={none}/>)
  pass(20000)
  expect(heading()).toHaveTextContent(title)
  expect(doneCard()).not.toHaveClass('is-clearing')
})
