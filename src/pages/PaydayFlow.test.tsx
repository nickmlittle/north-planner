// @vitest-environment jsdom
// The Payday flow (sections plan §1.5, PR 14) at the phone layout (jsdom has no matchMedia) unless a test stubs desktop:
// one person's sitting, then the record. Ada and Ben, example figures (the baseline fixture with audit 4's pay).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { useEffect, useState } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { decodeBudgetDocument, newBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { monthPaydayPlans } from '../domain/monthStages'
import { paydaySteps } from '../domain/transferTicks'
import { PaydayFlow } from './PaydayFlow'

const writeText = vi.fn(async (text: string) => { void text })
beforeEach(() => { writeText.mockClear(); Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true }) })
afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); window.sessionStorage.clear() })

const TODAY = '2026-11-30'
/** Audit 4's household: pay lands in each person's own account, and Dining out has a joint Going out pot. */
function household() {
  const document = decodeBudgetDocument(JSON.parse(readFileSync(resolve(__dirname, '../../docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
  document.budget.pots.splice(2, 0, { id: 'going-out', name: 'Going out', accountId: 'joint' })
  for (const snapshot of Object.values(document.budget.snapshots)) for (const item of snapshot.items) if (item.name === 'Dining out') item.destination = { kind: 'pot', potId: 'going-out' }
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
const rows = (region: HTMLElement) => within(region).getAllByRole('listitem').map(row => row.textContent)
const bands = (region: HTMLElement) => [...region.querySelectorAll('.step-group-band')].map(band => band.textContent)

it('opens with Home’s Payday row, then your steps by the account the money leaves, the next one large and copied', async () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  render(<Harness initial={household()}/>)
  expect(screen.getByRole('heading', { level: 1, name: 'Payday · December' })).toBeInTheDocument()
  // K1: Home's row word for word. The count is the household's, the same on every device.
  expect(screen.getByText(/^December · 0 of 12 steps/)).toBeInTheDocument()
  const ada = screen.getByRole('region', { name: 'Ada steps' })
  expect(bands(ada)).toEqual(['From Starling Ada3 sends · 1 move'])
  // The sends first, then the move; a netted send is explained once, on its row.
  expect(rows(ada).map(row => row?.split('£')[0])).toEqual(['Send to Monzo Joint', 'Send to Monzo Joint Savings', 'Send to Ben', 'Move to your Spending'])
  expect(within(ada).getByText('£294.64 = your £810.74 to Ben, less Ben’s £516.10 to you')).toBeInTheDocument()
  expect(screen.getAllByText(/= your £810\.74 to Ben/)).toHaveLength(1)
  const next = within(ada).getByRole('region', { name: 'Next step' })
  expect(next).toHaveTextContent('Send £2,223.22 to Monzo Joint')
  expect(writeText).toHaveBeenCalledWith('2223.22')
  expect(await within(next).findByText('from Starling Ada · copied')).toBeInTheDocument()
  // The other person, as one line; the joint moves wait for both sends to Monzo Joint.
  expect(screen.getByText(/^Ben · 0 of 3 · pay landed /)).toBeInTheDocument()
  const either = screen.getByRole('region', { name: 'Joint moves' })
  expect(bands(either)[0]).toBe('Joint moves · 4 moves in Monzo Joint0 of 4')
  expect(within(either).getByText('Ready once your £2,223.22 and Ben’s £1,796.27 are sent')).toBeInTheDocument()
  expect(screen.getByText('£3,036.84 of your £4,200.00 pay · £1,163.16 stays in Starling Ada')).toBeInTheDocument()
  // Gone (§1.5): the Both tab, By account, the caveat and the person head's over line.
  expect(screen.queryByRole('group', { name: 'Whose steps' })).not.toBeInTheDocument()
  expect(screen.queryByText(/By account|Planned amounts, not payments|Review on Plan/)).not.toBeInTheDocument()
})

it('Sent it ticks the step with who and when, copies the next, and undoes', async () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  let saved: BudgetDocument | undefined
  render(<Harness initial={household()} onSave={document => { saved = document }}/>)
  fireEvent.click(screen.getByRole('button', { name: 'Sent it' }))
  expect(saved!.ticks?.['2026-12']).toEqual({ 'ada:fund:joint': { amountPence: 222322, at: expect.any(String), by: 'ada' } })
  expect(await screen.findByText('Send to Monzo Joint ticked. £518.98 copied for Send to Monzo Joint Savings')).toBeInTheDocument()
  expect(writeText).toHaveBeenLastCalledWith('518.98')
  expect(screen.getByRole('region', { name: 'Next step' })).toHaveTextContent('Send £518.98 to Monzo Joint Savings')
  // The ticked step shows its time.
  expect(within(screen.getByRole('region', { name: 'Ada steps' })).getByText(/^Sent (?!it)/)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
  expect(saved!.ticks?.['2026-12']).toBeUndefined()
})

it('requires activating Sent it to record the next send', () => {
  vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
  window.localStorage.setItem('north.transferPerson', 'ben')
  let saved: BudgetDocument | undefined
  render(<Harness initial={household()} onSave={document => { saved = document }}/>)
  fireEvent.keyDown(document.body, { key: ' ' })
  expect(saved!.ticks).toBeUndefined()
  fireEvent.click(screen.getByRole('button', { name: /Sent it$/ }))
  expect(Object.keys(saved!.ticks!['2026-12']!)).toEqual(['ben:fund:joint'])
})

it('counts the same on every device, and opens the other person’s steps from Home’s task', () => {
  window.localStorage.setItem('north.transferPerson', 'ben')
  const { unmount } = render(<Harness initial={ticked(household(), { 'ada:fund:joint': 222322 }, 'ada')}/>)
  expect(screen.getByText(/^December · Ada 1 of 4 · Ben 0 of 3 · Joint 0 of 5/)).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 2, name: /^Your steps0 of 3/ })).toBeInTheDocument()
  // The other person is one line (§1.5), with nothing to open: their steps are theirs.
  expect(screen.getByText(/^Ada · 1 of 4 · pay landed /)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /^Show .*steps$/ })).not.toBeInTheDocument()
  unmount()
  // Home's task for Ada's sends names her, so it opens on her steps.
  render(<Harness initial={ticked(household(), { 'ada:fund:joint': 222322 }, 'ada')} person="ada"/>)
  const ada = screen.getByRole('region', { name: 'Ada steps' })
  expect(within(ada).getByRole('button', { name: 'Send to Monzo Joint done' })).toHaveAttribute('aria-pressed', 'true')
  // Ada's netted send, read from Ben's device: names, not "your".
  expect(within(ada).getByText('£294.64 = Ada’s £810.74 to Ben, less Ben’s £516.10 to Ada')).toBeInTheDocument()
})

