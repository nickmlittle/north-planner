// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { decodeBudgetDocument, newBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { resolveBudget } from '../domain/monthlyBudget'
import { checkRuleSorts, markWaiting, sortTransaction, unsortTransaction } from '../domain/cardSorting'
import { cardTracker } from '../domain/cardTracker'
import { monthPaydayPlans } from '../domain/monthStages'
import { paydaySteps } from '../domain/transferTicks'
import { Home } from './Home'

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear() })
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
const status = () => screen.getByRole('region', { name: /things? to do$|up to date$/ })
const tasks = () => within(status()).getByRole('list', { name: 'Things to do' })
/** Every task: on phones, Show N more first. */
const allTasks = () => {
  const more = within(status()).queryByRole('button', { name: /^Show \d+ more/ })
  if (more) fireEvent.click(more)
  return tasks()
}

/** Home with a live document, so answering a renewal shows on screen. */
function Live({ initial, today, onOpen, onChange }: { initial: BudgetDocument; today: string; onOpen: (target: unknown) => void; onChange?: (document: BudgetDocument) => void }) {
  const [document, setDocument] = useState(initial)
  onChange?.(document)
  return <Home document={document} setDocument={setDocument} month={today.slice(0, 7)} today={today} onOpen={onOpen}/>
}
const insurance = (document: BudgetDocument, name: string, month = '2027-01') => resolveBudget(document.budget, month).items.find(item => item.name === name)!

it('leads with the month and the date, then the household and personal pictures before the task list', () => {
  const onOpen = renderHome(seed())
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Home, November')
  expect(screen.getByText('Wednesday 11 November')).toBeInTheDocument()
  // No stage chip, no Start <Month>, no review card, no verdict, no To do.
  expect(screen.queryByText(/In progress/)).toBeNull()
  expect(screen.queryByRole('region', { name: 'Amex review' })).toBeNull()
  expect(screen.queryByRole('region', { name: 'How November is going' })).toBeNull()
  expect(screen.queryByRole('heading', { name: /^(Also )?to do/i })).toBeNull()
  const region = status()
  expect(within(region).getByRole('heading', { level: 2 })).toHaveTextContent('2 things to do')
  // Each task names its owner when the action belongs to one person.
  const rows = within(tasks()).getAllByRole('listitem')
  // Either of you: no chip.
  expect(rows.map(row => row.querySelector('.owner-chip'))).toEqual([null, null])
  // November's pay landed over a week ago with nothing ticked: those steps are behind us and nothing asks
  // about them, and a month that has ended closes by itself.
  expect(rows.map(row => row.querySelector('strong')!.textContent)).toEqual(['Breakdown cover’s price', 'Sort 4 new transactions'])
  expect(document.querySelectorAll('.home-page .primary-button')).toHaveLength(0)
  // Each task lands on the step it names.
  fireEvent.click(within(rows[1]!).getByRole('button', { name: /Sort 4 new transactions/ }))
  expect(onOpen).toHaveBeenLastCalledWith({ view: 'review', step: 'sort' })
  // No Coming up sheet in the header.
  expect(screen.queryByRole('button', { name: 'Coming up' })).toBeNull()
  // Then the pots.
  const pots = screen.getByRole('region', { name: 'Pots' })
  expect([...pots.querySelectorAll('.home-pot-name')].map(node => node.textContent).sort()).toEqual(['Groceries', 'Holidays', 'Spending', 'Spending'])
})

it('keeps tasks quiet and offers the renewal shortcut', () => {
  desktop()
  const onOpen = renderHome(seed())
  // Desktop shows every task.
  const items = within(tasks()).getAllByRole('listitem')
  expect(items).toHaveLength(2)
  expect(document.querySelectorAll('.home-page .primary-button')).toHaveLength(0)
  expect(items[0]!.querySelector('.home-task-quick')).toHaveTextContent('Same price')
  expect(items.slice(1).map(item => item.classList.contains('is-row'))).toEqual([true])
  // The card loop's row opens To sort (an unmatched refund waits there).
  fireEvent.click(within(items[1]!).getByRole('button', { name: /Sort 4 new transactions/ }))
  expect(onOpen).toHaveBeenLastCalledWith({ view: 'review', step: 'sort' })
})

