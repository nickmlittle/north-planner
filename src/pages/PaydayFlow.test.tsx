// @vitest-environment jsdom
// The Payday flow at the phone layout (jsdom has no matchMedia) unless a test stubs desktop:
// one person's sitting, then the record. Ada and Ben, example figures (the baseline fixture with separate pay accounts).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { useEffect, useState } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { decodeBudgetDocument, newBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { monthPaydayPlans } from '../domain/monthStages'
import { paydaySteps, setStepTick } from '../domain/transferTicks'
import { SharedEditingContext } from '../state/sharedEditing'
import { PaydayFlow } from './PaydayFlow'
import { sharedAs } from './shared.testkit'
import { editEveryMonth, itemsIn, setMonth } from '../test/months'

const writeText = vi.fn(async (text: string) => { void text })
beforeEach(() => { writeText.mockClear(); Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true }) })
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); window.localStorage.clear(); window.sessionStorage.clear() })

const TODAY = '2026-11-30'
/** Household with separate pay accounts: pay lands in each person's own account, and Dining out has a joint Going out pot. */
function household() {
  const document = decodeBudgetDocument(JSON.parse(readFileSync(resolve(__dirname, '../../docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
  document.budget.pots.splice(2, 0, { id: 'going-out', name: 'Going out', accountId: 'joint' })
  editEveryMonth(document.budget, items => { for (const item of items) if (item.name === 'Dining out') item.destination = { kind: 'pot', potId: 'going-out' } })
  for (const source of document.budget.incomeSources) { source.baseAmountPence = source.personId === 'ada' ? 420000 : 350000; source.landsInAccountId = source.personId }
  return document
}
const at = '2026-11-28T09:41:00.000Z'
const ticked = (document: BudgetDocument, ticks: Record<string, number>, by?: string) => ({ ...document, ticks: { '2026-12': Object.fromEntries(Object.entries(ticks).map(([key, amountPence]) => [key, { amountPence, at, ...by ? { by } : {} }])) } })
const ALL = { 'ada:fund:joint': 222322, 'ada:fund:saving': 51898, 'ada:fund:ben': 29464, 'ada:move:ada-spend': 113542, 'ben:fund:joint': 179627, 'ben:fund:saving': 71848, 'ben:move:ben-spend': 124950,
  'household:move:bills': 96558, 'household:move:groceries': 32547, 'household:move:going-out': 25177, 'household:move:holidays': 158636, 'household:move:emergency': 123746 }

function Harness({ initial, month = '2026-12', person, onSave, onOpenTarget = () => {} }: { initial: BudgetDocument; month?: string; person?: string; onSave?: (document: BudgetDocument) => void; onOpenTarget?: (target: unknown) => void }) {
  const [document, setDocument] = useState(initial)
  useEffect(() => onSave?.(document), [document, onSave])
  return <PaydayFlow document={document} setDocument={setDocument} month={month} person={person} onMonthChange={() => {}} onOpenTarget={onOpenTarget} onEditIncome={() => {}} today={TODAY}/>
}
/** One row of the card: "Your pay", "Ben’s pay", "From Monzo Joint". */
const part = (name: string) => screen.getByRole('group', { name })
const moves = (region: HTMLElement) => [...region.querySelectorAll('.step__text')].map(row => row.textContent)
const stepOf = (text: string) => screen.getByText(text).closest('li')!
const button = (text: string, name: string | RegExp) => within(stepOf(text)).getByRole('button', { name })

it('opens on your moves, the next amount copied, then the other person in one line and the joint moves waiting', async () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  render(<Harness initial={household()}/>)
  expect(screen.getByRole('heading', { level: 1, name: 'Payday, December 2026' })).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 2, name: 'Payday for December' })).toBeInTheDocument()
  const mine = part('Your pay')
  expect(mine).toHaveTextContent(/£4,200\.00 in/)
  expect(mine).toHaveTextContent('£3,036.84 to send · £1,163.16 stays in Starling Ada')
  expect(mine).toHaveTextContent('0 of 4 done')
  // The sends first, then the move; a netted send is explained once, on its row.
  expect(moves(mine)).toEqual(['Send £2,223.22 to Monzo Joint', 'Send £518.98 to Monzo Joint Savings', 'Send £294.64 to Ben', 'Move £1,135.42 to Spending'])
  expect(screen.getAllByText('£294.64 = your £810.74 to Ben, less Ben’s £516.10 to you')).toHaveLength(1)
  expect(writeText).toHaveBeenCalledWith('2223.22')
  expect(await within(stepOf('Send £2,223.22 to Monzo Joint')).findByText('Copied')).toBeInTheDocument()
  expect(screen.getAllByText('Copied')).toHaveLength(1)
  // The other person, as one line with nothing to tick; the joint moves wait for both sends to Monzo Joint.
  const ben = part('Ben’s pay')
  expect(ben).toHaveTextContent('0 of 3 moves made')
  expect(within(ben).queryByRole('button')).not.toBeInTheDocument()
  const joint = part('From Monzo Joint')
  expect(joint).toHaveTextContent('Ready once your £2,223.22 and Ben’s £1,796.27 are sent')
  expect(joint.querySelectorAll('.step--early')).toHaveLength(moves(joint).length)
  expect(screen.queryByRole('button', { name: /^See \d+ items? for/ })).not.toBeInTheDocument()
})

