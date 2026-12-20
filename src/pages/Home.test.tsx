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
import type { HouseholdTask } from '../domain/householdState'
import { Home } from './Home'
import { HomeNext } from './HomeNext'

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
const status = () => screen.getByRole('region', { name: 'Things to do' })
const tasks = () => within(status()).getByRole('list', { name: 'Other things to do' })
const headline = () => document.querySelector('.home-headline')!.textContent
const pots = () => screen.getByRole('region', { name: 'Pots' })
const potRow = (name: string) => within(pots()).getAllByRole('listitem').find(row => row.textContent!.startsWith(name))!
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

it('leads with the month and date, a headline, the next thing to do, then the pots', () => {
  const onOpen = renderHome(seed())
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Home, November')
  expect(screen.getByText('Wednesday 11 November')).toBeInTheDocument()
  expect(screen.getAllByText(/8 November|8 Nov/).map(node => node.textContent)).toEqual(['Spending recorded to 8 November'])
  expect(headline()).toBeTruthy()
  // The plan is over your pay, so that is the card; the tasks are rows under it. Nobody is named for a task either of you can do.
  expect(within(status()).getByRole('heading', { level: 2 })).toHaveTextContent('Make November fit')
  const rows = within(tasks()).getAllByRole('listitem')
  expect(rows.map(row => row.querySelector('.task-title')!.textContent)).toEqual(['Breakdown cover’s price', 'Sort 4 new transactions'])
  expect(status()).not.toHaveTextContent(/Yours|Ada|Ben/)
  fireEvent.click(within(rows[1]!).getByRole('button', { name: /Sort 4 new transactions/ }))
  expect(onOpen).toHaveBeenLastCalledWith({ view: 'review', step: 'sort' })
  expect([...pots().querySelectorAll('.tracker:not(.tracker--status) .tracker__name')].map(node => node.textContent!.replace(/^.+’s /, '')).sort()).toEqual(['Groceries', 'Holidays', 'Spending', 'Spending'])
})

it('offers the renewal shortcut on the card', () => {
  const onOpen = renderHome(seed())
  expect(within(status()).getByRole('button', { name: 'Same price: Breakdown cover’s price' })).toBeInTheDocument()
  fireEvent.click(within(status()).getByRole('button', { name: /Sort 4 new transactions/ }))
  expect(onOpen).toHaveBeenLastCalledWith({ view: 'review', step: 'sort' })
})

it('shows three other tasks, then Show N more, but never hides a single one', () => {
  const task = (n: number): HouseholdTask => ({ key: `t${n}`, kind: 'refunds', owner: { kind: 'either' }, title: `Task ${n}`, meta: '', action: 'Open', next: '', target: { view: 'plan' } })
  const nothing = vi.fn()
  const list = <HomeNext lead={{ kind: 'quiet' }} rest={[1, 2, 3, 4, 5].map(task)} person="ada" today="2026-11-11" nameOf={() => ''} onNext={nothing} onOpen={nothing} onOpenPot={nothing} onCheck={nothing} onPlan={nothing} onFind={nothing} onSamePrice={nothing} onSent={nothing} onUndo={nothing}/>
  render(list)
  const shown = () => within(tasks()).getAllByRole('listitem')
  expect(shown()).toHaveLength(3)
  const more = screen.getByRole('button', { name: 'Show 2 more' })
  more.focus()
  fireEvent.click(more)
  expect(shown()).toHaveLength(5)
  expect(screen.getByRole('button', { name: 'Show less' })).toHaveFocus()
})

it('a shared device lists nobody’s moves and names nobody in the headline', () => {
  window.localStorage.setItem('north.transferPerson', 'both')
  renderHome(adasPayday(), '2026-11-27')
  expect(screen.queryByRole('button', { name: /^(Sent it|Copy)/ })).toBeNull()
  expect(headline()).not.toMatch(/Ada|Ben|to go/)
})

it('nothing to do says so and offers Next: payday', () => {
  const document = household()
  document.budget.snapshots[month] = { items: [{ id: 'rent', name: 'Rent', categoryId: 'bills', destination: { kind: 'account', accountId: 'joint' }, entryAmountPence: 100000, amountPence: 100000, frequency: 'monthly', funding: 'proportional' }] }
  document.ticks = { [month]: { 'ada:fund:joint': { amountPence: 75000, at: '2026-11-01T09:00:00Z' }, 'ben:fund:joint': { amountPence: 25000, at: '2026-11-01T09:00:00Z' } } }
  const onOpen = renderHome(document)
  const region = status()
  expect(region.querySelector('.home-next')).toBeNull()
  expect(within(region).queryByRole('list')).toBeNull()
  fireEvent.click(within(region).getByRole('button', { name: 'Next: payday, 27 November' }))
  expect(onOpen).toHaveBeenLastCalledWith(expect.objectContaining({ flow: 'payday' }))
})