it('phone shows three tasks, then Show N more', () => {
  window.localStorage.setItem('north.transferPerson', 'both')
  renderHome(seed(), '2026-12-12')
  const shown = () => within(tasks()).getAllByRole('listitem')
  expect(shown()).toHaveLength(3)
  const more = screen.getByRole('button', { name: /^Show 1 more/ })
  // It names what's under it.
  expect(more).toHaveTextContent('Upload Amex transactions')
  more.focus()
  fireEvent.click(more)
  expect(shown()).toHaveLength(4)
  expect(screen.getByRole('button', { name: 'Show less' })).toHaveFocus()
  cleanup()
  // Desktop: every task, no Show more.
  desktop()
  renderHome(seed(), '2026-12-12')
  expect(shown()).toHaveLength(4)
  expect(screen.queryByRole('button', { name: /^Show \d+ more/ })).toBeNull()
})

it('chips read You or a name, and none for either', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  renderHome(adasPayday(), '2026-11-27')
  const items = [...within(allTasks()).getAllByRole('listitem'), ...within(screen.getByRole('region', { name: 'Payday for December' })).getAllByRole('listitem')]
  const chips = items.map(item => item.querySelector('.owner-chip')?.textContent ?? null)
  expect(new Set(chips)).toEqual(new Set(['You', 'Ben', null]))
  expect(items.find(item => item.textContent!.includes('Sort 4 new transactions'))!.querySelector('.owner-chip')).toBeNull()
  expect(document.body).not.toHaveTextContent(/either of you/i)
})

it('a shared device shows no You chip', () => {
  window.localStorage.setItem('north.transferPerson', 'both')
  renderHome(adasPayday(), '2026-11-27')
  allTasks()
  const chips = [...document.querySelectorAll('.owner-chip')].map(chip => chip.textContent)
  expect(chips).not.toContain('You')
  expect(new Set(chips)).toEqual(new Set(['Ada', 'Ben']))
  expect(document.body).not.toHaveTextContent(/either of you/i)
  // Nobody's own step is inline: no Copy or Sent it.
  expect(screen.queryByRole('button', { name: /^Sent it/ })).toBeNull()
})

it('nothing to do reads We’re up to date and Next: payday', () => {
  const document = household()
  document.budget.snapshots[month] = { items: [{ id: 'rent', name: 'Rent', categoryId: 'bills', destination: { kind: 'account', accountId: 'joint' }, entryAmountPence: 100000, amountPence: 100000, frequency: 'monthly', funding: 'proportional' }] }
  // Both fund the joint account; tick both steps.
  document.ticks = { [month]: { 'ada:fund:joint': { amountPence: 75000, at: '2026-11-01T09:00:00Z' }, 'ben:fund:joint': { amountPence: 25000, at: '2026-11-01T09:00:00Z' } } }
  const onOpen = renderHome(document)
  const region = screen.getByRole('region', { name: 'We’re up to date' })
  expect(region.querySelector('.home-status-check')).not.toBeNull()
  expect(within(region).queryByRole('list')).toBeNull()
  // Next opens what comes next: Payday.
  fireEvent.click(within(region).getByRole('button', { name: 'Next: payday, Fri 27 Nov' }))
  expect(onOpen).toHaveBeenLastCalledWith(expect.objectContaining({ flow: 'payday' }))
})

it('Pots says Up to <date> · Upload and a pot opens Spending filtered to it', () => {
  const onOpen = renderHome(seed(), '2026-11-10')
  const pots = screen.getByRole('region', { name: 'Pots' })
  expect(within(pots).getAllByRole('heading', { level: 2 })[0]).toHaveTextContent('Household plan')
  expect(pots.querySelector('.home-fresh')).toHaveTextContent('Up to Sun 8 Nov')
  fireEvent.click(within(pots).getByRole('button', { name: 'Upload' }))
  expect(onOpen).toHaveBeenLastCalledWith({ view: 'review', step: 'placed', bringIn: true })
  fireEvent.click(within(pots).getByRole('button', { name: /^Open Groceries, / }))
  expect(onOpen).toHaveBeenLastCalledWith({ view: 'spending', month, pot: 'groceries' })
})

