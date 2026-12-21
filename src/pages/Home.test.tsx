// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { decodeBudgetDocument, newBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { arrivalDate, confirmPay, snoozePay } from '../domain/payConfirmation'
import { longDayDate } from '../formatting/date'
import { resolveBudget } from '../domain/monthlyBudget'
import { checkRuleSorts, markWaiting, sortTransaction, unsortTransaction } from '../domain/cardSorting'
import { cardTracker } from '../domain/cardTracker'
import { checkPotBalance } from '../domain/potBalances'
import { monthPaydayPlans } from '../domain/monthStages'
import { paydaySteps } from '../domain/transferTicks'
import type { HouseholdTask } from '../domain/householdState'
import { Home } from './Home'
import { SharedEditingContext } from '../state/sharedEditing'
import { sharedAs } from './shared.testkit'
import { TodoList } from './HomeTasks'
import { ComingUp } from './ComingUp'
import type { ComingUpRow } from '../domain/comingUp'

afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); window.localStorage.clear() })
const month = '2026-11'
const seed = () => decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!

function household(): BudgetDocument {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  document.workflow.setupComplete = true
  document.budget.categories = [{ id: 'bills', name: 'Bills' }]
  document.budget.accounts = [{ id: 'joint', name: 'Joint', provider: 'Monzo', ownerPersonIds: ['ada', 'ben'] }]
  document.budget.pots = [{ id: 'bills-pot', name: 'Bills', accountId: 'joint' }]
  document.budget.incomeSources = [
    { id: 'a', personId: 'ada', name: 'Job', type: 'employment', baseAmountPence: 300000, changes: {}, payday: { day: 27, ifNotWorkingDay: 'previous' } },
    { id: 'b', personId: 'ben', name: 'Job', type: 'employment', baseAmountPence: 100000, changes: {} },
  ]
  return document
}

/** Everything checked and sorted, and no Amex pot: the review has nothing but Waiting, so Home has no route card. */
const reviewed = (document: BudgetDocument) => {
  const ids = document.card!.transactions.map(row => row.id)
  let next = checkRuleSorts(document, ids, new Date('2026-11-10T10:00:00Z'))
  for (const row of next.card!.transactions) if (row.kind !== 'payment' && !row.sort && !row.waiting) next = sortTransaction(next, row.id, [{ amountPence: row.amountPence, destination: { kind: 'pot', potId: 'groceries' } }], new Date('2026-11-10T10:00:00Z'))
  delete next.card!.cards[0]!.setAside
  return next
}

const renderHome = (document: BudgetDocument, today = '2026-11-11') => {
  const onOpen = vi.fn()
  render(<Home document={document} setDocument={vi.fn()} month={month} today={today} onOpen={onOpen}/>)
  return onOpen
}

/** Desktop: secondary buttons on every task (jsdom has no matchMedia, so tests get phones unless this stubs it). */
const desktop = () => vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
/** Tick every payday step of a month, as Month would. */
const tickMonth = (document: BudgetDocument, forMonth: string): BudgetDocument => ({ ...document, ticks: { ...document.ticks, [forMonth]: Object.fromEntries(paydaySteps(monthPaydayPlans(document, forMonth).plans).map(step => [step.key, { amountPence: step.amountPence, at: '2026-11-30T19:00:00Z' }])) } })
/** The one dark card (or, on a quiet day, its line of words). */
const status = () => screen.getByRole('region', { name: 'Next' })
/** Phones: every to-do in one list under the card. */
const tasks = () => within(screen.getByRole('region', { name: 'To do' })).getByRole('list')
const region = (name: string) => screen.getByRole('region', { name })
const potRows = () => [...document.querySelectorAll<HTMLElement>('li[data-pot]')]
const potRow = (name: string) => potRows().find(row => row.textContent!.startsWith(name))!
const cardMeta = () => document.querySelector('.home-next__meta')!.textContent
/** The reasons behind a section's status (in the page, hidden until pressed). */
const why = (name: string) => document.getElementById(within(region(name)).getByRole('button', { name: /Needs attention|Not up to date|Needs a balance|On track/ }).getAttribute('aria-controls')!)!
/** Every task: on phones, Show N more first. */
const allTasks = () => {
  const list = screen.getByRole('region', { name: 'To do' })
  const more = within(list).queryByRole('button', { name: /^Show \d+ more/ })
  if (more) fireEvent.click(more)
  return tasks()
}
/** A task's row or card, wherever it is. */
const todo = (text: string | RegExp) => screen.getByText(text).closest<HTMLElement>('li, .home-next')!
/** Ada’s Bills pot, checked £45 below what’s due before payday. */
const shortBills = () => checkPotBalance(seed(), 'bills', 14915, new Date('2026-11-10T09:00:00Z'))

/** Home with a live document, so answering a renewal shows on screen. */
function Live({ initial, today, onOpen, onChange }: { initial: BudgetDocument; today: string; onOpen: (target: unknown) => void; onChange?: (document: BudgetDocument) => void }) {
  const [document, setDocument] = useState(initial)
  onChange?.(document)
  return <Home document={document} setDocument={setDocument} month={today.slice(0, 7)} today={today} onOpen={onOpen}/>
}
const insurance = (document: BudgetDocument, name: string, month = '2027-01') => resolveBudget(document.budget, month).items.find(item => item.name === name)!

it('leads with the month and date, then the card, the to-dos, the household, yours and what’s coming up', () => {
  const onOpen = renderHome(seed())
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Home, November')
  expect(screen.getByText('Wednesday 11 November')).toBeInTheDocument()
  expect(screen.getByText('Spending recorded to 8 November')).toBeInTheDocument()
  expect(document.querySelector('.home-headline')).toBeNull()
  // The plan is over your pay, so that is the card; the tasks are rows under it.
  expect(within(status()).getByRole('heading', { level: 2 })).toHaveTextContent('Make November fit')
  expect(cardMeta()).toBe('Household · £1,141.87 more than your pay')
  const rows = within(tasks()).getAllByRole('listitem')
  expect(rows.map(row => row.querySelector('.task-title')!.textContent)).toEqual(['Breakdown cover’s price', 'Sort 4 new transactions'])
  for (const row of rows) {
    expect(row.querySelector('.task-meta')!.textContent).toMatch(/^Household · /)
    // Either of you can do these, so nobody is named.
    expect(row).not.toHaveTextContent(/Ada|Ben|Yours/)
  }
  fireEvent.click(within(rows[1]!).getByRole('button', { name: /Sort 4 new transactions/ }))
  expect(onOpen).toHaveBeenLastCalledWith({ view: 'review', step: 'sort' })
  expect([...document.querySelectorAll('.tracker:not(.tracker--status) .tracker__name')].map(node => node.textContent).sort()).toEqual(['Groceries', 'Holidays', 'Spending', 'Spending'])
  expect(screen.getAllByRole('region').map(node => node.getAttribute('aria-label') ?? document.getElementById(node.getAttribute('aria-labelledby')!)!.textContent)).toEqual(['Next', 'To do', 'Household', 'Ada', 'Ben', 'Coming up'])
})

it('has a section for the household and one for you, and no headline', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  renderHome(seed(), '2026-11-10')
  expect(region('Household')).toBeInTheDocument()
  expect(region('Yours')).toBeInTheDocument()
  expect(region('Coming up')).toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'Ben' })).toBeNull()
  expect(document.querySelector('.home-headline')).toBeNull()
})

it('follows the signed-in account: Ben signed in sees Household and Yours with no device choice made', () => {
  render(<SharedEditingContext.Provider value={{ ...sharedAs('ben'), activeAdultIds: ['ada', 'ben'] }}><Home document={seed()} setDocument={vi.fn()} month={month} today="2026-11-10" onOpen={vi.fn()}/></SharedEditingContext.Provider>)
  expect(region('Household')).toBeInTheDocument()
  expect(region('Yours')).toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'Ada' })).toBeNull()
})

