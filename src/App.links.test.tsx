// @vitest-environment jsdom
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import App from './App'
import { budgetStorageKey } from './state/useBudgetDocument'
import { decodeBudgetDocument, newBudgetDocument } from './domain/budgetDocument'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { inFebruary, paydayHeading, planHeading, preloadScreens, savedMixedTransferDocument, savedTransferDocument } from './App.testkit'
import { sortTransaction } from './domain/cardSorting'
import { monthPaydayPlans } from './domain/monthStages'
import { paydaySteps } from './domain/transferTicks'
import { sortFlow } from './domain/reviewFlow'
import { navigateTo } from './state/navigation'
import { setMonth } from './test/months'

afterEach(() => { cleanup(); localStorage.clear(); window.history.replaceState(null, '', '/'); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers() })
beforeAll(preloadScreens)

it('payday from both sides: each confirms and sends theirs in Do my transfers, Ben makes the joint moves, and January is funded', async () => {
  // Two presses within half a second are taken for a double tap, so each comes a second after the last.
  let clock = 0
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
  vi.useFakeTimers({ toFake: ['Date'] })
  const press = async (name: string) => { const button = await screen.findByRole('button', { name }, { timeout: 5000 }); clock += 1000; fireEvent.click(button) }
  const saved = () => decodeBudgetDocument(JSON.parse(localStorage.getItem(budgetStorageKey)!))!
  const ticks = () => Object.keys(saved().ticks?.['2027-01'] ?? {})
  const visit = (person: string, at: Date, url = '/?view=home') => {
    cleanup()
    localStorage.setItem('north.transferPerson', person)
    vi.setSystemTime(at)
    window.history.replaceState(null, '', url)
    render(<App/>)
  }
  /** Home's card: its heading and its line. */
  const card = async (title: string, line: string | RegExp) => {
    const heading = await screen.findByRole('heading', { level: 2, name: title }, { timeout: 5000 })
    if (typeof line === 'string') expect(heading.nextElementSibling).toHaveTextContent(line, { normalizeWhitespace: true })
    else expect(heading.nextElementSibling?.textContent).toMatch(line)
    return heading
  }
  const seeded = decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
  // Enough pay for the plan to fit, so "Make January fit" doesn't come before the joint moves.
  for (const source of seeded.budget.incomeSources) source.baseAmountPence = source.baseAmountPence * 13 / 10
  localStorage.setItem(budgetStorageKey, JSON.stringify({ ...seeded, payDates: { '2027-01': { ada: '2026-12-23', ben: '2026-12-24' } } }))
  const wednesday = new Date(2026, 11, 23, 10), thursday = new Date(2026, 11, 24, 10)

  // Ada confirms and sends two of her five, then closes: Home says what's left, with focus on its heading.
  visit('ada', wednesday)
  await press('Yes, it’s in')
  await card('Your pay is in', '5 moves, £5,565.08 · joint pot moves wait for Ben’s pay')
  await press('Do my transfers')
  await screen.findByRole('heading', { level: 1, name: 'Send £2,215.45 to Monzo Joint' }, { timeout: 5000 })
  expect(window.location.search).toBe('?view=flow&month=2027-01&flow=transfers')
  for (const count of ['1 of 5', '2 of 5']) { await screen.findByText(`Your moves · ${count}`, { selector: '.count' }); await press('Sent it') }
  await press('Close')
  const back = await card('Your pay is in', '3 moves left, £2,644.88 · joint pot moves wait for Ben’s pay')
  expect(back).toHaveFocus()
  // Back in, the rest.
  await press('Do my transfers')
  for (const count of ['3 of 5', '4 of 5', '5 of 5']) { await screen.findByText(`Your moves · ${count}`, { selector: '.count' }); await press('Sent it') }
  await screen.findByRole('heading', { level: 1, name: 'Your moves are done' })
  await press('Back to Home')
  expect(await card('Your moves are done', 'Joint pot moves wait for Ben’s pay on Thursday 24 December')).toHaveFocus()
  await waitFor(() => expect(ticks()).toHaveLength(5))

  // Ben confirms and sends his, then makes the joint moves Home hands him.
  visit('ben', thursday)
  await press('Yes, it’s in')
  await card('Your pay is in', /^\d+ moves, £[\d,.]+$/)
  const his = paydaySteps(monthPaydayPlans(saved(), '2027-01').plans).filter(step => step.personId === 'ben').length
  await press('Do my transfers')
  for (let at = 1; at <= his; at++) { await screen.findByText(`Your moves · ${at} of ${his}`, { selector: '.count' }); await press('Sent it') }
  await press('Back to Home')
  await card('Joint pot moves are ready', 'Household · 4 moves, £4,366.64')
  await press('Do the joint pot moves')
  expect(await screen.findByRole('heading', { level: 1, name: 'Joint pot moves' }, { timeout: 5000 })).toHaveFocus()
  expect(document.title).toBe('Joint pot moves · North')
  expect(window.location.search).toBe('?view=flow&month=2027-01&flow=transfers&person=household')
  await press('Sent all 4')
  await screen.findByRole('heading', { level: 1, name: 'January is funded' })
  await press('Back to Home')
  expect(await card('January is funded', /^Your £[\d,.]+ and Ada’s share are both in Joint · next payday Thursday 28 January$/)).toHaveFocus()
  const all = paydaySteps(monthPaydayPlans(saved(), '2027-01').plans).map(step => step.key)
  await waitFor(() => expect(ticks().sort()).toEqual([...all].sort()))

  // Ada's Home says the same, and Payday shows every one of those ticks.
  visit('ada', thursday)
  await card('January is funded', /^Your £2,920\.20 and Ben’s share are both in Joint · next payday Thursday 28 January$/)
  visit('ada', thursday, '/?view=flow&month=2027-01&flow=payday')
  await paydayHeading()
  expect(await screen.findByText(new RegExp(`All ${all.length} moves are made`))).toBeInTheDocument()
}, 20000)