it('Copy on any move copies its amount and moves the Copied mark to it', async () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  render(<Harness initial={household()}/>)
  await within(stepOf('Send £2,223.22 to Monzo Joint')).findByText('Copied')
  fireEvent.click(button('Send £518.98 to Monzo Joint Savings', 'Copy £518.98'))
  expect(writeText).toHaveBeenLastCalledWith('518.98')
  expect(await within(stepOf('Send £518.98 to Monzo Joint Savings')).findByText('Copied')).toBeInTheDocument()
  expect(screen.getAllByText('Copied')).toHaveLength(1)
})

it('Sent it ticks the move with who and when, copies the next, and undoes', async () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  let saved: BudgetDocument | undefined
  render(<Harness initial={household()} onSave={document => { saved = document }}/>)
  fireEvent.click(button('Send £2,223.22 to Monzo Joint', 'Sent it'))
  expect(saved!.ticks?.['2026-12']).toEqual({ 'ada:fund:joint': { amountPence: 222322, at: expect.any(String), by: 'ada' } })
  expect(await screen.findByText('Send to Monzo Joint ticked. £518.98 copied for Send to Monzo Joint Savings')).toBeInTheDocument()
  expect(writeText).toHaveBeenLastCalledWith('518.98')
  expect(part('Your pay')).toHaveTextContent('1 of 4 done')
  // The ticked move shows its time.
  expect(within(stepOf('Send £2,223.22 to Monzo Joint')).getByText(/^Sent /)).toBeInTheDocument()
  fireEvent.click(button('Send £2,223.22 to Monzo Joint', 'Undo'))
  expect(saved!.ticks?.['2026-12']).toBeUndefined()
})

it('requires activating Sent it to record the next send', () => {
  vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
  window.localStorage.setItem('north.transferPerson', 'ben')
  let saved: BudgetDocument | undefined
  render(<Harness initial={household()} onSave={document => { saved = document }}/>)
  fireEvent.keyDown(document.body, { key: ' ' })
  expect(saved!.ticks).toBeUndefined()
  fireEvent.click(within(part('Your pay')).getAllByRole('button', { name: 'Sent it' })[0]!)
  expect(Object.keys(saved!.ticks!['2026-12']!)).toEqual(['ben:fund:joint'])
})