it('says what the figures are based on in the header, and a pot opens Spending filtered to it', () => {
  const onOpen = renderHome(seed(), '2026-11-10')
  expect(screen.getByText('Spending recorded to 8 November')).toBeInTheDocument()
  fireEvent.click(within(pots()).getByRole('button', { name: /^Open Groceries, / }))
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Groceries' })).getByRole('button', { name: 'See in Spending' }))
  expect(onOpen).toHaveBeenLastCalledWith({ view: 'spending', month, pot: 'groceries' })
})

it('starts a first run with no Plan November task, and no claim that the plan fits', () => {
  renderHome(household())
  // The card is the way into the plan, not a task.
  expect(within(status()).getByRole('button', { name: 'Plan November' })).toBeInTheDocument()
  expect(within(status()).queryByRole('list')).toBeNull()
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
  const row = (allTasks(), within(status()).getByText('Breakdown cover’s price').closest<HTMLElement>('li, .home-next')!)
  expect(row).toHaveTextContent('Renews 6 December · now £1,395.60 a year')
  fireEvent.click(within(row).getByRole('button', { name: 'Same price: Breakdown cover’s price' }))
  expect(within(status()).queryByText('Breakdown cover’s price')).not.toBeInTheDocument()
  expect(screen.getByText('Breakdown cover: same price')).toBeInTheDocument()
  expect(Object.values(latest!.bills!.renewals)).toEqual(['2026-12-06'])
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
  expect(latest!.bills!.renewals).toEqual({})
  expect(within(status()).getByText('Breakdown cover’s price')).toBeInTheDocument()
  cleanup()
  // Desktop: the row opens the New price sheet at the right edge.
  desktop()
  render(<Live initial={seed()} today="2026-11-30" onOpen={vi.fn()}/>)
  allTasks()
  const again = within(status()).getByText('Breakdown cover’s price')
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
  expect(row).toHaveTextContent('Ben’s · ')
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
  expect(groceries).toHaveTextContent('of £325.47')
  expect(groceries.querySelector('.tracker__note')).toHaveTextContent('About £48 a week keeps it on plan')
  // It needs attention, so it leads the list and the headline says why.
  expect(within(pots()).getAllByRole('listitem')[0]).toBe(groceries)
  expect(document.querySelector('.home-answer')).toHaveTextContent('Groceries is running ahead.')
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
  const spending = screen.getByRole('region', { name: 'Pots' })
  const names = within(spending).getAllByRole('button').filter(button => /^Open /.test(button.getAttribute('aria-label') ?? '')).map(button => button.getAttribute('aria-label')!)
  // Four spending pots and two for bills.
  expect(names).toHaveLength(6)
  expect(new Set(names).size).toBe(6)
  const groceries = names.find(name => name.startsWith('Open Groceries'))!
  expect(groceries).toMatch(/^Open Groceries, (You|Joint|Ada|Ben), £143\.57 left, of £325\.47, About £48 a week keeps it on plan, 33% of the month gone$/)
})

it('shows shared pots once, everyone’s on a shared device and only yours on your own', () => {
  renderHome(seed(), '2026-11-10')
  expect(within(pots()).getAllByRole('button', { name: /^Open Groceries,/ })).toHaveLength(1)
  expect(within(pots()).getByRole('button', { name: /^Open Ben’s Spending, Ben,/ })).toBeInTheDocument()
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
})

it('a stale pot shows a ceiling, with no weekly figure or pace marker, and the missing days are said once', () => {
  renderHome(seed(), '2026-11-17')
  expect(screen.getAllByText(/No Amex spending since 8 November. Pots may be lower/)).toHaveLength(1)
  const groceries = potRow('Groceries')
  expect(groceries).toHaveClass('is-stale')
  expect(groceries).toHaveTextContent('Up to £143.57 left')
  expect(groceries).not.toHaveTextContent(/a week/)
  expect(groceries.querySelector('.tracker__pace')).toBeNull()
  expect(within(groceries).getByRole('button')).toHaveAccessibleName(/Up to £143\.57 left.*recorded to 8 November$/)
  expect(headline()).not.toMatch(/on track/)
})