it('scopes Plan to a pot destination link for the selected month', async () => {
  inFebruary()
  localStorage.setItem(budgetStorageKey, JSON.stringify(savedMixedTransferDocument()))
  window.history.replaceState(null, '', '/?view=budget&budgetView=plan&month=2026-02&planDestination=pot%3Abills-pot')
  render(<App />)
  const banner = await screen.findByRole('region', { name: 'Plan destination filter' })
  const count = () => document.querySelector('.month-figure')
  expect(banner).toHaveTextContent('Bills pot · Monzo Alex')
  expect(count()).toHaveTextContent('1 item, £50.00 a month')
  expect(screen.queryByRole('button', { name: /Alex, 1 item\b/ })).not.toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('Find or add an item'), { target: { value: 'unmatched' } })
  expect(count()).toHaveTextContent(/^Not in your plan$/)
  fireEvent.change(screen.getByLabelText('Find or add an item'), { target: { value: '' } })
  const item = screen.getByRole('button', { name: 'Power' })
  expect(screen.queryByRole('button', { name: 'Rent' })).not.toBeInTheDocument()
  fireEvent.click(item)
  const form = screen.getByRole('dialog', { name: 'Edit item' })
  expect(within(form).getByRole('status')).toHaveTextContent('this month, no change')
  fireEvent.change(within(form).getByLabelText('Price'), { target: { value: '75' } })
  fireEvent.click(within(form).getByRole('button', { name: 'Save item' }))
  expect(form).not.toBeInTheDocument()
  expect(count()).toHaveTextContent('1 item, £75.00 a month')
})