it('opens the other person’s moves from Home’s task', () => {
  window.localStorage.setItem('north.transferPerson', 'ben')
  const { unmount } = render(<Harness initial={ticked(household(), { 'ada:fund:joint': 222322 }, 'ada')}/>)
  expect(part('Your pay')).toHaveTextContent('0 of 3 done')
  expect(part('Ada’s pay')).toHaveTextContent('1 of 4 moves made')
  unmount()
  // Home's task for Ada's sends names her, so it opens on her moves.
  render(<Harness initial={ticked(household(), { 'ada:fund:joint': 222322 }, 'ada')} person="ada"/>)
  const ada = part('Ada’s pay')
  expect(ada).toHaveTextContent('1 of 4 done')
  expect(button('Send £2,223.22 to Monzo Joint', 'Undo')).toBeInTheDocument()
  // Ada's netted send, read from Ben's device: names, not "your".
  expect(within(ada).getByText('£294.64 = Ada’s £810.74 to Ben, less Ben’s £516.10 to Ada')).toBeInTheDocument()
})

it('makes the joint moves ready once both have sent to Monzo Joint, and each tick says who and when', () => {
  window.localStorage.setItem('north.transferPerson', 'ben')
  let saved: BudgetDocument | undefined
  const { unmount } = render(<Harness initial={ticked(household(), { 'ada:fund:joint': 222322 }, 'ada')}/>)
  expect(part('From Monzo Joint')).toHaveTextContent('Ready once your £1,796.27 is sent')
  unmount()
  render(<Harness initial={ticked(household(), { 'ada:fund:joint': 222322, 'ben:fund:joint': 179627, 'ben:fund:saving': 71848 }, 'ben')} onSave={document => { saved = document }}/>)
  const joint = part('From Monzo Joint')
  expect(joint).not.toHaveTextContent('Ready once')
  expect(joint.querySelector('.step--early')).toBeNull()
  fireEvent.click(button('Move £325.47 to Groceries', 'Sent it'))
  expect(saved!.ticks!['2026-12']!['household:move:groceries']).toMatchObject({ amountPence: 32547, by: 'ben' })
  expect(within(stepOf('Move £325.47 to Groceries')).getByText(/^Ben · (\d\d\/\d\d )?\d\d:\d\d$/)).toBeInTheDocument()
})

it('a joint move can still be ticked before the money is in', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  let saved: BudgetDocument | undefined
  render(<Harness initial={household()} onSave={document => { saved = document }}/>)
  expect(stepOf('Move £325.47 to Groceries')).toHaveClass('step--early')
  fireEvent.click(button('Move £325.47 to Groceries', 'Sent it'))
  expect(Object.keys(saved!.ticks!['2026-12']!)).toEqual(['household:move:groceries'])
})

it('N changes since <last month> folds open in place', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  const document = household()
  setMonth(document.budget, '2026-12', itemsIn(document.budget, '2026-10').map(item => item.name === 'Groceries' ? { ...item, amountPence: item.amountPence + 3000, entryAmountPence: item.amountPence + 3000 } : item))
  const { unmount } = render(<Harness initial={document}/>)
  // One line, folded: the rows open in place and fold shut again.
  expect(screen.queryByRole('region', { name: 'Changes since November' })).not.toBeInTheDocument()
  const fold = screen.getByRole('button', { name: /^\d+ changes? since November$/ })
  expect(fold).toHaveAttribute('aria-expanded', 'false')
  fireEvent.click(fold)
  expect(fold).toHaveAttribute('aria-expanded', 'true')
  const changes = screen.getByRole('region', { name: 'Changes since November' })
  expect(window.document.getElementById(fold.getAttribute('aria-controls')!)).toContainElement(changes)
  const first = within(changes).getAllByRole('listitem')[0]!
  expect(first).toHaveTextContent('Groceries')
  expect(first).toHaveTextContent('£325.47 → £355.47')
  expect(first).toHaveTextContent('+£30.00')
  expect(within(changes).getAllByRole('heading').map(heading => heading.textContent)).toEqual(['In the plan', 'In the moves'])
  fireEvent.click(fold)
  expect(screen.queryByRole('region', { name: 'Changes since November' })).not.toBeInTheDocument()
  unmount()
  // The same line during the sitting, with the changed moves marked.
  render(<Harness initial={ticked(document, { 'ada:fund:saving': 51898 }, 'ada')}/>)
  expect(screen.getByRole('button', { name: /^\d+ changes? since November$/ })).toBeInTheDocument()
  expect(within(part('Your pay')).getAllByText(/^Changed, was £/).length).toBeGreaterThan(0)
})

