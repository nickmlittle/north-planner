// @vitest-environment jsdom
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import App from './App'
import { budgetStorageKey } from './state/useBudgetDocument'
import { decodeBudgetDocument, newBudgetDocument } from './domain/budgetDocument'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { preloadScreens, savedMixedTransferDocument, savedTransferDocument } from './App.testkit'
import { sortTransaction } from './domain/cardSorting'
import { sortFlow } from './domain/reviewFlow'

// Small fixtures still drive search and filters; the threshold has its own test.
vi.mock('./pages/planListConfig', () => ({ PLAN_FILTER_MIN_ITEMS: 0 }))
afterEach(() => { cleanup(); localStorage.clear(); window.history.replaceState(null, '', '/'); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers() })
beforeAll(preloadScreens)

it('opens an account’s items in Plan from its step and comes back to that step with Back and Forward', async () => {
  // A desk with no device person: Payday asks who's sending, and remembers it (K8).
  localStorage.setItem('north.paydaySender', 'alex')
  localStorage.setItem(budgetStorageKey, JSON.stringify(savedTransferDocument()))
  window.history.replaceState(null, '', '/?view=budget&budgetView=transfers&month=2026-02')
  render(<App />)
  const alex = await screen.findByRole('region', { name: 'Alex steps' })
  expect(within(alex).getAllByRole('listitem').map(step => step.textContent)).toEqual(['Send to Monzo Alex£50.001 item'])
  const seeItems = within(alex).getByRole('button', { name: 'See 1 item for Monzo Alex' })
  const originalLength = window.history.length
  fireEvent.click(seeItems)
  expect(window.location.search).toContain('view=plan')
  expect(window.location.search).toContain('planDestination=account%3Aaccount-1')
  expect(window.location.search).toContain('month=2026-02')
  expect(window.history.length).toBe(originalLength + 1)
  const banner = await screen.findByRole('region', { name: 'Plan destination filter' })
  expect(banner).toHaveTextContent('Monzo Alex')
  expect(document.querySelector('.plan-toolbar-count')).toHaveTextContent('1 item · ')
  fireEvent.click(within(banner).getByRole('button', { name: 'Back to Payday' }))
  await waitFor(() => expect(window.location.search).toContain('flow=payday'))
  await waitFor(() => expect(within(screen.getByRole('region', { name: 'Alex steps' })).getByRole('button', { name: /^See 1 item/ })).toHaveFocus())
  window.history.forward()
  expect(await screen.findByRole('region', { name: 'Plan destination filter' })).toBeInTheDocument()
})

it('scopes Plan to a pot destination link for the selected month', async () => {
  localStorage.setItem(budgetStorageKey, JSON.stringify(savedMixedTransferDocument()))
  window.history.replaceState(null, '', '/?view=budget&budgetView=plan&month=2026-02&planDestination=pot%3Abills-pot')
  render(<App />)
  const banner = await screen.findByRole('region', { name: 'Plan destination filter' })
  const count = () => document.querySelector('.plan-toolbar-count')
  expect(banner).toHaveTextContent('Bills pot · Monzo Alex')
  expect(count()).toHaveTextContent('1 item · £50.00')
  expect(screen.queryByRole('button', { name: /Alex, 1 item\b/ })).not.toBeInTheDocument()
  fireEvent.change(screen.getByPlaceholderText('Search items'), { target: { value: 'unmatched' } })
  expect(count()).toHaveTextContent('0 items · £0.00')
  fireEvent.change(screen.getByPlaceholderText('Search items'), { target: { value: '' } })
  const item = screen.getByRole('button', { name: 'Power' })
  expect(screen.queryByRole('button', { name: 'Rent' })).not.toBeInTheDocument()
  fireEvent.click(item)
  const form = screen.getByRole('dialog', { name: 'Edit item' })
  expect(form).toHaveTextContent('February 2026')
  fireEvent.change(within(form).getByLabelText('Amount'), { target: { value: '75' } })
  fireEvent.click(within(form).getByRole('button', { name: 'Save item' }))
  expect(form).not.toBeInTheDocument()
  expect(count()).toHaveTextContent('1 item · £75.00')
})