it('starts a first run with no Plan November task, and no claim that the plan fits', () => {
  renderHome(household())
  expect(screen.queryByRole('button', { name: 'Plan November' })).toBeNull()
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
  const row = within(allTasks()).getByText('Breakdown cover’s price').closest('li')!
  expect(row).toHaveTextContent('Renews Sun 6 Dec · now £1,395.60 a year')
  fireEvent.click(within(row).getByRole('button', { name: 'Same price: Breakdown cover’s price' }))
  expect(within(tasks()).queryByText('Breakdown cover’s price')).not.toBeInTheDocument()
  expect(screen.getByText('Breakdown cover: same price')).toBeInTheDocument()
  expect(Object.values(latest!.bills!.renewals)).toEqual(['2026-12-06'])
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
  expect(latest!.bills!.renewals).toEqual({})
  expect(within(allTasks()).getByText('Breakdown cover’s price')).toBeInTheDocument()
  cleanup()
  // Desktop: the row opens the New price sheet at the right edge.
  desktop()
  render(<Live initial={seed()} today="2026-11-30" onOpen={vi.fn()}/>)
  fireEvent.click(within(tasks()).getByText('Breakdown cover’s price').closest('button')!)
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
  expect(sheet).toHaveTextContent('Planned now£1,224.48 a year · £102.04 a month')
  expect(sheet).toHaveTextContent('North marks £1,224.48 as paid from Bills on 12 January.')
  expect(within(sheet).queryByRole('region', { name: 'From January' })).not.toBeInTheDocument()
  fireEvent.change(within(sheet).getByLabelText(/New price/), { target: { value: '1300.00' } })
  const impact = within(sheet).getByRole('region', { name: 'From January' })
  expect(impact).toHaveTextContent('Bills sets aside£102.04 → £108.33 a month')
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
  expect(row.querySelector('.owner-chip')).toHaveTextContent('Ben')
  expect(row).toHaveTextContent('waiting since Tue 3 Nov')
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
  const onOpen = renderHome(seed(), '2026-11-13')
  const row = within(allTasks()).getByText('Upload Amex transactions').closest('li')!
  expect(row).toHaveTextContent('Last uploaded Mon 9 Nov, 4 days ago')
  // Nothing is due within 3 days (November's sends are asked about, not overdue), so the status says why.
  expect(status()).toHaveTextContent('Spending may be behind')
  fireEvent.click(within(row).getByRole('button'))
  expect(onOpen).toHaveBeenLastCalledWith({ view: 'review', step: 'placed', bringIn: true })
})

it('shows Spending: each Tracked pot’s name, state slot and figure, a bar with today’s marker in words; each opens its pot', () => {
  desktop()
  const onOpen = renderHome(seed(), '2026-11-10')
  const spending = screen.getByRole('region', { name: 'Pots' })
  expect(spending).toHaveTextContent('Up to Sun 8 Nov')
  const groceries = within(spending).getAllByRole('listitem').find(row => row.textContent!.startsWith('Groceries'))!
  expect(groceries).toHaveClass('is-ahead')
  expect(groceries).toHaveTextContent('£143.57 left')
  expect(groceries.querySelector('.home-pot-state')).toHaveTextContent('Ahead · about £48 a week')
  // The spent sentence and the guidance line are gone; the bar keeps its words.
  expect(groceries).not.toHaveTextContent(/of £325\.47 spent|keeps it on plan/)
  expect(groceries.querySelector('.home-pot-guidance, .home-pot-spent')).toBeNull()
  expect(groceries).toHaveTextContent(/of £325.47/)
  expect(groceries.querySelector('[title]')).toBeNull()
  fireEvent.click(within(groceries).getByRole('button', { name: /^Open Groceries, / }))
  expect(onOpen).toHaveBeenLastCalledWith({ view: 'spending', month, pot: 'groceries' })
  // The pots aren't tasks, and Can we afford… is on the pot's page now.
  expect(within(tasks()).queryByText(/ahead of pace/i)).toBeNull()
  expect(screen.queryByRole('button', { name: 'Can we afford…' })).toBeNull()
})