it('a move whose amount grew after it was sent asks for the rest', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  let saved: BudgetDocument | undefined
  render(<Harness initial={ticked(household(), { 'ada:fund:joint': 222222 }, 'ada')} onSave={document => { saved = document }}/>)
  const text = 'Send £1.00 more to Monzo Joint'
  expect(stepOf(text)).toHaveTextContent('Changed, £2,222.22 already sent')
  expect(writeText).toHaveBeenCalledWith('1.00')
  fireEvent.click(button(text, 'Sent it'))
  expect(saved!.ticks!['2026-12']!['ada:fund:joint']).toMatchObject({ amountPence: 222322 })
})

it('a move whose amount shrank after it was sent is already sent, with only its Got it', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  let saved: BudgetDocument | undefined
  render(<Harness initial={ticked(household(), { 'ada:fund:joint': 222422 }, 'ada')} onSave={document => { saved = document }}/>)
  const text = 'Already sent £2,224.22 to Monzo Joint'
  expect(stepOf(text)).toHaveTextContent('£1.00 less is needed now')
  expect(within(stepOf(text)).getAllByRole('button').map(each => each.textContent)).toEqual(['Got it'])
  // There's nothing of it to send, so the next one is copied.
  expect(writeText).toHaveBeenCalledTimes(1)
  expect(writeText).toHaveBeenCalledWith('518.98')
  fireEvent.click(button(text, 'Got it'))
  expect(saved!.ticks!['2026-12']!['ada:fund:joint']).toMatchObject({ amountPence: 222322 })
  expect(within(stepOf('Send £2,223.22 to Monzo Joint')).getByText(/^Sent /)).toBeInTheDocument()
})

it('says a joint pot move whose amount shrank was already moved', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  render(<Harness initial={ticked(household(), { 'household:move:groceries': 33547 }, 'ada')}/>)
  const text = 'Already moved £335.47 to Groceries'
  expect(button(text, 'Got it')).toBeInTheDocument()
  // It has gone already, so it waits for nobody.
  expect(stepOf(text)).not.toHaveClass('step--early')
})

it('says when the plan is more than the pay, once, opening Plan', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  const document = household()
  document.budget.incomeSources[0]!.baseAmountPence = 300000
  const open = vi.fn()
  render(<Harness initial={document} onOpenTarget={open}/>)
  expect(screen.getByText(/^December’s plan is £[\d,.]+ over your pay\.$/)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Make the plan fit' }))
  expect(open).toHaveBeenCalledWith({ view: 'plan', month: '2026-12' })
})

it('becomes the receipt once every move is made: funded, Check your pots and each person’s moves folded', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  const open = vi.fn()
  render(<Harness initial={ticked(household(), ALL, 'ada')} onOpenTarget={open}/>)
  expect(part('December is funded')).toHaveTextContent('All 12 moves are made')
  expect(screen.queryByRole('button', { name: /changes? since/ })).not.toBeInTheDocument()
  expect(screen.queryByRole('list', { name: /moves$/ })).not.toBeInTheDocument()
  const folds = ['Your 4 moves', 'Ben’s 3 moves', '5 moves'].map(name => screen.getByRole('button', { name }))
  for (const fold of folds) { expect(fold).toHaveAttribute('aria-expanded', 'false'); fireEvent.click(fold); expect(fold).toHaveAttribute('aria-expanded', 'true') }
  expect(moves(part('Your pay'))).toHaveLength(4)
  expect(moves(part('Ben’s pay'))).toHaveLength(3)
  expect(moves(part('Joint pot moves'))).toHaveLength(5)
  // Check your pots, until Ada's pots are checked since payday.
  fireEvent.click(screen.getByRole('button', { name: 'Check your pots' }))
  expect(open).toHaveBeenCalledWith({ flow: 'check', person: 'ada' })
})