it('distinguishes direct-account items and can clear the contextual Plan filter', async () => {
  inFebruary()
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

it('shows both direct and pot items when Plan opens an account’s destination', async () => {
  inFebruary()
  localStorage.setItem(budgetStorageKey, JSON.stringify(savedMixedTransferDocument()))
  window.history.replaceState(null, '', '/?view=budget&budgetView=plan&month=2026-02&planDestination=account%3Aaccount-1')
  render(<App />)
  expect(await screen.findByRole('region', { name: 'Plan destination filter' })).toBeInTheDocument()
  expect(document.querySelector('.month-figure')).toHaveTextContent('2 items, ')
  expect(screen.getByRole('button', { name: 'Rent' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Power' })).toBeInTheDocument()
})

it('keeps a direct Plan destination URL understandable when its pot is unavailable', async () => {
  inFebruary()
  localStorage.setItem(budgetStorageKey, JSON.stringify(savedMixedTransferDocument()))
  window.history.replaceState(null, '', '/?view=budget&budgetView=plan&month=2026-02&planDestination=pot%3Amissing')
  render(<App />)
  const banner = await screen.findByRole('region', { name: 'Plan destination filter' })
  expect(banner).toHaveTextContent('Destination no longer available')
  expect(document.querySelector('.month-figure')).toHaveTextContent('0 items, £0.00 a month')
  expect(screen.getByText(/No items go to Destination no longer available/)).toBeVisible()
  fireEvent.click(within(banner).getByRole('button', { name: 'Clear destination filter' }))
  expect(window.location.search).not.toContain('planDestination')
})

it('keeps a scoped empty Plan state after removal and opens an empty Payday', async () => {
  inFebruary()
  // A desk with no device person: Payday asks who's sending, and remembers it.
  localStorage.setItem('north.paydaySender', 'alex')
  localStorage.setItem(budgetStorageKey, JSON.stringify(savedTransferDocument()))
  window.history.replaceState(null, '', '/?view=budget&budgetView=transfers&month=2026-02')
  render(<App />)
  await screen.findByRole('group', { name: 'Your pay' })
  navigateTo({ view: 'plan', month: '2026-02', planDestination: { kind: 'account', id: 'account-1' } })
  fireEvent.click(await screen.findByRole('button', { name: 'Rent' }))
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Edit item' })).getByRole('button', { name: 'Remove item' }))
  const confirmDialog = screen.getByRole('dialog', { name: 'Remove Rent?' })
  expect(confirmDialog).toHaveTextContent('From February 2026: £100.00 over → ')
  fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Remove item' }))
  expect(document.querySelector('.month-figure')).toHaveTextContent('0 items')
  expect(screen.getByText(/No items go to/)).toBeVisible()
  fireEvent.click(within(screen.getByRole('region', { name: 'Plan destination filter' })).getByRole('button', { name: 'View Payday' }))
  await waitFor(() => expect(window.location.search).toContain('flow=payday'))
  expect(screen.getByText(/Nothing to send yet/)).toBeVisible()
})

it('offers View Payday for a direct filtered link in the selected month', async () => {
  inFebruary()
  // A desk with no device person: Payday asks who's sending, and remembers it.
  localStorage.setItem('north.paydaySender', 'alex')
  localStorage.setItem(budgetStorageKey, JSON.stringify(savedMixedTransferDocument()))
  window.history.replaceState(null, '', '/?view=budget&budgetView=plan&month=2026-02&planDestination=pot%3Abills-pot')
  render(<App />)
  const banner = await screen.findByRole('region', { name: 'Plan destination filter' })
  fireEvent.click(within(banner).getByRole('button', { name: 'View Payday' }))
  expect(window.location.search).toContain('flow=payday')
  expect(window.location.search).toContain('month=2026-02')
  expect(await screen.findByRole('group', { name: 'Your pay' })).toBeInTheDocument()
})

it('has no matrix on the phone’s Payday', async () => {
  // A desk with no device person: Payday asks who's sending, and remembers it.
  localStorage.setItem('north.paydaySender', 'alex')
  localStorage.setItem(budgetStorageKey, JSON.stringify(savedMixedTransferDocument()))
  window.history.replaceState(null, '', '/?view=budget&budgetView=transfers&month=2026-02')
  render(<App />)
  expect(await screen.findByRole('group', { name: 'Your pay' })).toBeInTheDocument()
  expect(screen.queryByRole('group', { name: 'Transfers view' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Matrix' })).not.toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'Transfer matrix' })).not.toBeInTheDocument()
})

it('shows the step list for an old destination detail link', async () => {
  // A desk with no device person: Payday asks who's sending, and remembers it.
  localStorage.setItem('north.paydaySender', 'alex')
  localStorage.setItem(budgetStorageKey, JSON.stringify(savedTransferDocument()))
  window.history.replaceState(null, '', '/?view=budget&budgetView=transfers&month=2026-02&transferAccount=account-1')
  render(<App />)
  expect(await screen.findByRole('group', { name: 'Your pay' })).toBeInTheDocument()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  // At a desk, Not you? asks who's sending again.
  fireEvent.click(screen.getByRole('button', { name: 'Not you?' }))
  fireEvent.click(within(screen.getByRole('region', { name: 'Who’s sending?' })).getByRole('button', { name: 'Sam' }))
  expect(screen.getByRole('group', { name: 'Your pay' })).toHaveTextContent('Send £50.00 to Monzo Alex')
  // The retired parameter goes on the next navigation.
  fireEvent.click(within(screen.getByRole('navigation', { name: 'Mobile navigation' })).getByRole('button', { name: 'Plan' }))
  expect(window.location.search).not.toContain('transferAccount')
})

it('counts Home’s tasks in the nav, opens a task’s screen with “← Home” back', async () => {
  // January's pay lands on 1 December.
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 3, 9))
  const saved = newBudgetDocument()
  const month = '2026-12'
  saved.household = { name: 'Home', adults: [{ id: 'a', name: 'Alex' }, { id: 'b', name: 'Bea' }] }
  saved.workflow.setupComplete = true
  saved.budget.categories = [{ id: 'bills', name: 'Bills' }]
  saved.budget.accounts = [{ id: 'bea', name: 'Current', provider: 'Monzo', ownerPersonIds: ['b'] }]
  saved.budget.incomeSources = [{ id: 'ia', personId: 'a', name: 'Job', type: 'employment', baseAmountPence: 100000, changes: {}, payday: { day: 1, ifNotWorkingDay: 'previous' } }, { id: 'ib', personId: 'b', name: 'Job', type: 'employment', baseAmountPence: 10000, changes: {}, payday: { day: 1, ifNotWorkingDay: 'previous' } }]
  setMonth(saved.budget, month, [{ id: 'gym', name: 'Gym', categoryId: 'bills', destination: { kind: 'account', accountId: 'bea' }, entryAmountPence: 14000, amountPence: 14000, frequency: 'monthly', funding: 'single', singleFunderId: 'b' }])
  // Bea has said her pay is in, so her send is a task.
  saved.payConfirmations = { '2027-01': { b: { at: new Date().toISOString() } } }
  localStorage.setItem(budgetStorageKey, JSON.stringify(saved))
  render(<App />)
  await screen.findByRole('region', { name: 'Next' })
  // Bea funds her own account: her send is one of the things to do, on the card or in the list.
  const send = screen.getByText(/^Bea’s moves/).closest<HTMLElement>('li, .home-next')!
  expect(screen.queryByText(/Bring the plan back/)).toBeNull()
  fireEvent.click(within(send).getByRole('button'))
  // It lands on Bea's Payday.
  expect(window.location.search).toContain('flow=payday')
  expect(window.location.search).toContain('person=b')
  // Opened from Home: "← Home" above the page goes back.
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
  // The upload is one of the to-dos while spending is missing.
  const todo = await screen.findByRole('region', { name: 'To do' })
  fireEvent.click(within(todo).getByRole('button', { name: /^Upload Amex transactions/ }))
  const dialog = await screen.findByRole('dialog', { name: 'Upload' })
  const file = new File([readFileSync(resolve(process.cwd(), 'docs/fixtures/amex-export-sample.xlsx'))], 'activity.xlsx')
  fireEvent.change(within(dialog).getByLabelText('Choose the Excel file'), { target: { files: [file] } })
  fireEvent.click(await within(dialog).findByRole('button', { name: /^Sort \d+ transactions?$/ }, { timeout: 5000 }))
  await waitFor(() => expect(window.location.search).toContain('flow=sort'))
  expect(screen.queryByRole('dialog', { name: 'Upload' })).not.toBeInTheDocument()
})

it('opens an old Amex pot link on Spending with nothing filtered, and opens Home on today’s month', async () => {
  const seeded = decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
  localStorage.setItem(budgetStorageKey, JSON.stringify(seeded))
  window.history.replaceState(null, '', '/?view=month&month=2026-11&pot=amex-pot')
  render(<App />)
  const nav = () => within(screen.getByRole('navigation', { name: 'Mobile navigation' }))
  expect(await screen.findByRole('heading', { name: 'November' }, { timeout: 5000 })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /^Remove filter/ })).not.toBeInTheDocument()
  // The old Month link lands on Spending; Spending's own tab clears the pot, still November.
  expect(window.location.search).toBe('?view=spending&month=2026-11&pot=amex-pot')
  fireEvent.click(nav().getByRole('button', { name: /^Spending/ }))
  expect(window.location.search).toBe('?view=spending&month=2026-11')
  // Home doesn't follow the month last viewed.
  fireEvent.click(nav().getByRole('button', { name: /^Home(, \d+ to do)?$/ }))
  expect(window.location.search).toBe('?view=home')
  // Spending's own tab, on an old bill link: back to Spending's own page.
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

it('opens the record filtered to a pot from the Transactions section link, which keeps the pot', async () => {
  const seeded = decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
  localStorage.setItem(budgetStorageKey, JSON.stringify(seeded))
  window.history.replaceState(null, '', '/?view=spending&month=2026-11&section=transactions&pot=groceries')
  render(<App />)
  expect(await screen.findByRole('button', { name: /^Remove filter: Groceries/ }, { timeout: 5000 })).toBeInTheDocument()
  expect(window.location.search).toBe('?view=spending&month=2026-11&section=transactions&pot=groceries')
})

it('opens an old link to an Amex transaction on its month in Spending, with the row marked', async () => {
  const seeded = decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
  localStorage.setItem(budgetStorageKey, JSON.stringify(seeded))
  const row = seeded.card!.transactions.find(item => item.date.startsWith('2026-10'))!
  // The heading leaves out the year only while it's this year.
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 9, 9, 41))
  window.history.replaceState(null, '', `/?view=spending&section=transactions&transaction=${encodeURIComponent(row.id)}`)
  render(<App />)
  expect(await screen.findByRole('heading', { name: 'October' }, { timeout: 5000 })).toBeInTheDocument()
  await waitFor(() => expect(document.title).toBe('Spending · October 2026 · North'))
  expect(document.querySelector('.txn--marked')).toHaveTextContent(row.description)
})

it('keeps the pot filter in the URL and preserves Spending controls', async () => {
  const seeded = decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
  localStorage.setItem(budgetStorageKey, JSON.stringify(seeded))
  window.history.replaceState(null, '', '/?view=spending&month=2026-11&section=transactions')
  render(<App />)
  const search = await screen.findByLabelText('Search transactions')
  fireEvent.change(search, { target: { value: 'tesco' } })
  window.history.pushState(null, '', '/?view=spending&month=2026-11&pot=groceries')
  window.dispatchEvent(new PopStateEvent('popstate'))
  await screen.findByRole('button', { name: 'Remove filter: Groceries' })
  expect(screen.getByLabelText('Search transactions')).toHaveValue('tesco')
  fireEvent.click(screen.getByRole('button', { name: 'Remove filter: Groceries' }))
  // Clearing the filter stays on the record.
  await waitFor(() => expect(window.location.search).toBe('?view=spending&month=2026-11&section=transactions'))
  expect(screen.getByLabelText('Search transactions')).toHaveValue('tesco')
  window.history.pushState(null, '', '/?view=spending&month=2026-11&pot=groceries')
  window.dispatchEvent(new PopStateEvent('popstate'))
  fireEvent.click(await screen.findByRole('button', { name: /^Filter/ }))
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
  fireEvent.click(await screen.findByRole('button', { name: 'Sent all 3' }, { timeout: 5000 }))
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
  // December's payday is done, so sorting comes first.
  const steps = paydaySteps(monthPaydayPlans(seeded, '2026-12').plans)
  localStorage.setItem(budgetStorageKey, JSON.stringify({ ...seeded, ticks: { '2026-12': Object.fromEntries(steps.map(step => [step.key, { amountPence: step.amountPence, at: '2026-11-30T19:00:00Z' }])) } }))
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 9, 9, 41))
  window.history.replaceState(null, '', '/?view=home')
  render(<App />)
  fireEvent.click(await screen.findByRole('button', { name: /^Sort 1 new transaction/ }, { timeout: 5000 }))
  await waitFor(() => expect(window.location.search).toBe('?view=flow&flow=sort'))
  const row = within(await screen.findByRole('list', { name: 'To sort' }))
  fireEvent.click(row.getAllByRole('button')[0]!)
  fireEvent.click(row.getByRole('radio', { name: /^Groceries/ }))
  fireEvent.click(row.getByRole('button', { name: /^Place in Groceries/ }))
  fireEvent.click((await screen.findAllByRole('button', { name: 'Make the moves' }))[0]!)
  fireEvent.click(await screen.findByRole('button', { name: /^Sent (all|both)/ }))
  await waitFor(() => expect(window.location.search).toBe('?view=home'))
  expect(await screen.findByText(/^Sorted 1 · moved £/)).toBeInTheDocument()
})

it('Moves opened from Home has one way back to Home', async () => {
  const seeded = decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
  localStorage.setItem(budgetStorageKey, JSON.stringify(seeded))
  window.history.replaceState(null, '', '/?view=home')
  window.history.pushState({ northFromHome: true }, '', '/?view=flow&flow=moves')
  render(<App />)
  await screen.findByRole('button', { name: /^Sent (all|both)/ }, { timeout: 5000 })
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
  await screen.findByRole('button', { name: /^Sent (all|both)/ })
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

it('opens the trend for a plain Spending link, with each side’s status and its pots', async () => {
  seedBaseline()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 9, 9, 41))
  window.history.replaceState(null, '', '/?view=spending')
  render(<App />)
  expect(await screen.findByRole('region', { name: 'Household' }, { timeout: 5000 })).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 1, name: 'Spending, December 2026' })).toBeInTheDocument()
  expect(screen.queryByLabelText('Search transactions')).toBeNull()
})