it('distinguishes direct-account items and can clear the contextual Plan filter', async () => {
  localStorage.setItem(budgetStorageKey, JSON.stringify(savedMixedTransferDocument()))
  window.history.replaceState(null, '', '/?view=budget&budgetView=plan&month=2026-02&planDestination=direct%3Aaccount-1')
  render(<App />)
  expect(await screen.findByRole('button', { name: 'Rent' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Power' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Clear destination filter' }))
  expect(window.location.search).not.toContain('planDestination')
  expect(screen.queryByRole('region', { name: 'Plan destination filter' })).not.toBeInTheDocument()
  window.history.back()
  await waitFor(() => expect(new URLSearchParams(window.location.search).get('planDestination')).toBe('direct:account-1'))
  expect(screen.getByRole('region', { name: 'Plan destination filter' })).toHaveFocus()
})

it('shows both direct and pot items when a step opens its account in Plan', async () => {
  // A desk with no device person: Payday asks who's sending, and remembers it (K8).
  localStorage.setItem('north.paydaySender', 'alex')
  localStorage.setItem(budgetStorageKey, JSON.stringify(savedMixedTransferDocument()))
  window.history.replaceState(null, '', '/?view=budget&budgetView=transfers&month=2026-02')
  render(<App />)
  const alex = await screen.findByRole('region', { name: 'Alex steps' })
  fireEvent.click(within(alex).getByRole('button', { name: /^See 2 items/ }))
  expect(new URLSearchParams(window.location.search).get('planDestination')).toBe('account:account-1')
  expect(document.querySelector('.plan-toolbar-count')).toHaveTextContent('2 items · ')
  expect(screen.getByRole('button', { name: 'Rent' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Power' })).toBeInTheDocument()
})

it('keeps a direct Plan destination URL understandable when its pot is unavailable', async () => {
  localStorage.setItem(budgetStorageKey, JSON.stringify(savedMixedTransferDocument()))
  window.history.replaceState(null, '', '/?view=budget&budgetView=plan&month=2026-02&planDestination=pot%3Amissing')
  render(<App />)
  const banner = await screen.findByRole('region', { name: 'Plan destination filter' })
  expect(banner).toHaveTextContent('Destination no longer available')
  expect(document.querySelector('.plan-toolbar-count')).toHaveTextContent('0 items · £0.00')
  expect(screen.getByText(/No items go to Destination no longer available/)).toBeVisible()
  fireEvent.click(within(banner).getByRole('button', { name: 'Clear destination filter' }))
  expect(window.location.search).not.toContain('planDestination')
})

it('keeps a scoped empty Plan state after removal and returns to an empty Payday', async () => {
  // A desk with no device person: Payday asks who's sending, and remembers it (K8).
  localStorage.setItem('north.paydaySender', 'alex')
  localStorage.setItem(budgetStorageKey, JSON.stringify(savedTransferDocument()))
  window.history.replaceState(null, '', '/?view=budget&budgetView=transfers&month=2026-02')
  render(<App />)
  const alex = await screen.findByRole('region', { name: 'Alex steps' })
  fireEvent.click(within(alex).getByRole('button', { name: /^See 1 item/ }))
  fireEvent.click(await screen.findByRole('button', { name: 'Rent' }))
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Edit item' })).getByRole('button', { name: 'Remove item' }))
  const confirmDialog = screen.getByRole('dialog', { name: 'Remove Rent?' })
  expect(confirmDialog).toHaveTextContent('Changes apply: February 2026 onward.')
  fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Remove item' }))
  expect(document.querySelector('.plan-toolbar-count')).toHaveTextContent('0 items')
  expect(screen.getByText(/No items go to/)).toBeVisible()
  window.history.back()
  await waitFor(() => expect(window.location.search).toContain('flow=payday'))
  expect(screen.getByText(/Nothing to send yet/)).toBeVisible()
  window.history.forward()
  await waitFor(() => expect(window.location.search).toContain('view=plan'))
  await waitFor(() => expect(screen.getByRole('region', { name: 'Plan destination filter' })).toHaveFocus())
  expect(document.querySelector('.plan-toolbar-count')).toHaveTextContent('0 items')
})

it('offers View Payday for a direct filtered link in the selected month', async () => {
  // A desk with no device person: Payday asks who's sending, and remembers it (K8).
  localStorage.setItem('north.paydaySender', 'alex')
  localStorage.setItem(budgetStorageKey, JSON.stringify(savedMixedTransferDocument()))
  window.history.replaceState(null, '', '/?view=budget&budgetView=plan&month=2026-02&planDestination=pot%3Abills-pot')
  render(<App />)
  const banner = await screen.findByRole('region', { name: 'Plan destination filter' })
  fireEvent.click(within(banner).getByRole('button', { name: 'View Payday' }))
  expect(window.location.search).toContain('flow=payday')
  expect(window.location.search).toContain('month=2026-02')
  expect(await screen.findByRole('region', { name: 'Alex steps' })).toBeInTheDocument()
})

it('has no matrix on the phone’s Payday', async () => {
  // A desk with no device person: Payday asks who's sending, and remembers it (K8).
  localStorage.setItem('north.paydaySender', 'alex')
  localStorage.setItem(budgetStorageKey, JSON.stringify(savedMixedTransferDocument()))
  window.history.replaceState(null, '', '/?view=budget&budgetView=transfers&month=2026-02')
  render(<App />)
  expect(await screen.findByRole('region', { name: 'Alex steps' })).toBeInTheDocument()
  expect(screen.queryByRole('group', { name: 'Transfers view' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Matrix' })).not.toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'Transfer matrix' })).not.toBeInTheDocument()
})

it('shows the step list for an old destination detail link', async () => {
  // A desk with no device person: Payday asks who's sending, and remembers it (K8).
  localStorage.setItem('north.paydaySender', 'alex')
  localStorage.setItem(budgetStorageKey, JSON.stringify(savedTransferDocument()))
  window.history.replaceState(null, '', '/?view=budget&budgetView=transfers&month=2026-02&transferAccount=account-1')
  render(<App />)
  expect(await screen.findByRole('region', { name: 'Alex steps' })).toBeInTheDocument()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  // At a desk, Not you? asks who's sending again (K8).
  fireEvent.click(screen.getByRole('button', { name: 'Not you?' }))
  fireEvent.click(within(screen.getByRole('region', { name: 'Who’s sending?' })).getByRole('button', { name: 'Sam' }))
  expect(screen.getByRole('region', { name: 'Sam steps' })).toHaveTextContent('Send to Monzo Alex£50.00')
  // The retired parameter goes on the next navigation.
  fireEvent.click(within(screen.getByRole('navigation', { name: 'Mobile navigation' })).getByRole('button', { name: 'Plan' }))
  expect(window.location.search).not.toContain('transferAccount')
})

it('counts Home’s tasks in the nav, opens a task’s screen with “← Home” back', async () => {
  const saved = newBudgetDocument()
  const month = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`
  saved.household = { name: 'Home', adults: [{ id: 'a', name: 'Alex' }, { id: 'b', name: 'Bea' }] }
  saved.workflow.setupComplete = true
  saved.budget.categories = [{ id: 'bills', name: 'Bills' }]
  saved.budget.accounts = [{ id: 'bea', name: 'Current', provider: 'Monzo', ownerPersonIds: ['b'] }]
  saved.budget.incomeSources = [{ id: 'ia', personId: 'a', name: 'Job', type: 'employment', baseAmountPence: 100000, changes: {} }, { id: 'ib', personId: 'b', name: 'Job', type: 'employment', baseAmountPence: 10000, changes: {} }]
  saved.budget.snapshots[month] = { items: [{ id: 'gym', name: 'Gym', categoryId: 'bills', destination: { kind: 'account', accountId: 'bea' }, entryAmountPence: 14000, amountPence: 14000, frequency: 'monthly', funding: 'single', singleFunderId: 'b' }] }
  localStorage.setItem(budgetStorageKey, JSON.stringify(saved))
  render(<App />)
  const tasks = await screen.findByRole('list', { name: 'Things to do' })
  // Bea funds her own account: her send is her task (audit 9).
  const send = within(tasks).getByText(`Send ${new Date().toLocaleDateString('en-GB', { month: 'long' })}’s money`).closest('li')!
  expect(screen.queryByText(/Bring the plan back/)).toBeNull()
  fireEvent.click(within(send).getByRole('button'))
  // It lands on Bea's Payday (sections plan §2.6).
  expect(window.location.search).toContain('flow=payday')
  expect(window.location.search).toContain('person=b')
  // Opened from Home: "← Home" above the page goes back (audit 9).
  fireEvent.click(await screen.findByRole('button', { name: 'Home' }))
  await waitFor(() => expect(within(screen.getByRole('navigation', { name: 'Mobile navigation' })).getByRole('button', { name: /^Home(, \d+ to do)?$/ })).toHaveAttribute('aria-current', 'page'))
  expect(within(screen.getByRole('navigation', { name: 'Mobile navigation' })).getByRole('button', { name: /^Home, \d+ to do$/ })).toBeInTheDocument()
})

it('Sort N transactions after a bring-in from Home lands on the Sort flow', async () => {
  vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {})
  localStorage.setItem(budgetStorageKey, JSON.stringify(decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))))
  vi.setSystemTime(new Date(2026, 11, 9))
  window.history.replaceState(null, '', '/?view=home&month=2026-11')
  render(<App />)
  // Pots' Upload (the Upload task may sit under Show more on a phone).
  fireEvent.click(within(await screen.findByRole('region', { name: 'Pots' })).getByRole('button', { name: 'Upload' }))
  const dialog = await screen.findByRole('dialog', { name: 'Upload' })
  const file = new File([readFileSync(resolve(process.cwd(), 'docs/fixtures/amex-export-sample.xlsx'))], 'activity.xlsx')
  fireEvent.change(within(dialog).getByLabelText('Choose the Excel file'), { target: { files: [file] } })
  fireEvent.click(await within(dialog).findByRole('button', { name: /^Sort \d+ transactions?$/ }, { timeout: 5000 }))
  await waitFor(() => expect(window.location.search).toContain('flow=sort'))
  expect(screen.queryByRole('dialog', { name: 'Upload' })).not.toBeInTheDocument()
})

it('takes the Amex record’s Spending tab back to its top level, and opens Home on today’s month', async () => {
  const seeded = decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
  localStorage.setItem(budgetStorageKey, JSON.stringify(seeded))
  window.history.replaceState(null, '', '/?view=month&month=2026-11&pot=amex-pot')
  render(<App />)
  const nav = () => within(screen.getByRole('navigation', { name: 'Mobile navigation' }))
  expect(await screen.findByRole('heading', { name: 'Amex' }, { timeout: 5000 })).toBeInTheDocument()
  // The old Month link lands on the Amex pot's page; Spending's own tab, on that page, goes back to the pots, still November.
  expect(window.location.search).toBe('?view=spending&month=2026-11&pot=amex-pot')
  fireEvent.click(nav().getByRole('button', { name: /^Spending/ }))
  expect(window.location.search).toBe('?view=spending&month=2026-11')
  await waitFor(() => expect(screen.queryByRole('navigation', { name: 'Breadcrumb' })).not.toBeInTheDocument())
  // Home doesn't follow the month last viewed.
  fireEvent.click(nav().getByRole('button', { name: /^Home(, \d+ to do)?$/ }))
  expect(window.location.search).toBe('?view=home')
  // Spending's own tab, on a bill under Spending › Amex: back to Spending's own page.
  window.history.pushState(null, '', '/?view=spending&section=statements&statement=amex%3A2026-10-24')
  window.dispatchEvent(new PopStateEvent('popstate'))
  fireEvent.click(await waitFor(() => nav().getByRole('button', { name: /^Spending/ })))
  expect(window.location.search).toBe('?view=spending')
})

it('opens a tracked pot as a filter on Spending', async () => {
  const seeded = decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
  localStorage.setItem(budgetStorageKey, JSON.stringify(seeded))
  window.history.replaceState(null, '', '/?view=month&month=2026-11&pot=groceries')
  render(<App />)
  await waitFor(() => expect(window.location.search).toBe('?view=spending&month=2026-11&pot=groceries'), { timeout: 5000 })
  expect(await screen.findByRole('button', { name: /^Remove filter: Groceries/ }, { timeout: 5000 })).toBeInTheDocument()
})

it('keeps the pot filter in the URL and preserves Spending controls', async () => {
  const seeded = decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
  localStorage.setItem(budgetStorageKey, JSON.stringify(seeded))
  window.history.replaceState(null, '', '/?view=spending&month=2026-11')
  render(<App />)
  const search = await screen.findByLabelText('Search transactions')
  fireEvent.change(search, { target: { value: 'tesco' } })
  fireEvent.click(screen.getByRole('button', { name: /^Groceries:/ }))
  await waitFor(() => expect(new URLSearchParams(window.location.search).get('pot')).toBe('groceries'))
  expect(screen.getByLabelText('Search transactions')).toHaveValue('tesco')
  fireEvent.click(screen.getByRole('button', { name: 'Remove filter: Groceries' }))
  await waitFor(() => expect(new URLSearchParams(window.location.search).has('pot')).toBe(false))
  expect(screen.getByLabelText('Search transactions')).toHaveValue('tesco')
  fireEvent.click(screen.getByRole('button', { name: /^Groceries:/ }))
  await waitFor(() => expect(new URLSearchParams(window.location.search).get('pot')).toBe('groceries'))
  fireEvent.click(screen.getByRole('button', { name: /^Filter/ }))
  const filterDialog = await screen.findByRole('dialog', { name: 'Filter' })
  fireEvent.click(within(filterDialog).getByRole('button', { name: 'Clear' }))
  await waitFor(() => expect(new URLSearchParams(window.location.search).has('pot')).toBe(false))
})

it('Moved returns to what opened Moves, with the toast and Undo there', async () => {
  const seeded = decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
  localStorage.setItem(budgetStorageKey, JSON.stringify(seeded))
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 9, 9, 41))
  window.history.replaceState(null, '', '/?view=flow&flow=moves')
  render(<App />)
  const movesSaved = () => JSON.parse(localStorage.getItem(budgetStorageKey)!).card.moves?.length ?? 0
  const before = movesSaved()
  fireEvent.click(await screen.findByRole('button', { name: 'Moved £140.59' }, { timeout: 5000 }))
  // Opened cold, Moves lands on Spending; the toast describes only this visit.
  await waitFor(() => expect(window.location.search).toBe('?view=spending'))
  const toast = await screen.findByText('Moved £140.59')
  await waitFor(() => expect(movesSaved()).toBe(before + 1))
  fireEvent.click(within(toast).getByRole('button', { name: 'Undo' }))
  await waitFor(() => expect(movesSaved()).toBe(before))
})

it('Moved from Sort goes back past Sort to where the loop was opened, with the toast there', async () => {
  // The baseline with one row left to sort.
  let seeded = decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
  const left = sortFlow(seeded, '2026-12-09')!.toSort
  for (const row of left.slice(1)) seeded = sortTransaction(seeded, row.id, [{ amountPence: row.amountPence, destination: { kind: 'pot', potId: 'groceries' } }], new Date(2026, 11, 9, 9))
  localStorage.setItem(budgetStorageKey, JSON.stringify(seeded))
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 9, 9, 41))
  window.history.replaceState(null, '', '/?view=spending')
  render(<App />)
  fireEvent.click(await screen.findByRole('button', { name: /^1 to sort/ }, { timeout: 5000 }))
  await waitFor(() => expect(window.location.search).toBe('?view=flow&flow=sort'))
  fireEvent.click(within(await screen.findByRole('list', { name: 'To sort' })).getAllByRole('button')[0]!)
  fireEvent.click(within(await screen.findByRole('dialog', { name: /^Sort / })).getAllByRole('button', { name: /^Groceries/ })[0]!)
  fireEvent.click((await screen.findAllByRole('button', { name: 'Make the moves' }))[0]!)
  fireEvent.click(await screen.findByRole('button', { name: /^Moved £/ }))
  await waitFor(() => expect(window.location.search).toBe('?view=spending'))
  expect(await screen.findByText(/^Sorted 1 · moved £/)).toBeInTheDocument()
})

it('Moves opened from Home has one way back to Home', async () => {
  const seeded = decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
  localStorage.setItem(budgetStorageKey, JSON.stringify(seeded))
  window.history.replaceState(null, '', '/?view=home')
  window.history.pushState({ northFromHome: true }, '', '/?view=flow&flow=moves')
  render(<App />)
  await screen.findByRole('button', { name: /^Moved £/ }, { timeout: 5000 })
  // Outside the navigation, one button goes back to Home.
  expect(screen.getAllByRole('button', { name: /^(← )?Home$/ }).filter(button => !button.closest('nav'))).toHaveLength(1)
})

it('the sidebar loop line opens Moves once nothing is left to sort, and Moves hides it', async () => {
  let seeded = decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
  for (const row of sortFlow(seeded, '2026-12-09')!.toSort) seeded = sortTransaction(seeded, row.id, [{ amountPence: row.amountPence, destination: { kind: 'pot', potId: 'groceries' } }], new Date(2026, 11, 9, 9))
  localStorage.setItem(budgetStorageKey, JSON.stringify(seeded))
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 9, 9, 41))
  window.history.replaceState(null, '', '/?view=plan')
  render(<App />)
  const nav = within(await screen.findByRole('navigation', { name: 'Main navigation' }, { timeout: 5000 }))
  fireEvent.click(await nav.findByRole('button', { name: /^£[\d,.]+ to move$/ }))
  await waitFor(() => expect(window.location.search).toBe('?view=flow&flow=moves'))
  await screen.findByRole('button', { name: /^Moved £/ })
  expect(nav.queryByRole('button', { name: /to sort|to move/ })).not.toBeInTheDocument()
})

const seedBaseline = () => {
  const seeded = decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
  localStorage.setItem(budgetStorageKey, JSON.stringify(seeded))
}
const outsideNav = (name: RegExp | string) => screen.getAllByRole('button', { name }).filter(button => !button.closest('nav'))

it('Your questions opened from Home has one back link, naming Home', async () => {
  seedBaseline()
  window.history.replaceState(null, '', '/?view=home')
  window.history.pushState({ northFromHome: true }, '', '/?view=flow&flow=questions&person=ada')
  render(<App />)
  await screen.findByRole('heading', { level: 1, name: 'Your questions' })
  expect(outsideNav(/^(← )?Home$/)).toHaveLength(1)
})

it('Check pots opened from Spending names Spending in its back link, and Done goes back there', async () => {
  seedBaseline()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 9, 9, 41))
  window.history.replaceState(null, '', '/?view=spending')
  render(<App />)
  fireEvent.click(await screen.findByRole('button', { name: /^Check against Monzo/ }))
  await screen.findByRole('heading', { level: 1, name: 'Check pots' })
  expect(outsideNav(/^(← )?Spending$/)).toHaveLength(1)
  fireEvent.click(screen.getByRole('button', { name: 'Done' }))
  await waitFor(() => expect(window.location.search).toBe('?view=spending'))
})

it('Check pots opened from Home has one back link, naming Home, and Done goes back to Home', async () => {
  seedBaseline()
  window.history.replaceState(null, '', '/?view=home')
  window.history.pushState({ northFromHome: true }, '', '/?view=flow&flow=check')
  render(<App />)
  await screen.findByRole('heading', { level: 1, name: 'Check pots' })
  expect(outsideNav(/^(← )?Home$/)).toHaveLength(1)
  fireEvent.click(screen.getByRole('button', { name: 'Done' }))
  await waitFor(() => expect(window.location.search).toBe('?view=home'))
})

it('the bill’s old page link opens Pay for that bill, and the Amex page link opens Spending', async () => {
  seedBaseline()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 9, 9, 41))
  window.history.replaceState(null, '', '/?view=spending&section=statements&statement=amex%3A2026-11-24')
  render(<App />)
  await screen.findByRole('heading', { name: 'Pay the November bill' }, { timeout: 5000 })
  cleanup()
  window.history.replaceState(null, '', '/?view=spending&section=amex')
  render(<App />)
  await screen.findByRole('heading', { level: 1, name: /^Spending/ }, { timeout: 5000 })
})

it('Pay → Sort → Moves → Moved comes back to Pay, and its back link names Spending', async () => {
  let seeded = decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
  const left = sortFlow(seeded, '2026-12-09')!.toSort
  for (const row of left.slice(1)) seeded = sortTransaction(seeded, row.id, [{ amountPence: row.amountPence, destination: { kind: 'pot', potId: 'groceries' } }], new Date(2026, 11, 9, 9))
  localStorage.setItem(budgetStorageKey, JSON.stringify(seeded))
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 9, 9, 41))
  window.history.replaceState(null, '', '/?view=spending')
  window.history.pushState({ northBackTo: 'Spending' }, '', '/?view=flow&flow=pay&statement=amex%3A2026-11-24')
  render(<App />)
  await screen.findByRole('heading', { name: 'Pay the November bill' }, { timeout: 5000 })
  expect(outsideNav(/^(← )?Spending$/)).toHaveLength(1)
  fireEvent.click(screen.getByRole('button', { name: 'Sort ›' }))
  await waitFor(() => expect(window.location.search).toBe('?view=flow&flow=sort'))
  fireEvent.click(within(await screen.findByRole('list', { name: 'To sort' })).getAllByRole('button')[0]!)
  fireEvent.click(within(await screen.findByRole('dialog', { name: /^Sort / })).getAllByRole('button', { name: /^Groceries/ })[0]!)
  fireEvent.click((await screen.findAllByRole('button', { name: 'Make the moves' }))[0]!)
  fireEvent.click(await screen.findByRole('button', { name: /^Moved £/ }))
  await screen.findByRole('heading', { name: 'Pay the November bill' })
  expect(window.location.search).toContain('flow=pay')
})