it('leads a short bills pot with Find, naming its side, and opens the pot on finding', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  renderHome(shortBills(), '2026-11-10')
  expect(within(status()).getByRole('heading', { level: 2 })).toHaveTextContent('Bills is £45 short')
  expect(cardMeta()).toMatch(/^Household · /)
  fireEvent.click(within(status()).getByRole('button', { name: 'Find £45' }))
  const sheet = screen.getByRole('dialog', { name: 'Bills' })
  expect(within(sheet).getByRole('group', { name: /^Find £45.* for Bills$/ })).toBeInTheDocument()
})

it('says why a section has its status, over the page, until Escape or a press elsewhere', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  renderHome(shortBills(), '2026-11-10')
  const button = within(region('Household')).getByRole('button', { name: 'Needs attention' })
  const reasons = why('Household')
  expect(button).toHaveAttribute('aria-expanded', 'false')
  expect(reasons).not.toBeVisible()
  button.focus()
  fireEvent.click(button)
  expect(button).toHaveAttribute('aria-expanded', 'true')
  expect(reasons).toBeVisible()
  expect(reasons).toHaveTextContent('Bills is £45 short.')
  fireEvent.keyDown(button, { key: 'Escape' })
  expect(reasons).not.toBeVisible()
  expect(button).toHaveFocus()
  fireEvent.click(button)
  fireEvent.pointerDown(reasons)
  expect(reasons).toBeVisible()
  fireEvent.pointerDown(document.body)
  expect(reasons).not.toBeVisible()
  expect(button).toHaveAttribute('aria-expanded', 'false')
})

it('keeps the phone list in order of priority, so your own task isn’t grouped behind the household’s', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  // Ada hasn't said her pay is in, so her moves aren't tasks yet; Ben has, but his moves are not on her Home. Ada has two Amex questions of her own.
  renderHome(confirmPay(askingAda(), '2026-12', 'ben', new Date('2026-11-24T09:00:00Z'), 'ben'), '2026-11-24')
  const shown = () => within(tasks()).getAllByRole('listitem').filter(row => !row.classList.contains('task-waiting')).map(row => `${row.querySelector('.task-meta')!.textContent!.split(' · ')[0]}: ${row.querySelector('.task-title')!.textContent}`)
  // Ben has confirmed and Ada hasn't: the joint row waits, after the real tasks.
  expect(within(tasks()).getAllByRole('listitem').at(-1)).toHaveTextContent(/Joint pot moves.*Household · waiting for your pay/)
  // Ada's own question sits between household rows: the list is ordered by priority, not grouped by section.
  expect(shown()).toEqual(['Household: Upload Amex transactions', 'Household: Breakdown cover’s price', 'Yours: Answer 2 Amex questions', 'Household: Sort 4 new transactions'])
})

it('keeps the to-dos in one list on phones, and under each section from 768px', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  renderHome(seed(), '2026-11-11')
  expect(region('To do')).toBeInTheDocument()
  expect(within(region('Household')).queryByRole('list', { name: /to do/i })).toBeNull()
  cleanup()
  desktop()
  renderHome(seed(), '2026-11-11')
  expect(screen.queryByRole('region', { name: 'To do' })).toBeNull()
  const household = within(region('Household')).getByRole('list', { name: 'Household: things to do' })
  expect(within(household).getByText('Sort 4 new transactions')).toBeInTheDocument()
  // Its section already says whose it is.
  expect(household).not.toHaveTextContent('Household ·')
})

it('lists what’s coming up to payday, each bill with its amount, date and side, then Payday', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  // Everyone's pay is confirmed, so Coming up ends on the one Payday row.
  renderHome(['2026-11', '2026-12'].flatMap(m => ['ada', 'ben'].map(id => [m, id] as const)).reduce((document, [m, id]) => confirmPay(document, m, id, new Date('2026-11-01T09:00:00Z')), seed()), '2026-11-10')
  const rows = within(within(region('Coming up')).getByRole('list')).getAllByRole('listitem')
  expect(rows[0]!.textContent).toMatch(/£[\d,]+.*\d+ November · (Household|Yours)/)
  expect(rows.at(-1)).toHaveTextContent('Payday')
  expect(rows.at(-1)).toHaveTextContent('in 17 days')
  expect(within(region('Coming up')).queryByRole('button')).toBeNull()
})

it('shows six coming up, then Show N more', () => {
  const rows: ComingUpRow[] = Array.from({ length: 8 }, (_, n) => ({ key: `b${n}`, date: `2026-11-${11 + n}`, kind: 'bill', name: `Bill ${n}`, pence: 1000, side: 'household', short: false }))
  render(<ComingUp rows={rows} today="2026-11-10" sideName={() => 'Household'}/>)
  const list = () => within(region('Coming up')).getAllByRole('listitem')
  expect(list()).toHaveLength(6)
  const more = screen.getByRole('button', { name: 'Show 2 more' })
  expect(more).toHaveAttribute('aria-expanded', 'false')
  fireEvent.click(more)
  expect(list()).toHaveLength(8)
  expect(screen.getByRole('button', { name: 'Show less' })).toHaveAttribute('aria-expanded', 'true')
})

it('says Short on a bill its pot can’t pay', () => {
  renderHome(shortBills(), '2026-11-10')
  expect(within(region('Coming up')).getAllByText('Short').length).toBeGreaterThan(0)
})


it('offers the renewal shortcut on its row', () => {
  const onOpen = renderHome(seed())
  expect(within(tasks()).getByRole('button', { name: 'Same price: Breakdown cover’s price' })).toBeInTheDocument()
  fireEvent.click(within(tasks()).getByRole('button', { name: /Sort 4 new transactions/ }))
  expect(onOpen).toHaveBeenLastCalledWith({ view: 'review', step: 'sort' })
})

it('shows three to-dos, then Show N more, but never hides a single one', () => {
  const task = (n: number): HouseholdTask => ({ key: `t${n}`, kind: 'refunds', owner: { kind: 'either' }, title: `Task ${n}`, meta: '', action: 'Open', next: '', target: { view: 'plan' } })
  const nothing = vi.fn()
  const list = (count: number) => <TodoList limit={3} rows={Array.from({ length: count }, (_, n) => ({ task: task(n), label: 'Household', household: true }))} person="ada" today="2026-11-11" nameOf={() => ''} onOpen={nothing} onSamePrice={nothing}/>
  const { rerender } = render(list(4))
  expect(within(tasks()).getAllByRole('listitem')).toHaveLength(4)
  rerender(list(5))
  const shown = () => within(tasks()).getAllByRole('listitem')
  expect(shown()).toHaveLength(3)
  const more = screen.getByRole('button', { name: 'Show 2 more' })
  more.focus()
  fireEvent.click(more)
  expect(shown()).toHaveLength(5)
  expect(screen.getByRole('button', { name: 'Show less' })).toHaveFocus()
})

it('a shared device lists nobody’s moves, and heads a section for each adult', () => {
  window.localStorage.setItem('north.transferPerson', 'both')
  renderHome(adasPayday(), '2026-11-27')
  expect(screen.queryByRole('button', { name: /^(Sent it|Copy)/ })).toBeNull()
  expect(region('Ada')).toBeInTheDocument()
  expect(region('Ben')).toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'Yours' })).toBeNull()
})


it('nothing to do says so, and offers no Next while payday waits for confirmation', () => {
  const document = household()
  document.budget.snapshots[month] = { items: [{ id: 'rent', name: 'Rent', categoryId: 'bills', destination: { kind: 'account', accountId: 'joint' }, entryAmountPence: 100000, amountPence: 100000, frequency: 'monthly', funding: 'proportional' }] }
  document.ticks = { [month]: { 'ada:fund:joint': { amountPence: 75000, at: '2026-11-01T09:00:00Z' }, 'ben:fund:joint': { amountPence: 25000, at: '2026-11-01T09:00:00Z' } } }
  const onOpen = renderHome(document)
  expect(status().querySelector('.home-next')).toBeNull()
  expect(status()).toHaveTextContent('Nothing needs you today')
  expect(screen.queryByRole('region', { name: 'To do' })).toBeNull()
  expect(within(status()).queryByRole('button', { name: /^Next:/ })).toBeNull()
  expect(onOpen).not.toHaveBeenCalled()
})