it('hides the today marker when the model says it would mislead', () => {
  renderHome(seed(), '2026-11-10')
  const spending = screen.getByRole('region', { name: 'Pots' })
  expect(spending.querySelectorAll('.tracker__pace').length).toBeGreaterThan(0)
  cleanup()
  renderHome(seed(), '2026-11-30')
  // Turned early: the pots are December's, nothing spent yet, so no marker on any bar.
  const document = tickMonth(seed(), '2026-12')
  cleanup()
  renderHome(document, '2026-11-30')
  expect(screen.getByRole('region', { name: 'Pots' }).querySelectorAll('.tracker__pace')).toHaveLength(0)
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

it('has no Coming up, How <Month> went, Plan/Payday/Amex rows or starting checklist', () => {
  desktop()
  renderHome(seed(), '2026-11-10')
  expect(screen.queryByRole('list', { name: 'Plan, Payday and Amex' })).toBeNull()
  expect(document.querySelector('.home-row')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Coming up' })).toBeNull()
  expect(document.body).not.toHaveTextContent(/coming up|how (october|november) went|start(ing)? (the )?(month|november|december)|did these go\?/i)
})

/** 27 November: November's payday is done and Ada's December pay landed today; Ben's lands 30 November. */
const adasPayday = () => tickMonth(seed(), '2026-11')

it('on Ada’s device: her moves on the card, each with Copy and Sent it; Sent it then Undo restores the tick exactly', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  let latest: BudgetDocument | undefined
  const initial = adasPayday()
  render(<Live initial={initial} today="2026-11-27" onOpen={vi.fn()} onChange={document => { latest = document }}/>)
  expect(headline()).toBe('Payday, Ada.')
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
  render(<Live initial={adasPayday()} today="2026-11-27" onOpen={vi.fn()}/>)
  for (let made = 0; made < 5; made++) fireEvent.click(within(status()).getAllByRole('button', { name: 'Sent it' })[0]!)
  expect(headline()).toBe('Your moves are done, Ada.')
  expect(document.querySelector('.home-support')).toHaveTextContent(/^Waiting for .*Ben’s moves/)
  // Made moves fold, leaving the last one's Undo.
  expect(within(status()).getByRole('button', { name: '5 of 5, show all sent' })).toBeInTheDocument()
  expect(within(status()).getAllByRole('button', { name: 'Undo' })).toHaveLength(1)
})

it('when your last move funds the month, the card says it is funded', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  const initial = tickMonth(adasPayday(), '2026-12')
  const mine = paydaySteps(monthPaydayPlans(initial, '2026-12').plans).filter(row => row.personId === 'ada').at(-1)!
  delete initial.ticks!['2026-12']![mine.key]
  render(<Live initial={initial} today="2026-11-30" onOpen={vi.fn()}/>)
  fireEvent.click(within(status()).getByRole('button', { name: 'Sent it' }))
  expect(within(status()).getByRole('heading', { level: 2 })).toHaveTextContent('All moves ticked')
  expect(headline()).toBe('December is funded.')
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
  const title = within(status()).getByText(/Amex question/)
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

it('a pot whose account has no owner offers Set owner, and its button name carries no owner', () => {
  const document = seed()
  for (const account of document.budget.accounts) account.ownerPersonIds = account.id === 'ben' ? [] : account.ownerPersonIds
  const onOpen = renderHome(document, '2026-11-10')
  expect(within(pots()).getByRole('button', { name: /^Open (No owner )?Spending, £/ })).toBeInTheDocument()
  fireEvent.click(within(pots()).getByRole('button', { name: 'Set owner' }))
  expect(onOpen).toHaveBeenLastCalledWith({ view: 'settings', section: 'accounts' })
})


it('a pot that is over while spending is missing says at least how much', () => {
  const document = seed()
  document.card!.transactions.push({ id: 'AT26999', cardId: 'amex', date: '2026-11-07', description: 'BIG SHOP', merchant: 'BIG SHOP', amountPence: 40000, kind: 'purchase', cardSuffix: '41001', statementKey: 'amex:2026-11-24', personId: 'ada', importedAt: 'x', sort: { lines: [{ amountPence: 40000, destination: { kind: 'pot', potId: 'groceries' } }], by: 'person', at: 'x' } })
  renderHome(document, '2026-11-17')
  const groceries = within(screen.getByRole('region', { name: 'Pots' })).getAllByRole('listitem').find(row => row.textContent!.startsWith('Groceries'))!
  expect(groceries).toHaveClass('is-over')
  expect(groceries).toHaveTextContent(/At least £[\d,.]+ over/)
  expect(within(groceries).getByRole('button')).toHaveAccessibleName(/over, of £325\.47.*recorded to 8 November$/)
})

it('says the plan shortfall in the headline, with one way to fix it', () => {
  window.localStorage.setItem('north.transferPerson', 'both')
  const onOpen = renderHome(adasPayday(), '2026-11-10')
  expect(headline()).toBe('November is £1,141.87 more than your pay.')
  const ways = screen.getAllByRole('button', { name: 'Change the plan' })
  expect(ways).toHaveLength(1)
  fireEvent.click(ways[0]!)
  expect(onOpen).toHaveBeenLastCalledWith(expect.objectContaining({ view: 'plan', month: '2026-11' }))
})


it('bill pots pair a status with its icon, or show what they have spare', () => {
  renderHome(seed(), '2026-11-10')
  const row = (name: string) => within(pots()).getByRole('button', { name: new RegExp(`^Open ${name},`) })
  expect(row('Bills').querySelector('.status--item svg')).not.toBeNull()
  expect(row('Bills')).toHaveTextContent('Covered£796.03 spare · £154.17 still due')
  expect(row('Emergency')).toHaveTextContent('Not checkedAdd its balance')
})