it('makes the joint moves ready once both have sent to Monzo Joint, and each tick says who and when', () => {
  window.localStorage.setItem('north.transferPerson', 'ben')
  let saved: BudgetDocument | undefined
  const { unmount } = render(<Harness initial={ticked(household(), { 'ada:fund:joint': 222322 }, 'ada')}/>)
  expect(within(screen.getByRole('region', { name: 'Joint moves' })).getByText('Ready once your £1,796.27 is sent')).toBeInTheDocument()
  unmount()
  render(<Harness initial={ticked(household(), { 'ada:fund:joint': 222322, 'ben:fund:joint': 179627, 'ben:fund:saving': 71848 }, 'ben')} onSave={document => { saved = document }}/>)
  const either = screen.getByRole('region', { name: 'Joint moves' })
  expect(within(either).queryByText(/^Ready once .* Monzo Joint/)).not.toBeInTheDocument()
  expect(within(either).queryByText(/your £1,796\.27/)).not.toBeInTheDocument()
  fireEvent.click(within(either).getByRole('button', { name: 'Move to Groceries done' }))
  expect(saved!.ticks!['2026-12']!['household:move:groceries']).toMatchObject({ amountPence: 32547, by: 'ben' })
  expect(within(screen.getByRole('region', { name: 'Joint moves' })).getByText(/^Ben · (\w{3} \d+ \w{3} )?\d\d:\d\d$/)).toBeInTheDocument()
})