it('says what the figures are based on in the header, and a pot opens Spending filtered to it', () => {
  const onOpen = renderHome(seed(), '2026-11-10')
  expect(screen.getByText('Spending recorded to 8 November')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: /^Open Groceries, / }))
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Groceries' })).getByRole('button', { name: 'See in Spending' }))
  expect(onOpen).toHaveBeenLastCalledWith({ view: 'spending', month, pot: 'groceries' })
})

it('starts a first run with no Plan November task, and no claim that the plan fits', () => {
  renderHome(household())
  // The card is the way into the plan, not a task.
  expect(within(status()).getByRole('button', { name: 'Plan November' })).toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'To do' })).toBeNull()
  expect(cardMeta()).toBe('Household · Add your income and costs to see your pots here.')
  expect(screen.queryByRole('list', { name: 'November’s pots and the bill' })).not.toBeInTheDocument()
  expect(document.body).not.toHaveTextContent(/fits/)
})

it('asks for pay dates while the month start is open', () => {
  const document = seed()
  delete document.budget.incomeSources.find(source => source.personId === 'ben')!.payday
  render(<Home document={document} setDocument={vi.fn()} month={month} today="2026-11-30" onOpen={vi.fn()}/>)
  const row = within(allTasks()).getByText('Set when your pay lands').closest('li')!
  expect(row).toHaveTextContent('Ben’s salary has no payday')
})

it('a renewal’s Same price answers in place with Undo', () => {
  let latest: BudgetDocument | undefined
  render(<Live initial={seed()} today="2026-11-30" onOpen={vi.fn()} onChange={document => { latest = document }}/>)
  // On a phone too, the renewal's row carries a small Same price beside it.
  const row = (allTasks(), todo('Breakdown cover’s price'))
  expect(row).toHaveTextContent('Renews 6 December · now £1,395.60 a year')
  fireEvent.click(within(row).getByRole('button', { name: 'Same price: Breakdown cover’s price' }))
  expect(screen.queryByText('Breakdown cover’s price')).not.toBeInTheDocument()
  expect(screen.getByText('Breakdown cover: same price')).toBeInTheDocument()
  expect(Object.values(latest!.bills!.renewals)).toEqual(['2026-12-06'])
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
  expect(latest!.bills!.renewals).toEqual({})
  expect(screen.getByText('Breakdown cover’s price')).toBeInTheDocument()
  cleanup()
  // Desktop: the row opens the New price sheet at the right edge.
  desktop()
  render(<Live initial={seed()} today="2026-11-30" onOpen={vi.fn()}/>)
  const again = screen.getByText('Breakdown cover’s price')
  fireEvent.click(again.closest('button') ?? within(again.closest<HTMLElement>('.home-next')!).getByRole('button', { name: 'Check price' }))
  expect(screen.getByRole('dialog', { name: 'Breakdown cover renews' }).closest('.sheet-overlay')).toHaveAttribute('data-placement', 'edge')
})

/** On a phone, a renewal that isn't first is a row that opens its sheet. */
const openRenewal = (name: string) => fireEvent.click(within(allTasks()).getByText(name).closest('button')!)