it('keeps warnings actionable, withholds an account that needs a look, and has an empty state', () => {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'nick', name: 'Ada' }, { id: 'immy', name: 'Ben' }] }
  document.budget.categories = [{ id: 'bills', name: 'Bills' }]
  document.budget.accounts = [{ id: 'a1', name: 'Current account', provider: 'Monzo', accountTypeId: 'current-account', ownerPersonIds: ['nick'] }]
  const empty = render(<Harness initial={document} month="2026-12"/>)
  expect(screen.getByText('Nothing to send yet')).toBeVisible()
  empty.unmount()
  setMonth(document.budget, '2026-12', [{ id: 'unresolved', name: 'Unfunded', categoryId: 'bills', destination: { kind: 'account', accountId: 'a1' }, entryAmountPence: 1000, amountPence: 1000, frequency: 'monthly', funding: 'proportional' }])
  render(<Harness initial={document}/>)
  expect(screen.getByText(/1 item can’t be funded yet/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Edit income' })).toBeInTheDocument()
  const review = screen.getByRole('region', { name: 'Check before moving money' })
  expect(review).toHaveTextContent('Not calculated')
  expect(review).toHaveTextContent('Some items here can’t be funded yet.')
})

it('asks who’s sending at a desk with no device person, copies nothing until then, and records the chosen person', () => {
  let saved: BudgetDocument | undefined
  render(<Harness initial={household()} onSave={document => { saved = document }}/>)
  const who = screen.getByRole('region', { name: 'Who’s sending?' })
  // jsdom has no matchMedia, so this is a phone.
  expect(within(who).getByText('Remembered on this phone')).toBeInTheDocument()
  // Nothing person-specific before the answer: no steps, no joint moves, nothing copied.
  expect(window.document.querySelector('.step')).toBeNull()
  expect(writeText).not.toHaveBeenCalled()
  fireEvent.click(within(who).getByRole('button', { name: 'Ben' }))
  // Remembered on this computer, without making it Ben's device.
  expect(window.localStorage.getItem('north.paydaySender')).toBe('ben')
  expect(window.localStorage.getItem('north.transferPerson')).toBeNull()
  expect(screen.getByText(/^Ben is sending/)).toBeInTheDocument()
  expect(part('Your pay')).toHaveTextContent('0 of 3 done')
  fireEvent.click(within(part('Your pay')).getAllByRole('button', { name: 'Sent it' })[0]!)
  expect(saved!.ticks?.['2026-12']?.['ben:fund:joint']).toMatchObject({ amountPence: 179627, by: 'ben' })
  // Not you? asks again and keeps the ticks.
  fireEvent.click(screen.getByRole('button', { name: 'Not you?' }))
  fireEvent.click(within(screen.getByRole('region', { name: 'Who’s sending?' })).getByRole('button', { name: 'Ada' }))
  expect(saved!.ticks?.['2026-12']?.['ben:fund:joint']).toBeDefined()
  expect(moves(part('Your pay'))[0]).toBe('Send £2,223.22 to Monzo Joint')
  expect(part('Ben’s pay')).toHaveTextContent('1 of 3 moves made')
})

it('leaves a month behind us as it is: no next send, no question, and a stored confirmed-later tick still shows in the record', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  const initial = household()
  // Ben ticked his November steps; Ada's and the joint moves are open, and November's pay landed Wed 28 Oct.
  const steps = paydaySteps(monthPaydayPlans(initial, '2026-11').plans)
  const ben = steps.filter(step => step.personId === 'ben')
  initial.ticks = { '2026-11': Object.fromEntries(ben.map(step => [step.key, { amountPence: step.amountPence, at: '2026-10-28T19:00:00.000Z', by: 'ben' }])) }
  const { unmount } = render(<Harness initial={initial} month="2026-11"/>)
  expect(screen.queryByText('Copied')).not.toBeInTheDocument()
  expect(writeText).not.toHaveBeenCalled()
  expect(screen.queryByText(/Did these go\?/)).toBeNull()
  expect(screen.queryByRole('button', { name: 'All went' })).toBeNull()
  unmount()
  // Ticks stored as confirmed later (an older answer) still read as such.
  const others = steps.filter(step => step.personId !== 'ben')
  const done = household()
  done.ticks = { '2026-11': { ...initial.ticks['2026-11'], ...Object.fromEntries(others.map(step => [step.key, { amountPence: step.amountPence, at: '2026-11-11T09:00:00.000Z', by: 'ada', confirmedLater: true }])) } }
  render(<Harness initial={done} month="2026-11"/>)
  expect(part('November is funded')).toHaveTextContent(`${others.length} confirmed later`)
  for (const fold of screen.getAllByRole('button', { name: /moves$/ })) fireEvent.click(fold)
  expect(screen.getAllByText(/Confirmed later · Ada · /).length).toBe(others.length)
})

