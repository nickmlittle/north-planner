// @vitest-environment jsdom
import { StrictMode } from 'react'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import App from './App'
import { budgetStorageKey } from './state/useBudgetDocument'
import { navigateTo } from './state/navigation'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { decodeBudgetDocument, newBudgetDocument, type BudgetDocument } from './domain/budgetDocument'
import { completeSetup, expectNoBudgetNavigation, paydayHeading, planHeading, preloadScreens, spendingHeading, withCard } from './App.testkit'
import { setMonth } from './test/months'

// Small fixtures still drive search and filters; the threshold has its own test.
vi.mock('./pages/planListConfig', () => ({ PLAN_FILTER_MIN_ITEMS: 0 }))
afterEach(() => { cleanup(); localStorage.clear(); window.history.replaceState(null, '', '/'); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers() })
beforeAll(preloadScreens)

it('keeps the sidebar controls and routes between Settings, Spending and Plan', async () => {
  render(<App />)
  await completeSetup()
  fireEvent.click(screen.getByRole('button', { name: 'Expand sidebar' }))
  expect(screen.getByRole('button', { name: 'Collapse sidebar' })).toHaveAttribute('aria-expanded', 'true')
  expect(within(screen.getByRole('complementary', { name: 'Application navigation' })).getAllByText('north.')).toHaveLength(1)
  const nav = screen.getByRole('navigation', { name: 'Main navigation' })
  fireEvent.click(within(nav).getByRole('button', { name: 'Alex' }))
  expect(await screen.findByRole('heading', { level: 1, name: 'Settings' })).toBeVisible()
  // jsdom gets the phone presentation: Settings is a list of its sections.
  expect(within(screen.getByRole('list', { name: 'Settings sections' })).getByRole('button', { name: /^Household/ })).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Continue to Plan' })).not.toBeInTheDocument()
  expect(window.location.search).toContain('view=settings')
  fireEvent.click(within(nav).getByRole('button', { name: /^Spending/ }))
  expect(await spendingHeading()).toBeVisible()
  expect(window.location.search).toContain('view=spending')
  expect(within(nav).getByRole('button', { name: /^Spending/ })).toHaveAttribute('aria-current', 'page')
  fireEvent.click(within(nav).getByRole('button', { name: 'Plan' }))
  expect(window.location.search).toContain('view=plan')
  expect(within(nav).getByRole('button', { name: 'Plan' })).toHaveAttribute('aria-current', 'page')
  fireEvent.click(screen.getByRole('button', { name: 'Collapse sidebar' }))
  expect(screen.getByRole('button', { name: 'Expand sidebar' })).toHaveAttribute('aria-expanded', 'false')
})

it('keeps the selected mobile destination and month in the URL and browser history', async () => {
  render(<App />)
  await completeSetup()
  const nav = screen.getByRole('navigation', { name: 'Mobile navigation' })
  const spending = within(nav).getByRole('button', { name: /^Spending/ })
  const plan = within(nav).getByRole('button', { name: 'Plan' })
  expect(within(nav).getByRole('button', { name: /^Home(, \d+ to do)?$/ })).toHaveAttribute('aria-current', 'page')
  fireEvent.click(plan)
  await planHeading()
  expect(plan).toHaveAttribute('aria-current', 'page')
  const firstLength = window.history.length
  fireEvent.click(plan)
  expect(window.history.length).toBe(firstLength)
  act(() => navigateTo({ month: `${new Date().getFullYear() + 1}-03` }))
  const selectedMonth = new URLSearchParams(window.location.search).get('month')
  expect(selectedMonth).toMatch(/-03$/)
  // Plan's own tab goes back to now.
  fireEvent.click(plan)
  expect(window.location.search).toBe('?view=plan')
  window.history.back()
  await waitFor(() => expect(new URLSearchParams(window.location.search).get('month')).toBe(selectedMonth))
  // Another tab opens at Home's month, not the month last viewed on Plan.
  fireEvent.click(spending)
  expect(window.location.search).toBe('?view=spending')
  expect(spending).toHaveAttribute('aria-current', 'page')
  window.history.back()
  await waitFor(() => expect(new URLSearchParams(window.location.search).get('month')).toBe(selectedMonth))
  window.history.forward()
  await waitFor(() => expect(window.location.search).toBe('?view=spending'))
  fireEvent.click(screen.getByRole('button', { name: 'Account and settings' }))
  expect(await screen.findByRole('heading', { level: 1, name: 'Settings' })).toBeVisible()
  fireEvent.click(spending)
  expect(await spendingHeading()).toBeVisible()
  expect(spending).toHaveAttribute('aria-current', 'page')
})