it('opens the Renewal sheet, previews a new price from the renewal’s month and saves it', () => {
  let latest: BudgetDocument | undefined
  const document = seed()
  render(<Live initial={document} today="2027-01-06" onOpen={vi.fn()} onChange={next => { latest = next }}/>)
  openRenewal('Home insurance’s price')
  const sheet = screen.getByRole('dialog', { name: 'Home insurance renews' })
  expect(sheet).toHaveTextContent('12 January 2027 · Direct debit · Bills')
  expect(sheet).toHaveTextContent('Planned now£1,224.48 a year£102.04 a month')
  expect(sheet).toHaveTextContent('North marks £1,224.48 as paid from Bills on 12 January.')
  expect(within(sheet).queryByRole('region', { name: 'From January' })).not.toBeInTheDocument()
  fireEvent.change(within(sheet).getByLabelText(/New price/), { target: { value: '1300.00' } })
  const impact = within(sheet).getByRole('region', { name: 'From January' })
  expect(impact).toHaveTextContent('Bills sets aside £102.04 → £108.33 a month')
  expect(impact).toHaveTextContent('Changes apply: January 2027–February 2027.')
  expect(sheet).toHaveTextContent('12 January 2028')
  fireEvent.click(within(sheet).getByRole('button', { name: 'Save new price' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.getByText('Home insurance saved from January')).toBeInTheDocument()
  expect(insurance(latest!, 'Home insurance')).toMatchObject({ entryAmountPence: 130000, amountPence: 10833 })
  expect(insurance(latest!, 'Home insurance', '2026-12')).toEqual(insurance(document, 'Home insurance', '2026-12'))
})

it('asks for a price it can read, and links to the item editor', () => {
  const onOpen = vi.fn()
  render(<Live initial={seed()} today="2026-12-10" onOpen={onOpen}/>)
  openRenewal('Breakdown cover’s price')
  const sheet = screen.getByRole('dialog', { name: 'Breakdown cover renewed' })
  expect(sheet).toHaveTextContent('This year’s £1,395.60 comes from Bills when you sort it from the Amex bill.')
  fireEvent.change(within(sheet).getByLabelText(/New price/), { target: { value: 'lots' } })
  fireEvent.click(within(sheet).getByRole('button', { name: 'Save new price' }))
  expect(within(sheet).getByRole('alert')).toHaveTextContent('Enter the yearly price, like 104.00.')
  fireEvent.click(within(sheet).getByRole('button', { name: 'Switched provider? Edit the item' }))
  expect(onOpen).toHaveBeenCalledWith({ view: 'plan', editItemId: insurance(seed(), 'Breakdown cover', '2026-12').id, month: '2026-12' })
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

it('only offers Same price for an item split by fixed amounts', () => {
  const document = seed()
  const id = insurance(document, 'Breakdown cover', '2026-11').id
  const fixed = (items: BudgetDocument['budget']['snapshots'][string]['items']) => items.map(item => item.id === id ? { ...item, funding: 'fixed' as const, contributions: [{ personId: document.household.adults[0]!.id, amountPence: item.amountPence }] } : item)
  document.budget.snapshots = Object.fromEntries(Object.entries(document.budget.snapshots).map(([key, snapshot]) => [key, { ...snapshot, items: fixed(snapshot.items) }]))
  render(<Live initial={document} today="2026-11-30" onOpen={vi.fn()}/>)
  openRenewal('Breakdown cover’s price')
  const sheet = screen.getByRole('dialog')
  expect(sheet).toHaveTextContent('Breakdown cover is split by fixed amounts, so change its price in the item editor.')
  expect(within(sheet).queryByRole('button', { name: 'Save new price' })).not.toBeInTheDocument()
  expect(within(sheet).getByRole('button', { name: 'Same price' })).toBeInTheDocument()
})

it('goes through a waiting group over Home, and says how it went', () => {
  const ben = { kind: 'person', personId: 'ben' } as const
  // Reviewed but for the waiting rows: Ben's questions are his task.
  let document = seed()
  document = markWaiting(document, 'AT268000000000000000018', ben, 'Which bedroom?', new Date('2026-11-03T10:00:00Z'))
  document = markWaiting(document, 'AT268000000000000000024', ben, undefined, new Date('2026-11-03T10:00:00Z'))
  document = reviewed(document)
  const onOpen = renderHome(document)
  const row = within(tasks()).getByText('Answer 2 Amex questions').closest('li')!
  // On a shared device his questions sit under his own heading.
  expect(row).toHaveTextContent('Ben · ')
  expect(row).toHaveTextContent('waiting since 3 November')
  fireEvent.click(within(row).getByRole('button'))
  const sheet = screen.getByRole('dialog', { name: 'Go through with Ben' })
  expect(sheet).toHaveAccessibleDescription(/^1 of 2/)
  expect(within(sheet).getByText('CORNER CAFE 0042 BRISTOL')).toBeInTheDocument()
  fireEvent.click(within(sheet).getByRole('button', { name: 'Skip, still waiting' }))
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Go through with Ben' })).getByRole('button', { name: 'Skip, still waiting' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent('Gone through 2 with Ben: 2 still waiting.')
  expect(onOpen).not.toHaveBeenCalled()
})

it('asks for an upload once the last one is 3 days old, opening Upload', () => {
  const paid = seed()
  for (const source of paid.budget.incomeSources) { source.baseAmountPence *= 2; source.changes = {} }
  const onOpen = renderHome(paid, '2026-11-13')
  // While spending is missing and the plan fits, the upload is the one thing to do.
  const card = document.querySelector<HTMLElement>('.home-next')!
  expect(card).toHaveTextContent('Upload Amex transactions')
  expect(card).not.toHaveTextContent('Last upload')
  // Said once: the upload is the card and no row too, and the date is the header's alone.
  expect(screen.getAllByText('Upload Amex transactions')).toHaveLength(1)
  expect(screen.getAllByText(/Spending recorded to/)).toHaveLength(1)
  expect(screen.queryByText(/Last upload/)).toBeNull()
  fireEvent.click(within(card).getByRole('button', { name: 'Upload' }))
  // It opens over Home, not on Spending.
  expect(screen.getByRole('dialog', { name: 'Upload' })).toBeInTheDocument()
  expect(onOpen).not.toHaveBeenCalled()
})

it('shows Spending: each Tracked pot’s name, state slot and figure, a bar with today’s marker in words; each opens its pot', () => {
  desktop()
  const onOpen = renderHome(seed(), '2026-11-10')
  const groceries = potRow('Groceries')
  expect(groceries).toHaveClass('is-ahead')
  expect(groceries).toHaveTextContent('£143.57 left')
  expect(groceries.querySelector('.tracker__meta')!.textContent).toMatch(/^of £325\.47 · heading about £[\d,]+ over$/)
  expect(groceries.querySelector('.tracker__note')).toBeNull()
  // It needs attention, so it leads its section and the status says why.
  expect(within(region('Household')).getAllByRole('listitem')[0]).toBe(groceries)
  expect(why('Household')).toHaveTextContent(/Groceries is heading about £[\d,]+ over\./)
  expect(groceries.querySelector('[title]')).toBeNull()
  fireEvent.click(within(groceries).getByRole('button', { name: /^Open Groceries, / }))
  const sheet = screen.getByRole('dialog', { name: 'Groceries' })
  expect(sheet).toHaveTextContent('£143.57 left')
  fireEvent.click(within(sheet).getByRole('button', { name: 'See in Spending' }))
  expect(onOpen).toHaveBeenLastCalledWith({ view: 'spending', month, pot: 'groceries' })
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Groceries' })).getByRole('button', { name: 'Close' }))
  expect(within(status()).queryByText(/ahead of pace/i)).toBeNull()
  expect(screen.queryByRole('button', { name: 'Can we afford…' })).toBeNull()
})


it('names each pot button with its owner, figure and state, so two Spending pots differ', () => {
  renderHome(seed(), '2026-11-10')
  const names = screen.getAllByRole('button').filter(button => /^Open /.test(button.getAttribute('aria-label') ?? '')).map(button => button.getAttribute('aria-label')!)
  // Four spending pots and two for bills.
  expect(names).toHaveLength(6)
  expect(new Set(names).size).toBe(6)
  const groceries = names.find(name => name.startsWith('Open Groceries'))!
  expect(groceries).toMatch(/^Open Groceries, Joint, £143\.57 left, of £325\.47 · heading about £[\d,]+ over, 33% of the month gone$/)
})

it('shows shared pots once, everyone’s on a shared device and only yours on your own', () => {
  renderHome(seed(), '2026-11-10')
  expect(screen.getAllByRole('button', { name: /^Open Groceries,/ })).toHaveLength(1)
  expect(within(region('Ben')).getByRole('button', { name: /^Open Spending, Ben,/ })).toBeInTheDocument()
  cleanup()
  window.localStorage.setItem('north.transferPerson', 'ada')
  renderHome(seed(), '2026-11-10')
  expect(screen.queryByRole('button', { name: /, Ben,/ })).toBeNull()
})


it('shows a pot over with an icon and how much, and never as a task', () => {
  const document = seed()
  document.card!.transactions.push({ id: 'AT26999', cardId: 'amex', date: '2026-11-09', description: 'BIG SHOP', merchant: 'BIG SHOP', amountPence: 20000, kind: 'purchase', cardSuffix: '41001', statementKey: 'amex:2026-11-24', personId: 'ada', importedAt: 'x', sort: { lines: [{ amountPence: 20000, destination: { kind: 'pot', potId: 'groceries' } }], by: 'person', at: 'x' } })
  renderHome(document, '2026-11-10')
  const groceries = potRow('Groceries')
  expect(groceries).toHaveClass('is-over')
  expect(groceries.querySelector('.tracker__figure.status--item svg')).not.toBeNull()
  expect(groceries).toHaveTextContent('£56.43 over')
  expect(groceries.querySelector('.tracker__note')).toBeNull()
  expect(within(status()).queryByText(/\bover\b/)).toBeNull()
  expect(within(region('To do')).queryByText(/\bover\b/)).toBeNull()
})

it('a stale pot shows a ceiling, with no pace or marker, and each section says it isn’t up to date', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  renderHome(seed(), '2026-11-17')
  // The header says since when; each section with spending pots says they may be lower.
  expect(screen.getAllByText(/\b8 Nov/).filter(node => !node.closest('.home-why')).map(node => node.textContent)).toEqual(['Spending recorded to 8 November'])
  // What’s missing is spelled out only behind a status.
  const missing = screen.getAllByText(/No Amex spending since/)
  expect(missing.length).toBeGreaterThan(0)
  for (const node of missing) expect(node.closest('.home-why')).not.toBeNull()
  expect(within(region('Yours')).getByText('Pots may be lower.')).toBeInTheDocument()
  expect(why('Yours')).toHaveTextContent('No Amex spending since 8 November.')
  const groceries = potRow('Groceries')
  expect(groceries).toHaveClass('is-stale')
  expect(groceries).toHaveTextContent('Up to £143.57 left')
  expect(groceries.querySelector('.tracker__meta')!.textContent).toBe('of £325.47')
  expect(groceries.querySelector('.tracker__pace')).toBeNull()
  expect(within(groceries).getByRole('button')).toHaveAccessibleName(/Up to £143\.57 left.*recorded to 8 November$/)
  expect(screen.queryByText('On track')).toBeNull()
})


it('hides the today marker when the model says it would mislead', () => {
  renderHome(seed(), '2026-11-10')
  expect(document.querySelectorAll('.tracker__pace').length).toBeGreaterThan(0)
  cleanup()
  renderHome(seed(), '2026-11-30')
  // Turned early: the pots are December's, nothing spent yet, so no marker on any bar.
  const early = tickMonth(seed(), '2026-12')
  cleanup()
  renderHome(early, '2026-11-30')
  expect(document.querySelectorAll('.tracker__pace')).toHaveLength(0)
})

it('turns early: once December’s payday is all ticked on 30 Nov, Home is December and the pots show December’s plan', () => {
  let document = seed()
  // Tick every one of December's steps (the same steps Month lists).
  document = tickMonth(document, '2026-12')
  renderHome(document, '2026-11-30')
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Home, December')
  const holidays = potRow('Holidays')
  expect(holidays).toHaveTextContent('from 1 Dec · +£1,586.36 from Nov')
  expect(holidays.querySelector('.tracker__pace')).toBeNull()
})

it('has no How <Month> went, Plan/Payday/Amex rows or starting checklist', () => {
  desktop()
  renderHome(seed(), '2026-11-10')
  expect(screen.queryByRole('list', { name: 'Plan, Payday and Amex' })).toBeNull()
  expect(document.querySelector('.home-row')).toBeNull()
  expect(document.body).not.toHaveTextContent(/how (october|november) went|start(ing)? (the )?(month|november|december)|did these go\?/i)
})


/** 27 November: November's payday is done and Ada's December pay landed today; Ben's lands 30 November. */
/** Everyone has said December's pay is in. */
const paid = (doc: BudgetDocument) => doc.household.adults.reduce((next, adult) => confirmPay(next, '2026-12', adult.id, new Date('2026-11-27T09:00:00Z'), adult.id), doc)
const adasPayday = () => paid(tickMonth(seed(), '2026-11'))

it('on Ada’s device: her moves on the card, each with Copy and Sent it; Sent it then Undo restores the tick exactly', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  let latest: BudgetDocument | undefined
  const initial = adasPayday()
  render(<Live initial={initial} today="2026-11-27" onOpen={vi.fn()} onChange={document => { latest = document }}/>)
  expect(cardMeta()).toBe('Yours')
  expect(within(status()).getByText('0 of 5')).toBeInTheDocument()
  const moves = within(status()).getByRole('list', { name: 'Your payday moves' })
  expect(within(moves).getAllByRole('button', { name: 'Sent it' })).toHaveLength(5)
  expect(within(moves).getAllByRole('button', { name: /^Copy £[\d,.]+ for / })).toHaveLength(5)
  const sent = within(moves).getAllByRole('button', { name: 'Sent it' })[0]!
  expect(sent).toHaveAccessibleDescription(/^Send £/)
  fireEvent.click(sent)
  expect(Object.keys(latest!.ticks!['2026-12'] ?? {})).toHaveLength(1)
  expect(within(status()).getByText('1 of 5')).toBeInTheDocument()
  // Focus lands on the row's Undo.
  expect(within(moves).getByRole('button', { name: 'Undo' })).toHaveFocus()
  fireEvent.click(within(moves).getByRole('button', { name: 'Undo' }))
  expect(latest!.ticks!['2026-12'] ?? {}).toEqual(initial.ticks?.['2026-12'] ?? {})
})

it('a move whose amount changed since it was ticked asks for the difference', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  const initial = adasPayday()
  const step = paydaySteps(monthPaydayPlans(initial, '2026-12').plans).find(row => row.personId === 'ada')!
  initial.ticks!['2026-12'] = { [step.key]: { amountPence: step.amountPence - 1000, at: '2026-11-27T09:00:00Z' } }
  render(<Live initial={initial} today="2026-11-27" onOpen={vi.fn()}/>)
  expect(within(status()).getByRole('button', { name: /^Copy £10\.00 for / })).toBeInTheDocument()
})

it('when your moves are done, says so and what is still waiting', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  // Home reads "ticked today" from the tick's own time.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-27T10:00:00') })
  // The joint moves are already made, so only Ben's moves are left to wait for.
  const initial = adasPayday()
  const joint = paydaySteps(monthPaydayPlans(initial, '2026-12').plans).filter(step => step.personId !== 'ada' && step.personId !== 'ben')
  initial.ticks!['2026-12'] = Object.fromEntries(joint.map(step => [step.key, { amountPence: step.amountPence, at: '2026-11-26T09:00:00Z' }]))
  render(<Live initial={initial} today="2026-11-27" onOpen={vi.fn()}/>)
  for (let made = 0; made < 5; made++) fireEvent.click(within(status()).getAllByRole('button', { name: 'Sent it' })[0]!)
  expect(cardMeta()).toMatch(/^Yours · Your moves are done\. Waiting for .*Ben’s moves.*\.$/)
  // The list stays, with its own Undo: the last Sent it offers no toast.
  expect(screen.queryAllByText(/^£[\d,.]+ sent$/).filter(node => !node.classList.contains('home-move__amount'))).toHaveLength(0)
  // Made moves fold, leaving the last one's Undo.
  expect(within(status()).getByRole('button', { name: '5 of 5, show all sent' })).toBeInTheDocument()
  expect(within(status()).getAllByRole('button', { name: 'Undo' })).toHaveLength(1)
})