it('names each pot button with its owner, figure and state, so two Spending pots differ', () => {
  renderHome(seed(), '2026-11-10')
  const spending = screen.getByRole('region', { name: 'Pots' })
  const names = within(spending).getAllByRole('button').filter(button => /^Open /.test(button.getAttribute('aria-label') ?? '')).map(button => button.getAttribute('aria-label')!)
  expect(names).toHaveLength(4)
  expect(new Set(names).size).toBe(4)
  const groceries = names.find(name => name.startsWith('Open Groceries'))!
  expect(groceries).toMatch(/^Open Groceries, (You|Joint|Ada|Ben), £143\.57 left, of £325\.47, Ahead · about £48 a week, 33% of the month gone$/)
})

it('shows shared pots once, then named personal plans on a shared device', () => {
  renderHome(seed(), '2026-11-10')
  const plans = within(screen.getByRole('region', { name: 'Pots' }))
  expect(plans.getAllByRole('heading').map(node => node.textContent)).toEqual(['Household plan', 'Ada’s plan', 'Ben’s plan'])
  expect(plans.getAllByRole('button', { name: /^Open Groceries,/ })).toHaveLength(1)
  cleanup()
  window.localStorage.setItem('north.transferPerson', 'ada')
  renderHome(seed(), '2026-11-10')
  expect(screen.getByRole('heading', { name: 'Personal plan' })).toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'Ben’s plan' })).toBeNull()
  expect(screen.queryByRole('button', { name: /^Open Spending, Ben,/ })).toBeNull()
})

it('shows a pot over in red with how much, no state slot, and never as a task', () => {
  const document = seed()
  document.card!.transactions.push({ id: 'AT26999', cardId: 'amex', date: '2026-11-09', description: 'BIG SHOP', merchant: 'BIG SHOP', amountPence: 20000, kind: 'purchase', cardSuffix: '41001', statementKey: 'amex:2026-11-24', personId: 'ada', importedAt: 'x', sort: { lines: [{ amountPence: 20000, destination: { kind: 'pot', potId: 'groceries' } }], by: 'person', at: 'x' } })
  renderHome(document, '2026-11-10')
  const groceries = within(screen.getByRole('region', { name: 'Pots' })).getAllByRole('listitem').find(row => row.textContent!.startsWith('Groceries'))!
  expect(groceries).toHaveClass('is-over')
  expect(groceries.querySelector('.home-pot-figure')).toHaveClass('is-over')
  expect(groceries).toHaveTextContent('£56.43 over')
  expect(groceries.querySelector('.home-pot-state')).toBeNull()
  expect(within(tasks()).queryByText(/\bover\b/)).toBeNull()
})

it('greys a stale pot out with the date it was last right, no weekly figure and no today marker', () => {
  renderHome(seed(), '2026-11-17')
  const spending = screen.getByRole('region', { name: 'Pots' })
  expect(spending).toHaveTextContent('Some card spending may be missing')
  expect(spending).toHaveTextContent('Up to Sun 8 Nov · may be behind')
  const groceries = within(spending).getAllByRole('listitem').find(row => row.textContent!.startsWith('Groceries'))!
  expect(groceries).toHaveClass('is-stale')
  expect(groceries.querySelector('.home-pot-state')).toHaveTextContent('Recorded to Sun 8 Nov; may change')
  expect(groceries).not.toHaveTextContent(/a week/)
  expect(status()).toHaveTextContent('3 things to do')
})

it('hides the today marker when the model says it would mislead', () => {
  renderHome(seed(), '2026-11-10')
  const spending = screen.getByRole('region', { name: 'Pots' })
  expect(spending.querySelectorAll('.home-pot-marker').length).toBeGreaterThan(0)
  cleanup()
  renderHome(seed(), '2026-11-30')
  // Turned early: the pots are December's, nothing spent yet, so no marker on any bar.
  const document = tickMonth(seed(), '2026-12')
  cleanup()
  renderHome(document, '2026-11-30')
  expect(screen.getByRole('region', { name: 'Pots' }).querySelectorAll('.home-pot-marker')).toHaveLength(0)
})