it('opens Settings from the mobile account button without an intermediate sheet', async () => {
  render(<App />)
  await completeSetup()
  const trigger = screen.getByRole('button', { name: 'Account and settings' })
  fireEvent.click(trigger)
  expect(await screen.findByRole('heading', { level: 1, name: 'Settings' })).toBeVisible()
  expect(screen.queryByRole('dialog', { name: 'Account and settings' })).not.toBeInTheDocument()
})

it('opens a tracked-pot link on Spending with the pot filter in the URL', async () => {
  const saved = withCard()
  localStorage.setItem(budgetStorageKey, JSON.stringify(saved))
  window.history.replaceState(null, '', '/?view=spending&pot=groceries')
  render(<App />)
  expect(await spendingHeading()).toBeVisible()
  await waitFor(() => expect(window.location.search).toBe('?view=spending&pot=groceries'))
})

it('maps removed page URLs to the retained screens', async () => {
  const saved = newBudgetDocument()
  saved.household = { name: 'Alex household', adults: [{ id: 'alex', name: 'Alex' }] }
  saved.workflow.setupComplete = true
  localStorage.setItem(budgetStorageKey, JSON.stringify(saved))
  window.history.replaceState(null, '', '/?view=dashboard&settings=tax&budgetView=amex')
  render(<App />)
  expect(await planHeading()).toBeVisible()
  expect(window.location.search).not.toMatch(/settings=|budgetView/)
  expect(screen.queryByText('Amex statement')).not.toBeInTheDocument()
})

it.each([
  ['?view=spending&section=trends', spendingHeading, '?view=spending'],
  ['?view=plan&section=try-it', planHeading, '?view=plan'],
  ['?view=flow&flow=close', spendingHeading, '?view=spending'],
])('sends the retired link %s to its parent page', async (url, heading, canonical) => {
  const saved = newBudgetDocument()
  saved.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }] }
  saved.workflow.setupComplete = true
  localStorage.setItem(budgetStorageKey, JSON.stringify(saved))
  window.history.replaceState(null, '', `/${url}`)
  render(<App />)
  await waitFor(() => expect(window.location.search).toBe(canonical))
  expect(await heading()).toBeVisible()
})

it('opens old Transfers links on the Payday flow, and keeps Plan’s search across trips to Spending', async () => {
  const saved = newBudgetDocument()
  saved.household = { name: 'Alex household', adults: [{ id: 'alex', name: 'Alex' }] }
  saved.workflow.setupComplete = true
  // Search appears from five items.
  saved.budget.accounts = [{ id: 'joint', name: 'Joint', provider: 'Monzo', ownerPersonIds: ['alex'] }]
  saved.budget.categories = [{ id: 'home', name: 'Home' }]
  setMonth(saved.budget, '2026-02', ['Groceries', 'Rent', 'Power', 'Water', 'Phone'].map((name, index) => ({ id: `i${index}`, name, categoryId: 'home', destination: { kind: 'account' as const, accountId: 'joint' }, frequency: 'monthly' as const, entryAmountPence: 1000, amountPence: 1000, funding: 'equal' as const })))
  localStorage.setItem(budgetStorageKey, JSON.stringify(saved))
  window.history.replaceState(null, '', '/?view=budget&budgetView=transfers&month=2026-02')
  render(<App />)
  await paydayHeading()
  expect(window.location.search).toBe('?view=flow&month=2026-02&flow=payday')
  const nav = screen.getByRole('navigation', { name: 'Mobile navigation' })
  expect(screen.getByRole('heading', { level: 1, name: 'Payday, February 2026' })).toBeInTheDocument()
  fireEvent.click(within(nav).getByRole('button', { name: 'Plan' }))
  await planHeading()
  fireEvent.change(screen.getByLabelText('Search items'), { target: { value: 'Groceries' } })
  fireEvent.click(within(nav).getByRole('button', { name: /^Spending/ }))
  await spendingHeading()
  fireEvent.click(within(nav).getByRole('button', { name: 'Plan' }))
  expect(screen.getByLabelText('Search items')).toHaveValue('Groceries')
})