it('when your last move funds the month, the card says it is funded', async () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  const initial = tickMonth(adasPayday(), '2026-12')
  const mine = paydaySteps(monthPaydayPlans(initial, '2026-12').plans).filter(row => row.personId === 'ada').at(-1)!
  delete initial.ticks!['2026-12']![mine.key]
  render(<Live initial={initial} today="2026-11-30" onOpen={vi.fn()}/>)
  fireEvent.click(within(status()).getByRole('button', { name: 'Sent it' }))
  const heading = within(status()).getByRole('heading', { level: 2 })
  expect(heading).toHaveTextContent('December is funded')
  expect(cardMeta()).toMatch(/^Your £[\d,.]+ and Ben’s share are both in Joint · next payday \w+ \d+ \w+$/)
  expect(status().querySelector('.home-seal + div')).toContainElement(heading)
  expect(status()).toHaveClass('home-todo')
  expect(within(status()).queryByRole('button')).toBeNull()
  // The last Sent it offers Undo in a toast, and focus lands on the title.
  expect(screen.getAllByText(/^£[\d,.]+ sent$/).some(node => !node.classList.contains('home-move__amount'))).toBe(true)
  await waitFor(() => expect(heading).toHaveFocus())
})

/** Two of Ada's Amex purchases asking Ada (the baseline, example figures). */
function askingAda(): BudgetDocument {
  let document = seed()
  const ids = cardTracker(document).transactions.filter(row => row.kind === 'purchase' && row.personId === 'ada' && row.date >= '2026-11-01').slice(0, 2).map(row => row.id)
  for (const id of ids) {
    document = unsortTransaction(document, id)
    document = markWaiting(document, id, { kind: 'person', personId: 'ada' }, undefined, new Date('2026-11-09T09:00:00Z'))
  }
  return document
}

function answerThem(document: BudgetDocument) {
  const onOpen = vi.fn()
  render(<Live initial={document} today="2026-11-11" onOpen={onOpen}/>)
  allTasks()
  const title = screen.getByText(/Amex question/)
  fireEvent.click(title.closest('button') ?? within(title.closest('.home-next') as HTMLElement).getByRole('button', { name: 'Answer them' }))
  return onOpen
}

it('on Ada’s device Answer them opens Your questions, a page, not a sheet', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  const onOpen = answerThem(askingAda())
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(onOpen).toHaveBeenCalledWith({ view: 'questions', person: 'ada' })
})

it('on Ben’s device the same group is Ben’s go-through, with his tools', () => {
  window.localStorage.setItem('north.transferPerson', 'ben')
  answerThem(askingAda())
  const dialog = screen.getByRole('dialog', { name: 'Go through with Ada' })
  expect(within(dialog).getByRole('button', { name: 'Change' })).toBeInTheDocument()
  expect(within(dialog).queryByRole('group', { name: 'Your answer' })).toBeNull()
})

it('a pot whose account has no owner sits under Household with Set owner, and its button name carries no owner', () => {
  const document = seed()
  for (const account of document.budget.accounts) account.ownerPersonIds = account.id === 'ben' ? [] : account.ownerPersonIds
  const onOpen = renderHome(document, '2026-11-10')
  expect(within(region('Household')).getByRole('button', { name: /^Open (No owner )?Spending, £/ })).toBeInTheDocument()
  fireEvent.click(within(region('Household')).getByRole('button', { name: 'Set owner' }))
  expect(onOpen).toHaveBeenLastCalledWith({ view: 'settings', section: 'accounts' })
})



it('a pot that is over while spending is missing says at least how much', () => {
  const document = seed()
  document.card!.transactions.push({ id: 'AT26999', cardId: 'amex', date: '2026-11-07', description: 'BIG SHOP', merchant: 'BIG SHOP', amountPence: 40000, kind: 'purchase', cardSuffix: '41001', statementKey: 'amex:2026-11-24', personId: 'ada', importedAt: 'x', sort: { lines: [{ amountPence: 40000, destination: { kind: 'pot', potId: 'groceries' } }], by: 'person', at: 'x' } })
  renderHome(document, '2026-11-17')
  const groceries = potRow('Groceries')
  expect(groceries).toHaveClass('is-over')
  expect(groceries).toHaveTextContent(/At least £[\d,.]+ over/)
  expect(within(groceries).getByRole('button')).toHaveAccessibleName(/over, of £325\.47.*recorded to 8 November$/)
})