it('N changes from <last month> folds open in place', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  const document = household()
  document.budget.snapshots['2026-12'] = { items: document.budget.snapshots['2026-10']!.items.map(item => item.name === 'Groceries' ? { ...item, amountPence: item.amountPence + 3000, entryAmountPence: item.amountPence + 3000 } : item) }
  const { unmount } = render(<Harness initial={document}/>)
  // One line, folded: the rows open in place and fold shut again.
  expect(screen.queryByRole('region', { name: 'What changes from November' })).not.toBeInTheDocument()
  const fold = screen.getByRole('button', { name: /^\d+ changes? from November$/ })
  expect(fold).toHaveAttribute('aria-expanded', 'false')
  fireEvent.click(fold)
  expect(fold).toHaveAttribute('aria-expanded', 'true')
  const changes = screen.getByRole('region', { name: 'What changes from November' })
  expect(fold.getAttribute('aria-controls')).toBe(changes.id)
  expect(rows(changes)[0]).toBe('Groceries£325.47 → £355.47+£30.00')
  expect(within(changes).getByRole('heading', { name: /^In the transfers · \d of 9$/ })).toBeInTheDocument()
  fireEvent.click(fold)
  expect(screen.queryByRole('region', { name: 'What changes from November' })).not.toBeInTheDocument()
  unmount()
  // The same line during the sitting, with the changed steps marked.
  render(<Harness initial={ticked(document, { 'ada:fund:saving': 51898 }, 'ada')}/>)
  expect(screen.getByRole('button', { name: /^\d+ changes? from November$/ })).toBeInTheDocument()
  expect(within(screen.getByRole('region', { name: 'Ada steps' })).getAllByText(/changed · was £/).length).toBeGreaterThan(0)
})

it('has no 26 items link', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  render(<Harness initial={household()}/>)
  expect(screen.getByRole('region', { name: 'Ada steps' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /^See \d+ items? for/ })).not.toBeInTheDocument()
  expect(screen.queryByText(/^\d+ items?$/)).not.toBeInTheDocument()
})

it('a shared device asks Who’s sending? first', () => {
  render(<Harness initial={household()}/>)
  expect(screen.getByRole('region', { name: 'Who’s sending?' })).toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'Next step' })).not.toBeInTheDocument()
})

it('the other person’s progress is one line', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  render(<Harness initial={household()}/>)
  expect(screen.getAllByText(/^Ben · 0 of 3/)).toHaveLength(1)
  expect(screen.queryByRole('region', { name: 'Ben steps' })).not.toBeInTheDocument()
})

it('a step changed after it was ticked says Changed since ticked: send £X more', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  render(<Harness initial={ticked(household(), { 'ada:fund:joint': 222222 }, 'ada')}/>)
  expect(screen.getByRole('region', { name: 'Next step' })).toHaveTextContent('Send £1.00 more to Monzo Joint')
  expect(screen.getByRole('region', { name: 'Ada steps' })).toHaveTextContent('Changed since ticked: send £1.00 more')
})

it('says when the plan is more than the pay, once, opening Plan', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  const document = household()
  document.budget.incomeSources[0]!.baseAmountPence = 300000
  const open = vi.fn()
  render(<Harness initial={document} onOpenTarget={open}/>)
  const line = screen.getByRole('button', { name: /^December’s plan is £[\d,.]+ more than your pay · Plan$/ })
  fireEvent.click(line)
  expect(open).toHaveBeenCalledWith({ view: 'plan', month: '2026-12' })
})

it('becomes the record once every step is ticked: one line, Next: check pots and the steps folded', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  const open = vi.fn()
  render(<Harness initial={ticked(household(), ALL, 'ada')} onOpenTarget={open}/>)
  const line = screen.getByRole('region', { name: 'December funded' }).querySelector('.payday-record-line')!.textContent!
  expect(line).toBe('December funded · Sat 28 Nov')
  // The record is the line, Next and the steps fold: no changes fold under it, and the fold points right until it opens.
  expect(screen.queryByRole('button', { name: /changes? from/ })).not.toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'What each account got' })).not.toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'Who sent what' })).not.toBeInTheDocument()
  const fold = screen.getByRole('button', { name: '12 steps' })
  expect(fold).toHaveAttribute('aria-expanded', 'false')
  expect(fold.querySelector('.lucide-chevron-right')).not.toBeNull()
  fireEvent.click(fold)
  expect(fold.querySelector('.lucide-chevron-down')).not.toBeNull()
  const who = screen.getByRole('region', { name: 'Who sent what' })
  expect(fold.getAttribute('aria-controls')).toBe(who.id)
  expect(bands(who).map(band => band.split('·')[0])).toEqual(['Ada4 steps ', 'Ben3 steps ', 'Joint moves ', 'Joint moves '])
  // Next: check pots, until Ada's pots are checked since payday (sections plan §9, from PR 11).
  fireEvent.click(screen.getByRole('button', { name: 'Next: check your pots' }))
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
  document.budget.snapshots['2026-12'] = { items: [{ id: 'unresolved', name: 'Unfunded', categoryId: 'bills', destination: { kind: 'account', accountId: 'a1' }, entryAmountPence: 1000, amountPence: 1000, frequency: 'monthly', funding: 'proportional' }] }
  render(<Harness initial={document}/>)
  expect(screen.getByText(/1 item can’t be funded yet/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Edit income' })).toBeInTheDocument()
  const review = screen.getByRole('region', { name: 'Needs review' })
  expect(review).toHaveTextContent('Not calculated')
  expect(review).toHaveTextContent('Some items here can’t be funded yet.')
})