it('records the signed-in adult when they tick while viewing the other person’s run', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  let saved: BudgetDocument | undefined
  render(<SharedEditingContext.Provider value={sharedAs('ben')}><Harness initial={household()} person="ada" onSave={document => { saved = document }}/></SharedEditingContext.Provider>)
  fireEvent.click(button('Send £2,223.22 to Monzo Joint', 'Sent it'))
  expect(saved!.ticks!['2026-12']!['ada:fund:joint']).toMatchObject({ by: 'ben' })
})

it('follows the signed-in adult, with no device person: their moves, no “Who’s sending?”', () => {
  render(<SharedEditingContext.Provider value={sharedAs('ben')}><Harness initial={household()}/></SharedEditingContext.Provider>)
  expect(screen.queryByRole('region', { name: 'Who’s sending?' })).not.toBeInTheDocument()
  expect(moves(part('Your pay'))).toEqual(expect.arrayContaining(['Send £1,796.27 to Monzo Joint']))
})

it('follows the signed-in adult over a different device choice', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  render(<SharedEditingContext.Provider value={sharedAs('ben')}><Harness initial={household()}/></SharedEditingContext.Provider>)
  expect(screen.queryByRole('region', { name: 'Who’s sending?' })).not.toBeInTheDocument()
  expect(moves(part('Your pay'))).toContain('Send £1,796.27 to Monzo Joint')
})

/** Ada's Payday with Ben's ticks arriving from elsewhere, and a clock for how soon each press follows them. */
function withBen(initial: BudgetDocument = household()) {
  window.localStorage.setItem('north.transferPerson', 'ada')
  let clock = 5000
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
  let change!: (next: (document: BudgetDocument) => BudgetDocument) => void, saved = initial
  function Page() {
    const [document, setDocument] = useState(initial)
    useEffect(() => { saved = document; change = setDocument }, [document])
    return <PaydayFlow document={document} setDocument={setDocument} month="2026-12" onMonthChange={() => {}} today={TODAY}/>
  }
  render(<Page/>)
  return { change: (next: (document: BudgetDocument) => BudgetDocument) => act(() => change(next)), wait: (ms: number) => { clock += ms }, ticks: () => Object.keys(saved.ticks?.['2026-12'] ?? {}) }
}
const byBen = (key: keyof typeof ALL) => (document: BudgetDocument) => setStepTick(document, '2026-12', key, ALL[key], new Date(at), 'ben')
const lay = (text: string, top: number) => Object.defineProperty(stepOf(text), 'offsetTop', { configurable: true, value: top })
const TO_JOINT = 'Send £2,223.22 to Monzo Joint', TO_SAVING = 'Send £518.98 to Monzo Joint Savings', TO_BEN = 'Send £294.64 to Ben'

it('ignores a press on a move the other person has just ticked, which would take their tick away', () => {
  const page = withBen()
  page.change(byBen('ada:fund:joint'))
  fireEvent.click(button(TO_JOINT, 'Undo'))
  expect(page.ticks()).toEqual(['ada:fund:joint'])
  page.wait(500)
  fireEvent.click(button(TO_JOINT, 'Undo'))
  expect(page.ticks()).toEqual([])
})