it('says the plan shortfall behind the household’s status, with one way to fix it', () => {
  window.localStorage.setItem('north.transferPerson', 'both')
  const onOpen = renderHome(adasPayday(), '2026-11-10')
  expect(why('Household')).toHaveTextContent('November is £1,141.87 more than your pay.')
  expect(screen.queryByRole('button', { name: 'Make November fit' })).toBeNull()
  const ways = screen.getAllByRole('button', { name: 'Change the plan' })
  expect(ways).toHaveLength(1)
  fireEvent.click(ways[0]!)
  expect(onOpen).toHaveBeenLastCalledWith(expect.objectContaining({ view: 'plan', month: '2026-11' }))
})

it('says why Household offers Open plan when nothing is planned for the month', () => {
  const document = household()
  document.budget.snapshots['2027-01'] = { items: [{ id: 'rent', name: 'Rent', categoryId: 'bills', destination: { kind: 'account', accountId: 'joint' }, entryAmountPence: 100000, amountPence: 100000, frequency: 'monthly', funding: 'proportional' }] }
  renderHome(document)
  expect(within(region('Household')).getByRole('button', { name: 'Open plan' })).toBeInTheDocument()
  expect(within(region('Household')).getByText('Nothing planned for November.')).toBeInTheDocument()
})

it('puts the way into the plan under Household when the card is something else', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  const onOpen = renderHome(shortBills(), '2026-11-10')
  fireEvent.click(within(region('Household')).getByRole('button', { name: 'Make November fit' }))
  expect(onOpen).toHaveBeenLastCalledWith(expect.objectContaining({ view: 'plan', month: '2026-11' }))
})



it('bill pots pair a status with its icon, or show what they have spare', () => {
  renderHome(seed(), '2026-11-10')
  const row = (name: string) => screen.getByRole('button', { name: new RegExp(`^Open ${name},`) })
  expect(row('Bills').querySelector('.status--item svg')).not.toBeNull()
  expect(row('Bills')).toHaveTextContent('Covered£796.03 spare · £154.17 still due')
  expect(row('Emergency')).toHaveTextContent('Not checkedAdd its balance')
})

it('a pot heading over adds a weekly figure to its panel, until the last week, and still offers to change the plan', () => {
  const groceries = (document: BudgetDocument, date: string, pence: number) => document.card!.transactions.push({ id: `AT-${date}`, cardId: 'amex', date, description: 'BIG SHOP', merchant: 'BIG SHOP', amountPence: pence, kind: 'purchase', cardSuffix: '41001', statementKey: 'amex:2026-11-24', personId: 'ada', importedAt: 'x', sort: { lines: [{ amountPence: pence, destination: { kind: 'pot', potId: 'groceries' } }], by: 'person', at: 'x' } })
  const open = () => fireEvent.click(within(potRow('Groceries')).getByRole('button'))
  renderHome(seed())
  open()
  let sheet = screen.getByRole('dialog', { name: 'Groceries' })
  expect(sheet).toHaveTextContent(/About £\d+ a week keeps it on plan/)
  expect(within(sheet).getByRole('button', { name: 'Change the plan' })).toBeInTheDocument()
  cleanup()

  // Spending recorded to the 25th, uploaded that day: with 5 days left, a week's figure would be all that's left.
  const late = seed()
  groceries(late, '2026-11-25', 13000)
  late.card!.imports.push({ ...late.card!.imports.at(-1)!, at: '2026-11-25T19:30:00.000Z', statementKey: 'amex:2026-12-24', latestDate: '2026-11-25' })
  renderHome(late, '2026-11-26')
  expect(potRow('Groceries')).toHaveClass('is-ahead')
  open()
  sheet = screen.getByRole('dialog', { name: 'Groceries' })
  expect(sheet).not.toHaveTextContent(/a week|Heading over\./)
  expect(sheet).toHaveTextContent(/Heading for about £[\d,]+, £[\d,]+ over, with 5 days left\./)
  expect(within(sheet).getByRole('button', { name: 'Change the plan' })).toBeInTheDocument()
})


/** 20 November: November's pay is in for both, December's is coming (Ada’s Friday 27 November). */
const payComing = () => ['ada', 'ben'].reduce((document, id) => confirmPay(document, '2026-11', id, new Date('2026-11-01T09:00:00Z')), seed())
const payRow = (name: string) => within(region('Coming up')).getByText(name).closest('li')!

it('Coming up shows each adult’s pay, with a quiet date button on your own only', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  const document = payComing()
  renderHome(document, '2026-11-20')
  const own = arrivalDate(document, '2026-12', 'ada')!
  expect(payRow('Your pay')).toHaveTextContent(longDayDate(own))
  expect(within(payRow('Your pay')).getByRole('button', { name: `Change your pay date for November, now ${longDayDate(own)}` })).toBeInTheDocument()
  expect(payRow('Ben’s pay')).toHaveTextContent(longDayDate(arrivalDate(document, '2026-12', 'ben')!))
  expect(within(payRow('Ben’s pay')).queryByRole('button')).toBeNull()
  expect(within(region('Coming up')).queryByText('Payday')).toBeNull()
})

it('puts the pencil on Ben’s own row when he is signed in', () => {
  render(<SharedEditingContext.Provider value={{ ...sharedAs('ben'), activeAdultIds: ['ada', 'ben'] }}><Home document={payComing()} setDocument={vi.fn()} month={month} today="2026-11-20" onOpen={vi.fn()}/></SharedEditingContext.Provider>)
  expect(within(payRow('Your pay')).getByRole('button', { name: /^Change your pay date for November/ })).toBeInTheDocument()
  expect(within(payRow('Ada’s pay')).queryByRole('button')).toBeNull()
})

it('changes your pay date for the month in a sheet, and clearing it goes back to the usual day', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  let latest!: BudgetDocument
  const initial = payComing()
  const usual = arrivalDate(initial, '2026-12', 'ada')!
  render(<Live initial={initial} today="2026-11-20" onOpen={vi.fn()} onChange={document => { latest = document }}/>)
  const open = () => fireEvent.click(within(payRow('Your pay')).getByRole('button', { name: /^Change your pay date/ }))
  open()
  const sheet = screen.getByRole('dialog', { name: 'When is your pay this month?' })
  expect(sheet).toHaveTextContent('It’s the 28th every month. 28 November is a Saturday, so it would land on Friday 27 November.')
  expect(sheet).toHaveTextContent('Only for November. December goes back to the 28th.')
  fireEvent.change(within(sheet).getByLabelText('Pay date for November'), { target: { value: '2026-11-25' } })
  fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(latest.payDates).toEqual({ '2026-12': { ada: '2026-11-25' } })
  expect(payRow('Your pay')).toHaveTextContent(longDayDate('2026-11-25'))
  open()
  fireEvent.change(screen.getByLabelText('Pay date for November'), { target: { value: '' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(latest.payDates).toBeUndefined()
  expect(payRow('Your pay')).toHaveTextContent(longDayDate(usual))
})

it('Cancel leaves the pay date alone', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  const setDocument = vi.fn()
  render(<Home document={payComing()} setDocument={setDocument} month={month} today="2026-11-20" onOpen={vi.fn()}/>)
  fireEvent.click(within(payRow('Your pay')).getByRole('button', { name: /^Change your pay date/ }))
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(setDocument).not.toHaveBeenCalled()
})

it('a quiet day says when your pay is due', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  const document = household()
  document.budget.snapshots[month] = { items: [{ id: 'rent', name: 'Rent', categoryId: 'bills', destination: { kind: 'account', accountId: 'joint' }, entryAmountPence: 100000, amountPence: 100000, frequency: 'monthly', funding: 'proportional' }] }
  document.ticks = { [month]: { 'ada:fund:joint': { amountPence: 75000, at: '2026-11-01T09:00:00Z' }, 'ben:fund:joint': { amountPence: 25000, at: '2026-11-01T09:00:00Z' } } }
  renderHome(document)
  expect(status()).toHaveTextContent('Nothing needs you today')
  expect(status()).toHaveTextContent(`Your pay is due on ${longDayDate(arrivalDate(document, '2026-12', 'ada')!)}`)
  expect(within(status()).queryByRole('button')).toBeNull()
})