it('lands Sort’s pot links on the record filtered to the pot, and an Amex pot link on the trend', async () => {
  const seeded = decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
  localStorage.setItem(budgetStorageKey, JSON.stringify(seeded))
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 9, 9, 41))
  window.history.replaceState(null, '', '/?view=flow&flow=sort')
  render(<App />)
  fireEvent.click(await screen.findByRole('button', { name: /^Open Spending · Ada’s/ }, { timeout: 5000 }))
  await waitFor(() => expect(window.location.search).toMatch(/^\?view=spending&month=2026-11&pot=[\w-]+$/))
  expect(await screen.findByRole('button', { name: /^Remove filter: Spending/ }, { timeout: 5000 })).toBeInTheDocument()
  // The record's back link returns to the trend.
  fireEvent.click(screen.getByRole('button', { name: 'Spending' }))
  await waitFor(() => expect(window.location.search).toBe('?view=spending&month=2026-11'))
  expect(await screen.findByRole('region', { name: 'Household' })).toBeInTheDocument()
  // The Amex pot only passes money on to the bill: it filters nothing, so the link is the trend.
  const amexPot = seeded.card!.cards[0]!.setAside?.potId
  expect(amexPot).toBeTruthy()
  cleanup()
  window.history.replaceState(null, '', `/?view=spending&month=2026-12&pot=${amexPot}`)
  render(<App />)
  expect(await screen.findByRole('region', { name: 'Household' }, { timeout: 5000 })).toBeInTheDocument()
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
  fireEvent.click(screen.getByRole('button', { name: 'Sort' }))
  await waitFor(() => expect(window.location.search).toBe('?view=flow&flow=sort'))
  const row = within(await screen.findByRole('list', { name: 'To sort' }))
  fireEvent.click(row.getAllByRole('button')[0]!)
  fireEvent.click(row.getByRole('radio', { name: /^Groceries/ }))
  fireEvent.click(row.getByRole('button', { name: /^Place in Groceries/ }))
  fireEvent.click((await screen.findAllByRole('button', { name: 'Make the moves' }))[0]!)
  fireEvent.click(await screen.findByRole('button', { name: /^Sent (all|both)/ }))
  await screen.findByRole('heading', { name: 'Pay the November bill' })
  expect(window.location.search).toContain('flow=pay')
})