it('ignores a tap on a move that has just moved because of them, but not one that hasn’t, nor the keyboard', () => {
  const page = withBen()
  lay(TO_JOINT, 100); lay(TO_SAVING, 160); lay(TO_BEN, 220)
  page.change(document => ({ ...document }))
  page.wait(1000)
  lay(TO_BEN, 200)
  page.change(byBen('ada:fund:saving'))
  fireEvent.click(button(TO_BEN, 'Sent it'), { detail: 1 })
  expect(page.ticks()).toEqual(['ada:fund:saving'])
  fireEvent.click(button(TO_JOINT, 'Sent it'), { detail: 1 })
  fireEvent.click(button(TO_BEN, 'Sent it'))
  expect(page.ticks()).toEqual(['ada:fund:saving', 'ada:fund:joint', 'ada:fund:ben'])
})

it('ignores a tap on a move that something else on the page has moved, for half a second', () => {
  const page = withBen()
  lay(TO_JOINT, 100); lay(TO_SAVING, 160)
  page.change(document => ({ ...document }))
  page.wait(1000)
  lay(TO_JOINT, 148); lay(TO_SAVING, 208)
  page.change(document => ({ ...document, household: { ...document.household, name: 'Theirs' } }))
  fireEvent.click(button(TO_JOINT, 'Sent it'), { detail: 1 })
  expect(page.ticks()).toEqual([])
  page.wait(500)
  fireEvent.click(button(TO_JOINT, 'Sent it'), { detail: 1 })
  expect(page.ticks()).toEqual(['ada:fund:joint'])
})

it('never waits for a move that another button of the page has just moved', () => {
  const page = withBen()
  lay(TO_JOINT, 100)
  page.change(document => ({ ...document }))
  page.wait(1000)
  lay(TO_JOINT, 200)
  fireEvent.click(document.querySelector('#payday-month button')!, { detail: 1 })
  fireEvent.click(button(TO_JOINT, 'Sent it'), { detail: 1 })
  expect(page.ticks()).toEqual(['ada:fund:joint'])
})

it('never waits for your own presses, however quick, or for opening the page', () => {
  const page = withBen()
  fireEvent.click(button(TO_JOINT, 'Sent it'), { detail: 1 })
  fireEvent.click(button(TO_JOINT, 'Undo'), { detail: 1 })
  expect(page.ticks()).toEqual([])
  fireEvent.click(button(TO_JOINT, 'Sent it'), { detail: 1 })
  fireEvent.click(within(document.querySelector<HTMLElement>('.toast')!).getByRole('button', { name: 'Undo' }))
  fireEvent.click(button(TO_JOINT, 'Sent it'), { detail: 1 })
  expect(page.ticks()).toEqual(['ada:fund:joint'])
})

it('does not take another month for their change', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  vi.spyOn(performance, 'now').mockReturnValue(5000)
  const saved = vi.fn(), page = (month: string) => <Harness initial={ticked(household(), { 'ada:fund:joint': ALL['ada:fund:joint'] })} month={month} onSave={saved}/>
  const { rerender } = render(page('2026-12'))
  // The same row, further down the other month's page.
  Object.defineProperty(document.querySelector('[data-step="ada:fund:joint"]')!, 'offsetTop', { configurable: true, value: 60 })
  rerender(page('2027-01'))
  fireEvent.click(within(part('Your pay')).getAllByRole('button', { name: 'Sent it' })[0]!, { detail: 1 })
  expect(Object.keys(saved.mock.lastCall![0].ticks)).toEqual(['2026-12', '2027-01'])
})

it('never waits for a move that Copied has just moved, once the clipboard has answered', async () => {
  const page = withBen()
  await within(stepOf(TO_JOINT)).findByText('Copied')
  Object.defineProperty(stepOf(TO_BEN), 'offsetTop', { configurable: true, get: () => stepOf(TO_SAVING).textContent!.includes('Copied') ? 244 : 220 })
  page.change(document => ({ ...document }))
  page.wait(1000)
  fireEvent.click(button(TO_SAVING, /^Copy/), { detail: 1 })
  await within(stepOf(TO_SAVING)).findByText('Copied')
  fireEvent.click(button(TO_BEN, 'Sent it'), { detail: 1 })
  expect(page.ticks()).toEqual(['ada:fund:ben'])
})