it('keeps the sheet open and stores nothing for a pay date outside the month it pays', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  const setDocument = vi.fn()
  render(<Home document={payComing()} setDocument={setDocument} month={month} today="2026-11-20" onOpen={vi.fn()}/>)
  fireEvent.click(within(payRow('Your pay')).getByRole('button', { name: /^Change your pay date/ }))
  const field = screen.getByLabelText('Pay date for November') as HTMLInputElement
  expect(field.min).toBe('2026-10-01')
  expect(field.max).toBe('2026-11-30')
  fireEvent.change(field, { target: { value: '2027-02-15' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(screen.getByRole('dialog')).toBeInTheDocument()
  expect(setDocument).not.toHaveBeenCalled()
})

/** 27 November: Ada's December pay lands today; November's is in for both. */
describe('Is your pay in?', () => {
  const asking = () => payComing()
  const card = () => within(status())
  it('asks on the day, with the amount, and Yes, it’s in records who confirmed it and moves on to the moves', () => {
    window.localStorage.setItem('north.transferPerson', 'ada')
    let latest!: BudgetDocument
    render(<Live initial={asking()} today="2026-11-27" onOpen={vi.fn()} onChange={document => { latest = document }}/>)
    expect(card().getByRole('heading', { level: 2 })).toHaveTextContent('Is your pay in?')
    expect(cardMeta()).toMatch(/^Ada · expected today · £[\d,]+$/)
    expect(card().getAllByRole('button').map(button => button.textContent)).toEqual(['Yes, it’s in', 'Not yet'])
    expect(within(region('Coming up')).queryByText('Your pay')).toBeNull()
    expect(payRow('Ben’s pay')).toHaveTextContent(/^Ben’s pay.*Due /)
    fireEvent.click(card().getByRole('button', { name: 'Yes, it’s in' }))
    expect(latest.payConfirmations?.['2026-12']?.ada?.at).toBeTruthy()
    expect(card().queryByText('Is your pay in?')).toBeNull()
    expect(card().getByRole('list', { name: 'Your payday moves' })).toBeInTheDocument()
    expect(screen.getByText('Pay confirmed')).toBeInTheDocument()
  })
  it('attributes the confirmation to the signed-in adult', () => {
    let latest!: BudgetDocument
    render(<SharedEditingContext.Provider value={{ ...sharedAs('ben'), activeAdultIds: ['ada', 'ben'] }}><Live initial={confirmPay(asking(), '2026-12', 'ada', new Date('2026-11-01T09:00:00Z'))} today="2026-11-30" onOpen={vi.fn()} onChange={document => { latest = document }}/></SharedEditingContext.Provider>)
    fireEvent.click(card().getByRole('button', { name: 'Yes, it’s in' }))
    expect(latest.payConfirmations?.['2026-12']?.ben).toMatchObject({ by: 'ben' })
  })
  it('a late pay says the day it was expected', () => {
    window.localStorage.setItem('north.transferPerson', 'ada')
    renderHome(asking(), '2026-11-28')
    expect(cardMeta()).toMatch(/^Ada · expected Friday 27 November · £[\d,]+$/)
  })
  it('Not yet hides the card until tomorrow, and Undo brings it back', () => {
    window.localStorage.setItem('north.transferPerson', 'ada')
    let latest!: BudgetDocument
    render(<Live initial={asking()} today="2026-11-27" onOpen={vi.fn()} onChange={document => { latest = document }}/>)
    const before = JSON.stringify(latest)
    fireEvent.click(card().getByRole('button', { name: 'Not yet' }))
    expect(card().queryByText('Is your pay in?')).toBeNull()
    expect(latest.payConfirmations?.['2026-12']?.ada).toEqual({ notYetOn: '2026-11-27' })
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(card().getByText('Is your pay in?')).toBeInTheDocument()
    expect(JSON.stringify(latest)).toBe(before)
    cleanup()
    renderHome(snoozed(asking(), '2026-11-27'), '2026-11-28')
    expect(card().getByText('Is your pay in?')).toBeInTheDocument()
  })
})
const snoozed = (document: BudgetDocument, day: string) => snoozePay(document, '2026-12', 'ada', day)


/** 23 December: Ada has said her pay is in; Ben's lands tomorrow. */
const confirmedAda = () => confirmPay({ ...seed(), payDates: { '2027-01': { ada: '2026-12-23', ben: '2026-12-24' } } } as BudgetDocument, '2027-01', 'ada', new Date('2026-12-23T09:00:00Z'), 'ada')

it('confirmed: the household shows Joint pot moves waiting for Ben’s pay, greyed and not a link', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  desktop()
  renderHome(confirmedAda(), '2026-12-23')
  const row = within(region('Household')).getByText('Joint pot moves').closest('li')!
  expect(row).toHaveTextContent('Household · waiting for Ben’s pay')
  expect(row).toHaveClass('task-waiting')
  expect(within(row).queryByRole('button')).toBeNull()
  expect(within(row).queryByRole('link')).toBeNull()
  expect(row.querySelector('.chevron')).toBeNull()
  expect(within(region('Coming up')).getByText('Ben’s pay').closest('li')).toHaveTextContent('Due Thursday 24 December')
})

it('confirmed on a phone: the waiting row is in the To do list, not counted in Show more', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  renderHome(confirmedAda(), '2026-12-23')
  const row = within(region('To do')).getByText('Joint pot moves').closest('li')!
  expect(row).toHaveClass('task-waiting')
  expect(within(row).queryByRole('button')).toBeNull()
  expect(within(region('To do')).queryByRole('button', { name: /more/ })).toBeNull()
})

/** 23 December: Ada has confirmed and ticked every move of hers. */
const adaDone = () => {
  const doc = confirmedAda()
  const mine = paydaySteps(monthPaydayPlans(doc, '2027-01').plans).filter(step => step.personId === 'ada')
  return { ...doc, ticks: { ...doc.ticks, '2027-01': Object.fromEntries(mine.map(step => [step.key, { amountPence: step.amountPence, at: '2026-12-23T12:00:00Z' }])) } } as BudgetDocument
}

it('waiting: once your moves are done, the card is the done card naming Ben’s pay and date; the row stays', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  desktop()
  renderHome(adaDone(), '2026-12-23')
  const card = status()
  expect(within(card).getByRole('heading', { level: 2 })).toHaveTextContent('Your moves are done')
  expect(card).toHaveTextContent('Joint pot moves wait for Ben’s pay on Thursday 24 December')
  expect(card.querySelector('.home-seal')).not.toBeNull()
  expect(within(card).queryByRole('list', { name: 'Your payday moves' })).toBeNull()
  expect(within(card).queryByRole('button', { name: 'Undo' })).toBeNull()
  expect(within(region('Household')).getByText('Joint pot moves').closest('li')).toHaveTextContent('Household · waiting for Ben’s pay')
  expect(within(region('Coming up')).getByText('Ben’s pay').closest('li')).toHaveTextContent('Due Thursday 24 December')
})

it('words the waiting row for the one reading it', () => {
  window.localStorage.setItem('north.transferPerson', 'ben')
  desktop()
  renderHome(confirmedAda(), '2026-12-23')
  expect(within(region('Household')).getByText('Joint pot moves').closest('li')).toHaveTextContent('Household · waiting for your pay')
})

it('the last Sent it turns the list into the done card and offers Undo in a toast; earlier ones do not', async () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  desktop()
  const doc = adaDone()
  const mine = paydaySteps(monthPaydayPlans(doc, '2027-01').plans).filter(step => step.personId === 'ada')
  const ticks = { ...doc.ticks!['2027-01']! }
  delete ticks[mine.at(-1)!.key]
  delete ticks[mine[0]!.key]
  let latest!: BudgetDocument
  render(<Live initial={{ ...doc, ticks: { ...doc.ticks, '2027-01': ticks } } as BudgetDocument} today="2026-12-23" onOpen={vi.fn()} onChange={document => { latest = document }}/>)
  const sentButtons = () => within(status()).getAllByRole('button', { name: 'Sent it' })
  expect(sentButtons()).toHaveLength(2)
  fireEvent.click(sentButtons()[0]!)
  const toasted = () => screen.queryAllByText(/^£[\d,.]+ sent$/).filter(node => !node.classList.contains('home-move__amount'))
  expect(toasted()).toHaveLength(0)
  fireEvent.click(sentButtons()[0]!)
  expect(within(status()).getByRole('heading', { level: 2 })).toHaveTextContent('Your moves are done')
  // The pressed button is gone: focus goes to the title, so it is announced.
  await waitFor(() => expect(within(status()).getByRole('heading', { level: 2 })).toHaveFocus())
  const [toast] = toasted()
  expect(toast).toBeDefined()
  expect(Object.keys(latest.ticks!['2027-01']!)).toHaveLength(mine.length)
  fireEvent.click(within(toast!.parentElement!).getByRole('button', { name: 'Undo' }))
  expect(Object.keys(latest.ticks!['2027-01']!)).toHaveLength(mine.length - 1)
  expect(within(status()).getByRole('list', { name: 'Your payday moves' })).toBeInTheDocument()
})