it('gates direct budget URLs until household setup is complete', () => {
  window.history.replaceState(null, '', '/?view=budget&budgetView=transfers')
  render(<App />)
  expect(screen.getByRole('heading', { name: 'Your household' })).toBeVisible()
  expectNoBudgetNavigation()
})

it('keeps a set-up household with a blank name on Settings until it is fixed', async () => {
  const saved = newBudgetDocument()
  saved.household = { name: '', adults: [{ id: 'alex', name: 'Alex' }] }
  saved.workflow.setupComplete = true
  localStorage.setItem(budgetStorageKey, JSON.stringify(saved))
  window.history.replaceState(null, '', '/?view=plan')
  render(<App />)
  expect(await screen.findByRole('heading', { level: 1, name: 'Settings' })).toBeVisible()
  expect(screen.getByRole('alert')).toHaveTextContent('Enter a household name and at least one adult name.')
  expectNoBudgetNavigation()
  fireEvent.change(screen.getByLabelText('Household name'), { target: { value: 'Home' } })
  fireEvent.blur(screen.getByLabelText('Household name'))
  expect(await planHeading()).toBeVisible()
})

it('walks setup one step at a time: Household, Adults, then Pay', async () => {
  window.history.replaceState(null, '', '/?view=budget&budgetView=plan&month=2026-11')
  render(<App />)
  expect(screen.getByRole('list', { name: 'Setup steps' }).querySelector('[aria-current="step"]')).toHaveTextContent('Household')
  fireEvent.change(screen.getByLabelText('Household name'), { target: { value: 'Home' } })
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
  expect(screen.getByRole('heading', { name: 'Who’s in the household?' })).toHaveFocus()
  expectNoBudgetNavigation()
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Add at least one adult and give each a name.')
  fireEvent.change(screen.getByLabelText('Adult 1 name'), { target: { value: 'Ada' } })
  fireEvent.click(screen.getByRole('button', { name: '+ Add an adult' }))
  fireEvent.change(screen.getByLabelText('Adult 2 name'), { target: { value: 'Ben' } })
  fireEvent.click(screen.getByRole('button', { name: 'Back' }))
  expect(screen.getByLabelText('Household name')).toHaveValue('Home')
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
  expect(screen.getByLabelText('Adult 2 name')).toHaveValue('Ben')
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
  expect(screen.getByRole('heading', { name: 'Monthly pay' })).toHaveFocus()
  expectNoBudgetNavigation()
  fireEvent.change(screen.getByLabelText('Ada’s monthly take-home pay'), { target: { value: 'lots' } })
  fireEvent.click(screen.getByRole('button', { name: 'Finish setup' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Enter pay as an amount in pounds')
  expect(screen.getByRole('heading', { name: 'Monthly pay' })).toBeVisible()
  fireEvent.change(screen.getByLabelText('Ada’s monthly take-home pay'), { target: { value: '2,450.50' } })
  fireEvent.change(screen.getByLabelText('Ben’s monthly take-home pay'), { target: { value: '1800' } })
  // Where Ada's pay lands: a new account, added here; incomplete, it asks for the bank first.
  const landing = screen.getAllByLabelText(/^Where does it land\?/)
  fireEvent.change(landing[0]!, { target: { value: '__new__' } })
  fireEvent.click(screen.getByRole('button', { name: 'Finish setup' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Enter the bank and account type')
  fireEvent.change(within(screen.getByRole('group', { name: 'Ada’s pay account' })).getByLabelText('Bank / provider'), { target: { value: 'Starling' } })
  fireEvent.click(screen.getByRole('button', { name: 'Finish setup' }))
  await screen.findByRole('region', { name: 'Next' })
  expect(window.location.search).toContain('view=home')
  const saved = JSON.parse(localStorage.getItem(budgetStorageKey)!)
  const [ada, ben] = saved.household.adults
  expect(saved.workflow.setupComplete).toBe(true)
  expect(saved.budget.accounts).toMatchObject([{ provider: 'Starling', accountTypeId: 'current-account', ownerPersonIds: [ada.id] }])
  expect(saved.budget.incomeSources).toMatchObject([
    { personId: ada.id, name: 'Pay', type: 'employment', baseAmountPence: 245050, baseEffectiveFrom: '2026-11', landsInAccountId: saved.budget.accounts[0].id },
    { personId: ben.id, name: 'Pay', type: 'employment', baseAmountPence: 180000, baseEffectiveFrom: '2026-11' },
  ])
  expect(saved.budget.incomeSources[1].landsInAccountId).toBeUndefined()
})

it('resumes setup at the first unfinished step and saves no income when pay is skipped', async () => {
  const saved = newBudgetDocument()
  saved.household = { name: 'Home', adults: [{ id: 'a', name: '' }] }
  localStorage.setItem(budgetStorageKey, JSON.stringify(saved))
  const first = render(<App />)
  expect(screen.getByRole('heading', { name: 'Who’s in the household?' })).toBeVisible()
  fireEvent.change(screen.getByLabelText('Adult 1 name'), { target: { value: 'Ada' } })
  first.unmount()
  render(<App />)
  expect(screen.getByRole('heading', { name: 'Monthly pay' })).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Skip for now' }))
  await screen.findByRole('region', { name: 'Next' })
  expect(JSON.parse(localStorage.getItem(budgetStorageKey)!).budget.incomeSources).toEqual([])
  fireEvent.click(within(screen.getByRole('navigation', { name: 'Mobile navigation' })).getByRole('button', { name: 'Plan' }))
  await planHeading()
  expect(screen.getByRole('heading', { name: 'Start your plan' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Add your first item' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Add income' })).toBeVisible()
})

it('opens on Home, and an old budget link without a view opens Plan', async () => {
  const saved = newBudgetDocument()
  saved.household = { name: 'Home', adults: [{ id: 'a', name: 'Alex' }] }
  saved.workflow.setupComplete = true
  localStorage.setItem(budgetStorageKey, JSON.stringify(saved))
  const first = render(<App />)
  const nav = () => within(screen.getByRole('navigation', { name: 'Mobile navigation' }))
  expect(nav().getByRole('button', { name: /^Home(, \d+ to do)?$/ })).toHaveAttribute('aria-current', 'page')
  expect(await screen.findByRole('region', { name: 'Next' })).toBeInTheDocument()
  expect(document.title).toBe('Home · North')
  fireEvent.click(nav().getByRole('button', { name: /^Spending/ }))
  expect(window.location.search).toContain('view=spending')
  first.unmount()
  window.history.replaceState(null, '', '/')
  render(<App />)
  expect(nav().getByRole('button', { name: /^Home(, \d+ to do)?$/ })).toHaveAttribute('aria-current', 'page')
  cleanup()
  window.history.replaceState(null, '', '/?view=budget')
  render(<App />)
  expect(nav().getByRole('button', { name: 'Plan' })).toHaveAttribute('aria-current', 'page')
  expect(window.location.search).toBe('?view=plan')
})

it('stays quiet when saved and removes the mobile drawer', async () => {
  render(<App />)
  await completeSetup()
  expect(document.querySelector('.sidebar-status')).toBeNull()
  expect(screen.getByRole('button', { name: 'Account and settings' }).textContent).toBe('')
  expect(screen.queryByRole('button', { name: 'Open navigation menu' })).not.toBeInTheDocument()
  expect(document.querySelector('.mobile-sidebar-scrim')).toBeNull()
})

it('follows old Household, Rules and This month links to Settings and Spending through browser navigation', async () => {
  render(<App />)
  await completeSetup()
  window.history.replaceState(null, '', '/?view=household')
  fireEvent(window, new PopStateEvent('popstate'))
  expect(await screen.findByRole('heading', { level: 1, name: 'Settings' })).toBeVisible()
  await waitFor(() => expect(window.location.search).toBe('?view=settings&section=household'))
  expect(within(screen.getByRole('navigation', { name: 'Main navigation' })).getByRole('button', { name: 'Alex' })).toHaveAttribute('aria-current', 'page')
  window.history.replaceState(null, '', '/?view=spending&spendingView=rules')
  fireEvent(window, new PopStateEvent('popstate'))
  await waitFor(() => expect(window.location.search).toBe('?view=settings&section=rules'))
  window.history.replaceState(null, '', '/?view=spending&spendingView=month&month=2026-10')
  fireEvent(window, new PopStateEvent('popstate'))
  expect(await spendingHeading()).toHaveTextContent('Spending')
  await waitFor(() => expect(window.location.search).toBe('?view=spending&month=2026-10'))
  expect(document.title).toBe('Spending · October 2026 · North')
  window.history.replaceState(null, '', '/?view=budget&budgetView=plan')
  fireEvent(window, new PopStateEvent('popstate'))
  expect(await planHeading()).toBeVisible()
})

it('keeps budget ownership aligned after an adult name is edited', () => {
  const saved = newBudgetDocument()
  saved.household = { name: 'Alex household', adults: [{ id: 'alex', name: 'Alex' }] }
  saved.workflow.setupComplete = true
  saved.budget.accounts = [{ id: 'account', name: 'Joint Monzo', ownerPersonIds: ['alex'] }]
  localStorage.setItem(budgetStorageKey, JSON.stringify(saved))
  window.history.replaceState(null, '', '/?view=household')
  render(<App />)
  const input = screen.getByLabelText('Adult 1 name')
  fireEvent.focus(input)
  fireEvent.change(input, { target: { value: '' } })
  fireEvent.blur(input)
  fireEvent.focus(input)
  fireEvent.change(input, { target: { value: 'Alexandra' } })
  fireEvent.blur(input)
  const next = JSON.parse(localStorage.getItem(budgetStorageKey)!)
  expect(next.household.adults[0].name).toBe('Alexandra')
  expect(next.budget.accounts[0].ownerPersonIds).toEqual(['alex'])
})

it.each([
  ['?view=flow&flow=sort', 'Sort'],
  ['?view=flow&flow=moves', 'Moves'],
])('opens %s on its own page', async (url, title) => {
  localStorage.setItem(budgetStorageKey, JSON.stringify(withCard()))
  window.history.replaceState(null, '', `/${url}`)
  render(<App />)
  expect(await screen.findByRole('heading', { level: 1, name: title }, { timeout: 5000 })).toBeVisible()
  expect(window.location.search).toBe(url)
})

it('Payday opens from Plan with a back link to Plan', async () => {
  const seeded = decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
  localStorage.setItem(budgetStorageKey, JSON.stringify(seeded))
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 9, 9, 41))
  window.history.replaceState(null, '', '/?view=plan')
  render(<App />)
  fireEvent.click(await screen.findByRole('button', { name: /^Payday for / }, { timeout: 5000 }))
  await paydayHeading()
  const back = () => screen.getAllByRole('button', { name: /^(← )?Plan$/ }).filter(button => !button.closest('nav'))
  expect(back()).toHaveLength(1)
  expect(screen.queryByRole('button', { name: /^(← )?Home$/ })).not.toBeInTheDocument()
  fireEvent.click(back()[0]!)
  await waitFor(() => expect(window.location.search).toContain('view=plan'))
  await planHeading()
})

/** The test household on Ada's payday, her pay confirmed or not, on her device. */
function openTransfers(url: string, { confirmed = true, person = 'ada', state = null as unknown, change = undefined as undefined | ((document: BudgetDocument) => void) } = {}) {
  const seeded = decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
  seeded.payDates = { '2027-01': { ada: '2026-12-23', ben: '2026-12-24' } }
  if (confirmed) seeded.payConfirmations = { '2027-01': { ada: { at: '2026-12-23T09:00:00.000Z', by: 'ada' } } }
  change?.(seeded)
  localStorage.setItem(budgetStorageKey, JSON.stringify(seeded))
  localStorage.setItem('north.transferPerson', person)
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 23, 9, 41))
  window.history.pushState(state, '', url)
  render(<StrictMode><App/></StrictMode>)
}
const firstMove = () => screen.findByRole('heading', { level: 1, name: 'Send £2,215.45 to Monzo Joint' }, { timeout: 5000 })
/** A press this soon after the screen changes is taken for a double tap. */
const settle = () => new Promise(done => setTimeout(done, 550))
const savedTicks = () => Object.keys(JSON.parse(localStorage.getItem(budgetStorageKey)!).ticks?.['2027-01'] ?? {})

it('Do my transfers has no navigation, and opened cold it closes to Home with the ticks kept', async () => {
  openTransfers('/?view=flow&flow=transfers')
  await firstMove()
  expect(document.title).toBe('Do my transfers · North')
  expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Skip to content' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /Home$/ })).not.toBeInTheDocument()
  // The month is written into the link, so a reload stays on it.
  await waitFor(() => expect(window.location.search).toBe('?view=flow&month=2027-01&flow=transfers'))
  const entries = window.history.length
  await settle()
  fireEvent.click(screen.getByRole('button', { name: 'Sent it' }))
  fireEvent.click(screen.getByRole('button', { name: 'Close' }))
  expect(window.location.search).toBe('?view=home')
  expect(window.history.length).toBe(entries)
  await waitFor(() => expect(savedTicks()).toEqual(['ada:fund:joint']))
})

it('Do my transfers opened from Home closes back to that Home', async () => {
  window.history.replaceState({ here: 'home' }, '', '/?view=home')
  openTransfers('/?view=flow&month=2027-01&flow=transfers', { state: { northFromHome: true } })
  await firstMove()
  await settle()
  fireEvent.click(screen.getByRole('button', { name: 'Sent it' }))
  fireEvent.click(screen.getByRole('button', { name: 'Close' }))
  await waitFor(() => expect(window.location.search).toBe('?view=home'))
  expect(window.history.state).toEqual({ here: 'home' })
  expect(savedTicks()).toEqual(['ada:fund:joint'])
})

it('gives Home’s card the focus on the browser’s Back from Do my transfers, but not on another visit to Home', async () => {
  window.history.replaceState({ here: 'home' }, '', '/?view=home')
  openTransfers('/?view=flow&month=2027-01&flow=transfers', { state: { northFromHome: true } })
  await firstMove()
  window.history.back()
  const title = await screen.findByRole('heading', { level: 2, name: 'Your pay is in' }, { timeout: 5000 })
  await waitFor(() => expect(title).toHaveFocus())
  act(() => navigateTo({ view: 'settings' }))
  await waitFor(() => expect(title).not.toBeInTheDocument())
  act(() => navigateTo({ view: 'home' }))
  await screen.findByRole('heading', { level: 2, name: 'Your pay is in' }, { timeout: 5000 })
  expect(document.body).toHaveFocus()
})

it('puts focus on the page’s heading when Do my transfers opens from Home, and again on Forward, but not from a link', async () => {
  openTransfers('/?view=flow&month=2027-01&flow=transfers')
  await firstMove()
  await settle()
  expect(document.body).toHaveFocus()
  cleanup()
  openTransfers('/?view=home')
  fireEvent.click(await screen.findByRole('button', { name: 'Do my transfers' }, { timeout: 5000 }))
  expect(await firstMove()).toHaveFocus()
  expect(document.title).toBe('Do my transfers · North')
  window.history.back()
  await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: 'Your pay is in' })).toHaveFocus())
  window.history.forward()
  expect(await firstMove()).toHaveFocus()
})