it('Plan opens at now, on Coming up for a later month, and read only for an earlier one, which Back to now leaves', async () => {
  seedBaseline()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 8, 9))
  window.history.replaceState(null, '', '/?view=plan')
  render(<App />)
  expect(await planHeading()).toHaveTextContent(/^Plan$/)
  expect(document.title).toBe('Plan · North')
  cleanup()
  window.history.replaceState(null, '', '/?view=plan&month=2027-02')
  render(<App />)
  expect(await screen.findByRole('heading', { level: 3, name: /^February/ })).toHaveFocus()
  expect(document.title).toBe('Plan · North')
  cleanup()
  window.history.replaceState(null, '', '/?view=plan&month=2026-11')
  render(<App />)
  expect(await planHeading()).toHaveTextContent('Plan, November 2026')
  expect(document.title).toBe('Plan · November 2026 · North')
  fireEvent.click(screen.getByRole('button', { name: 'Back to now' }))
  expect(window.location.search).toBe('?view=plan')
  expect(await planHeading()).toHaveTextContent(/^Plan$/)
})

it('Payday’s income link from an earlier month opens Income as it is now', async () => {
  const seeded = decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
  seeded.budget.incomeSources = []
  localStorage.setItem(budgetStorageKey, JSON.stringify(seeded))
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2027, 1, 3, 9))
  localStorage.setItem('north.paydaySender', 'ada')
  window.history.replaceState(null, '', '/?view=flow&flow=payday&month=2027-01')
  render(<App />)
  fireEvent.click(await screen.findByRole('button', { name: 'Edit income' }, { timeout: 4000 }))
  expect(await screen.findByRole('dialog', { name: /^Income, February 2027/ })).toBeInTheDocument()
})