it('turns early: once December’s payday is all ticked on 30 Nov, Home is December and the pots show December’s plan', () => {
  let document = seed()
  // Tick every one of December's steps (the same steps Month lists).
  document = tickMonth(document, '2026-12')
  renderHome(document, '2026-11-30')
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Home, December')
  const spending = screen.getByRole('region', { name: 'Pots' })
  const holidays = within(spending).getAllByRole('listitem').find(row => row.textContent!.startsWith('Holidays'))!
  expect(holidays).toHaveTextContent('from 1 Dec · +£1,586.36 from Nov')
  expect(holidays.querySelector('.home-pot-marker')).toBeNull()
})

it('has no Coming up, How <Month> went, Plan/Payday/Amex rows or starting checklist', () => {
  desktop()
  renderHome(seed(), '2026-11-10')
  expect(screen.queryByRole('list', { name: 'Plan, Payday and Amex' })).toBeNull()
  expect(document.querySelector('.home-row')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Coming up' })).toBeNull()
  expect(document.body).not.toHaveTextContent(/coming up|how (october|november) went|start(ing)? (the )?(month|november|december)|did these go\?/i)
})

/** Fri 27 Nov: November's payday is done and Ada's December pay landed today; Ben's lands Mon 30 Nov. */
const adasPayday = () => tickMonth(seed(), '2026-11')

it('on Ada’s device: You, her own next step inline with Copy and Sent it; Sent it then Undo restores the tick exactly', async () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  let latest: BudgetDocument | undefined
  const initial = adasPayday()
  render(<Live initial={initial} today="2026-11-27" onOpen={vi.fn()} onChange={document => { latest = document }}/>)
  const rows = within(screen.getByRole('region', { name: 'Payday for December' })).getAllByRole('listitem')
  const mine = rows.find(row => row.querySelector('.owner-chip')?.textContent === 'You')!
  expect(mine).toHaveTextContent('Pay due Fri 27 Nov')
  expect(mine.querySelector('.owner-chip')).toHaveClass('is-you')
  expect(mine.querySelector('strong')).toHaveTextContent(/^Send to .+ · £[\d,.]+$/)
  expect(mine).toHaveTextContent(/1 of \d December steps/)
  expect(within(mine).getByRole('button', { name: /^Copy £[\d,.]+$/ })).toBeInTheDocument()
  // Nobody else's chip says You; the other person's task carries their name.
  expect(rows.filter(row => row.querySelector('.owner-chip')?.textContent === 'You')).toHaveLength(1)
  fireEvent.click(within(mine).getByRole('button', { name: /^Sent it/ }))
  const ticked = Object.keys(latest!.ticks!['2026-12'] ?? {})
  expect(ticked).toHaveLength(1)
  expect(await screen.findByText(/: ticked\. Couldn’t copy £[\d,.]+ for /)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
  expect(latest!.ticks!['2026-12'] ?? {}).toEqual(initial.ticks?.['2026-12'] ?? {})
})

it('on Ben’s device Ada’s sends carry her name and stay a link to Payday; on a shared device nobody is You', () => {
  window.localStorage.setItem('north.transferPerson', 'ben')
  const onOpen = renderHome(adasPayday(), '2026-11-27')
  const ada = within(screen.getByRole('region', { name: 'Payday for December' })).getAllByRole('listitem').find(row => row.querySelector('.owner-chip')?.textContent === 'Ada')!
  expect(ada.querySelector('strong')).toHaveTextContent('Send December’s money')
  expect(ada).not.toHaveClass('is-own')
  // Ben's own sends show too (from 3 days before the first payday): his is the only You.
  expect([...document.querySelectorAll('.owner-chip.is-you')].map(chip => chip.closest('li')!.querySelector('strong')!.textContent)).toEqual([expect.stringMatching(/^Send to /)])
  fireEvent.click(within(ada).getByRole('button'))
  expect(onOpen).toHaveBeenLastCalledWith({ flow: 'payday', month: '2026-12', person: 'ada' })
  cleanup()
  window.localStorage.setItem('north.transferPerson', 'both')
  renderHome(adasPayday(), '2026-11-27')
  expect(document.querySelector('.owner-chip.is-you')).toBeNull()
  // Both people's sends show, each under their name.
  expect(within(screen.getByRole('region', { name: 'Payday for December' })).getAllByText('Send December’s money')).toHaveLength(2)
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
  const task = within(allTasks()).getAllByRole('listitem').find(row => /Amex question/.test(row.textContent ?? ''))!
  fireEvent.click(within(task).getAllByRole('button').at(-1)!)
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

it('Needs owner: a pot whose account has no owner gets a heading and a Set owner link, and its button name carries no owner', () => {
  const document = seed()
  for (const account of document.budget.accounts) account.ownerPersonIds = account.id === 'ben' ? [] : account.ownerPersonIds
  const onOpen = renderHome(document, '2026-11-10')
  const spending = within(screen.getByRole('region', { name: 'Pots' }))
  expect(spending.getByRole('heading', { level: 2, name: 'Needs owner' })).toBeInTheDocument()
  const list = spending.getByRole('list', { name: 'Needs owner' })
  const names = within(list).getAllByRole('button').filter(button => /^Open /.test(button.getAttribute('aria-label') ?? '')).map(button => button.getAttribute('aria-label')!)
  expect(names.length).toBeGreaterThan(0)
  for (const name of names) expect(name).not.toMatch(/^Open [^,]+, (You|Joint|Ada|Ben|Needs owner),/)
  fireEvent.click(spending.getByRole('button', { name: /^Set owner/ }))
  expect(onOpen).toHaveBeenLastCalledWith({ view: 'settings', section: 'accounts' })
})

it('Needs owner: a lone Needs owner group still gets its heading', () => {
  const document = seed()
  for (const account of document.budget.accounts) account.ownerPersonIds = []
  renderHome(document, '2026-11-10')
  const spending = within(screen.getByRole('region', { name: 'Pots' }))
  expect(spending.getAllByRole('heading', { level: 2 }).map(node => node.textContent)).toEqual(['Household plan', 'Needs owner'])
  expect(spending.getByRole('button', { name: /^Set owner/ })).toBeInTheDocument()
})

it('a pot that is over and stale still shows the date its figure is good to', () => {
  const document = seed()
  document.card!.transactions.push({ id: 'AT26999', cardId: 'amex', date: '2026-11-07', description: 'BIG SHOP', merchant: 'BIG SHOP', amountPence: 40000, kind: 'purchase', cardSuffix: '41001', statementKey: 'amex:2026-11-24', personId: 'ada', importedAt: 'x', sort: { lines: [{ amountPence: 40000, destination: { kind: 'pot', potId: 'groceries' } }], by: 'person', at: 'x' } })
  renderHome(document, '2026-11-17')
  const groceries = within(screen.getByRole('region', { name: 'Pots' })).getAllByRole('listitem').find(row => row.textContent!.startsWith('Groceries'))!
  expect(groceries).toHaveClass('is-over')
  expect(groceries.querySelector('.home-pot-state')).toHaveTextContent('Recorded to Sun 8 Nov; may change')
  expect(within(groceries).getByRole('button')).toHaveAccessibleName(/over, of £325.47, Recorded to Sun 8 Nov; may change$/)
})

it('places the plan shortfall before payday actions and names shared-device payday links', () => {
  window.localStorage.setItem('north.transferPerson', 'both')
  renderHome(adasPayday(), '2026-11-27')
  const warning = screen.getByRole('region', { name: 'Plan needs attention' })
  const payday = screen.getByRole('region', { name: 'Payday for December' })
  expect(warning).toHaveTextContent('December is £1,141.87 more than your pay')
  expect(warning.compareDocumentPosition(payday) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  const names = within(payday).getAllByRole('button', { name: /^Open payday:/ }).map(button => button.getAttribute('aria-label'))
  expect(names.length).toBeGreaterThan(1)
  expect(new Set(names).size).toBe(names.length)
})