it('goes on from your last move to the joint pot moves, with focus on their heading', async () => {
  const at = '2026-12-23T09:00:00.000Z'
  const sent = { 'ada:fund:joint': 221545, 'ada:fund:saving': 70475, 'ada:fund:ada': 69872, 'ada:fund:ben': 81074, 'ada:move:ada-spend': 113542 }
  openTransfers('/?view=flow&month=2027-01&flow=transfers', { change: document => {
    document.payConfirmations!['2027-01']!.ben = { at, by: 'ben' }
    document.ticks = { '2027-01': Object.fromEntries(Object.entries(sent).map(([key, amountPence]) => [key, { amountPence, at, by: 'ada' }])) }
  } })
  const onward = await screen.findByRole('button', { name: 'Do the joint pot moves' }, { timeout: 5000 })
  await settle()
  fireEvent.click(onward)
  expect(await screen.findByRole('heading', { level: 1, name: 'Joint pot moves' })).toHaveFocus()
  expect(window.location.search).toBe('?view=flow&month=2027-01&flow=transfers&person=household')
})

it('Do my transfers goes to Home until your pay is confirmed', async () => {
  window.history.replaceState({ here: 'before' }, '', '/?view=plan')
  window.history.pushState({ here: 'home' }, '', '/?view=home')
  openTransfers('/?view=flow&month=2027-01&flow=transfers', { confirmed: false, state: { northFromHome: true } })
  await waitFor(() => expect(window.location.search).toBe('?view=home'), { timeout: 5000 })
  // Back once only, though StrictMode runs the check twice.
  await new Promise(done => setTimeout(done, 50))
  expect(window.history.state).toEqual({ here: 'home' })
})