it('asks who’s sending at a desk with no device person, copies nothing until then, and records the chosen person', () => {
  let saved: BudgetDocument | undefined
  render(<Harness initial={household()} onSave={document => { saved = document }}/>)
  const who = screen.getByRole('region', { name: 'Who’s sending?' })
  // Nothing person-specific before the answer: no steps, no joint moves, nothing copied (K8).
  expect(screen.queryByRole('region', { name: 'Next step' })).not.toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'Joint moves' })).not.toBeInTheDocument()
  expect(writeText).not.toHaveBeenCalled()
  fireEvent.click(within(who).getByRole('button', { name: 'Ben' }))
  // Remembered on this computer, without making it Ben's device.
  expect(window.localStorage.getItem('north.paydaySender')).toBe('ben')
  expect(window.localStorage.getItem('north.transferPerson')).toBeNull()
  expect(screen.getByText(/^Ben is sending/)).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 2, name: /^Your steps0 of 3/ })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Sent it' }))
  expect(saved!.ticks?.['2026-12']?.['ben:fund:joint']).toMatchObject({ amountPence: 179627, by: 'ben' })
  // Not you? asks again and keeps the ticks.
  fireEvent.click(screen.getByRole('button', { name: 'Not you?' }))
  fireEvent.click(within(screen.getByRole('region', { name: 'Who’s sending?' })).getByRole('button', { name: 'Ada' }))
  expect(saved!.ticks?.['2026-12']?.['ben:fund:joint']).toBeDefined()
  expect(screen.getByRole('region', { name: 'Next step' })).toHaveTextContent('Send £2,223.22 to Monzo Joint')
  expect(screen.getByText(/^Ben · 1 of 3/)).toBeInTheDocument()
})

it('leaves a month behind us as it is: no next send, no question, and a stored confirmed-later tick still shows in the record', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  const initial = household()
  // Ben ticked his November steps; Ada's and the joint moves are open, and November's pay landed Wed 28 Oct.
  const steps = paydaySteps(monthPaydayPlans(initial, '2026-11').plans)
  const ben = steps.filter(step => step.personId === 'ben')
  initial.ticks = { '2026-11': Object.fromEntries(ben.map(step => [step.key, { amountPence: step.amountPence, at: '2026-10-28T19:00:00.000Z', by: 'ben' }])) }
  const { unmount } = render(<Harness initial={initial} month="2026-11"/>)
  expect(screen.queryByRole('region', { name: 'Next step' })).not.toBeInTheDocument()
  expect(writeText).not.toHaveBeenCalled()
  expect(screen.queryByText(/Did these go\?/)).toBeNull()
  expect(screen.queryByRole('button', { name: 'All went' })).toBeNull()
  unmount()
  // Ticks stored as confirmed later (an older answer) still read as such.
  const others = steps.filter(step => step.personId !== 'ben')
  const done = household()
  done.ticks = { '2026-11': { ...initial.ticks['2026-11'], ...Object.fromEntries(others.map(step => [step.key, { amountPence: step.amountPence, at: '2026-11-11T09:00:00.000Z', by: 'ada', confirmedLater: true }])) } }
  render(<Harness initial={done} month="2026-11"/>)
  expect(screen.getByText(`${others.length} steps confirmed later`)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: /^\d+ steps$/ }))
  expect(within(screen.getByRole('region', { name: 'Who sent what' })).getAllByText(/Confirmed later · Ada · /).length).toBe(others.length)
})