/** 24 December: both have said their pay is in, and Ada's own moves were ticked yesterday. */
const jointReady = (adaLast = false) => {
  let doc = confirmPay({ ...seed(), payDates: { '2027-01': { ada: '2026-12-23', ben: '2026-12-24' } } } as BudgetDocument, '2027-01', 'ben', new Date(adaLast ? '2026-12-23T08:00:00Z' : '2026-12-24T09:00:00Z'), 'ben')
  doc = confirmPay(doc, '2027-01', 'ada', new Date(adaLast ? '2026-12-24T09:00:00Z' : '2026-12-23T09:00:00Z'), 'ada')
  const mine = paydaySteps(monthPaydayPlans(doc, '2027-01').plans).filter(step => step.personId === 'ada')
  return { ...doc, ticks: { '2027-01': Object.fromEntries(mine.map(step => [step.key, { amountPence: step.amountPence, at: '2026-12-23T12:00:00Z' }])) } } as BudgetDocument
}

it('ready: the card leads with the joint pot moves, once everyone’s pay is in, and the list does not repeat it', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  desktop()
  const onOpen = renderHome(jointReady(), '2026-12-24')
  const card = status()
  expect(within(card).getByRole('heading', { level: 2 })).toHaveTextContent('Joint pot moves are ready')
  expect(cardMeta()).toMatch(/^Household · \d+ moves, £[\d,.]+ · Ben’s pay is in$/)
  fireEvent.click(within(card).getByRole('button', { name: 'Do the joint pot moves' }))
  expect(onOpen).toHaveBeenCalledWith({ flow: 'payday', month: '2027-01' })
  expect(screen.queryByText('Joint pot moves')).toBeNull()
  expect(screen.queryByText('Ben’s moves')).toBeNull()
})

it('ready: no clause about the other pay when you were the one who confirmed last', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  desktop()
  renderHome(jointReady(true), '2026-12-24')
  expect(cardMeta()).toMatch(/^Household · \d+ moves, £[\d,.]+$/)
})

it('ready: covering a short pot keeps the joint card, with Undo in a toast', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  desktop()
  // More pay each, so the plan fits and "Make January fit" is not what would lead.
  const doc = jointReady()
  for (const source of doc.budget.incomeSources) source.baseAmountPence = source.baseAmountPence * 13 / 10
  render(<Live initial={doc} today="2026-12-24" onOpen={vi.fn()}/>)
  fireEvent.click(within(potRow('Bills')).getAllByRole('button')[0]!)
  const sheet = screen.getByRole('dialog', { name: 'Bills' })
  fireEvent.click(within(sheet).getByRole('button', { name: /^Find £[\d,.]+ for Bills/ }))
  fireEvent.click(within(sheet).getByRole('radio', { name: /^Holidays/ }))
  fireEvent.click(within(sheet).getByRole('button', { name: 'Take it from here' }))
  fireEvent.click(within(sheet).getAllByRole('button', { name: 'Sent it' }).at(-1)!)
  // Covering a pot from its sheet leaves the joint card where it is, and Undo goes in a toast.
  expect(within(status()).getByRole('heading', { level: 2 })).toHaveTextContent('Joint pot moves are ready')
  expect(screen.getByText(/moved to Bills$/)).toHaveClass('toast')
  expect(within(screen.getByText(/moved to Bills$/).parentElement!).getByRole('button', { name: 'Undo' })).toBeInTheDocument()
})

it('payday from both sides: Ada confirms and ticks, Ben confirms and ticks, the joint moves lead, then January is funded', () => {
  let latest = { ...seed(), payDates: { '2027-01': { ada: '2026-12-23', ben: '2026-12-24' } } } as BudgetDocument
  const visit = (person: string, day: string, hour = '10') => {
    cleanup()
    window.localStorage.setItem('north.transferPerson', person)
    vi.setSystemTime(new Date(`${day}T${hour}:00:00`))
    render(<Live initial={latest} today={day} onOpen={vi.fn()} onChange={document => { latest = document }}/>)
  }
  const title = () => within(status()).getByRole('heading', { level: 2 })
  const toasts = () => screen.queryAllByText(/^£[\d,.]+ sent$/).filter(node => !node.classList.contains('home-move__amount'))
  const sendAll = () => { while (within(status()).queryAllByRole('button', { name: 'Sent it' }).length) fireEvent.click(within(status()).getAllByRole('button', { name: 'Sent it' })[0]!) }
  desktop()
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-23T10:00:00') })

  // 23 December: Ada is asked, says yes, and ticks her moves. The last one hands the card on, with Undo in a toast.
  visit('ada', '2026-12-23')
  expect(title()).toHaveTextContent('Is your pay in?')
  fireEvent.click(within(status()).getByRole('button', { name: 'Yes, it’s in' }))
  sendAll()
  expect(title()).toHaveTextContent('Your moves are done')
  expect(cardMeta()).toBe('Joint pot moves wait for Ben’s pay on Thursday 24 December')
  expect(toasts()).toHaveLength(1)
  expect(within(region('Household')).getByText('Joint pot moves').closest('li')).toHaveTextContent('Household · waiting for Ben’s pay')

  // Ben's Home the same day: his pay isn't due, and the joint row waits on him.
  visit('ben', '2026-12-23')
  expect(screen.queryByText('Is your pay in?')).toBeNull()
  expect(within(region('Household')).getByText('Joint pot moves').closest('li')).toHaveTextContent('Household · waiting for your pay')

  // 24 December: Ben is asked, confirms, and ticks his moves. His last one hands on to the joint card, with no clause about his own pay.
  vi.setSystemTime(new Date('2026-12-24T10:00:00'))
  visit('ben', '2026-12-24')
  expect(title()).toHaveTextContent('Is your pay in?')
  fireEvent.click(within(status()).getByRole('button', { name: 'Yes, it’s in' }))
  sendAll()
  expect(title()).toHaveTextContent('Joint pot moves are ready')
  expect(cardMeta()).toMatch(/^Household · \d+ moves, £[\d,.]+$/)
  expect(toasts()).toHaveLength(1)

  // Ada's Home: the same card, naming Ben’s pay.
  visit('ada', '2026-12-24')
  expect(title()).toHaveTextContent('Joint pot moves are ready')
  expect(cardMeta()).toMatch(/^Household · \d+ moves, £[\d,.]+ · Ben’s pay is in$/)

  // Every joint move ticked: January is funded.
  const joint = paydaySteps(monthPaydayPlans(latest, '2027-01').plans).filter(step => step.personId !== 'ada' && step.personId !== 'ben')
  latest = { ...latest, ticks: { ...latest.ticks, '2027-01': { ...latest.ticks?.['2027-01'], ...Object.fromEntries(joint.map(step => [step.key, { amountPence: step.amountPence, at: '2026-12-24T12:00:00Z' }])) } } } as BudgetDocument
  visit('ada', '2026-12-24')
  expect(title()).toHaveTextContent('January is funded')
  expect(cardMeta()).toMatch(/^Your £[\d,.]+ and Ben’s share are both in Joint · next payday /)
  // Coming up: the bills, then the one Payday row (behind Show 1 more).
  fireEvent.click(within(region('Coming up')).getByRole('button', { name: /^Show 1 more/ }))
  const rows = within(region('Coming up')).getAllByRole('listitem')
  expect(rows.at(-1)).toHaveTextContent(/^Payday.*(Thursday 28 January|\d+ \w+).*in \d+ days/)
})