it('Do my transfers opens Payday on a device for both of you', async () => {
  openTransfers('/?view=flow&month=2027-01&flow=transfers', { person: 'both' })
  await paydayHeading()
  expect(window.location.search).toBe('?view=flow&month=2027-01&flow=payday')
})

it('says a local budget isn’t saved in Do my transfers, which has no header to say it', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 23, 10))
  const seeded = JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8'))
  localStorage.setItem(budgetStorageKey, JSON.stringify({ ...seeded, payDates: { '2027-01': { ada: '2026-12-23', ben: '2026-12-24' } }, payConfirmations: { '2027-01': { ada: { at: '2026-12-23T09:00:00.000Z' } } } }))
  localStorage.setItem('north.transferPerson', 'ada')
  window.history.replaceState(null, '', '/?view=flow&flow=transfers&month=2027-01')
  render(<App/>)
  const sent = await screen.findByRole('button', { name: 'Sent it' })
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  const store = Storage.prototype.setItem
  let full = true
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
    if (full && key === budgetStorageKey) throw new DOMException('full', 'QuotaExceededError')
    store.call(this, key, value)
  })
  // Past the double-tap guard.
  const at = performance.now()
  vi.spyOn(performance, 'now').mockReturnValue(at + 1000)
  fireEvent.click(sent)
  expect(screen.getByRole('alert')).toHaveTextContent('Browser storage is unavailable or full. Changes will last only for this session.')
  // Only where the header can't say it.
  fireEvent.click(screen.getByRole('button', { name: 'Close' }))
  await screen.findByRole('region', { name: 'Next' })
  expect(document.querySelector('.notice.is-critical')).toBeNull()
  act(() => navigateTo({ view: 'flow', flow: 'transfers', month: '2027-01' }))
  full = false
  fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(Object.keys(JSON.parse(localStorage.getItem(budgetStorageKey)!).ticks['2027-01'])).toHaveLength(1)
})
