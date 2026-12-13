// @vitest-environment jsdom
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import App from './App'
import { budgetStorageKey } from './state/useBudgetDocument'
import { completeSetup, planHeading, preloadScreens, savedTransferDocument, withCard } from './App.testkit'

// Small fixtures still drive search and filters; the threshold has its own test.
vi.mock('./pages/planListConfig', () => ({ PLAN_FILTER_MIN_ITEMS: 0 }))
afterEach(() => { cleanup(); localStorage.clear(); window.history.replaceState(null, '', '/'); vi.restoreAllMocks(); vi.unstubAllGlobals() })
beforeAll(preloadScreens)

it('previews an edit and routes its saved account change to the same month’s Payday', async () => {
  localStorage.setItem(budgetStorageKey, JSON.stringify(savedTransferDocument()))
  window.history.replaceState(null, '', '/?view=plan&month=2026-02')
  render(<App />)
  expect(await planHeading()).toHaveTextContent('Plan, February 2026')
  fireEvent.change(screen.getByPlaceholderText('Search items'), { target: { value: 'Rent' } })
  fireEvent.click(screen.getByRole('button', { name: 'Rent' }))
  const form = screen.getByRole('dialog', { name: 'Edit item' })
  fireEvent.change(within(form).getByLabelText('Amount'), { target: { value: '101' } })
  const impact = within(form).getByRole('region', { name: 'Impact preview' })
  expect(impact).toHaveTextContent('£100.00')
  expect(impact.compareDocumentPosition(within(form).getByRole('button', { name: 'Save item' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  fireEvent.click(within(form).getByRole('button', { name: 'Save item' }))
  fireEvent.click(screen.getByRole('button', { name: 'View affected Payday steps' }))
  expect(window.location.search).toContain('flow=payday')
  expect(window.location.search).toContain('month=2026-02')
  expect(window.history.state.northAffectedTransfers.accounts).toMatchObject([{ accountId: 'account-1', beforePence: 10000, afterPence: 10100 }])
  expect((await screen.findAllByText('Changed by recent edit')).length).toBeGreaterThan(0)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

it('starts with household setup and saves only the new budget key', async () => {
  localStorage.setItem('north.household.v2', '{"old":"data"}')
  render(<App />)
  expect(screen.getByRole('heading', { name: 'Your household' })).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Enter a household name.')
  await completeSetup()
  expect(window.location.search).toContain('view=home')
  expect(JSON.parse(localStorage.getItem(budgetStorageKey)!)).toMatchObject({ household: { name: 'Alex household', adults: [{ name: 'Alex' }] } })
  expect(localStorage.getItem('north.household.v2')).toBe('{"old":"data"}')
})

it('has no keyboard shortcuts or search palette', async () => {
  localStorage.setItem(budgetStorageKey, JSON.stringify(withCard()))
  window.history.replaceState(null, '', '/?view=home')
  render(<App />)
  const heading = await screen.findByRole('heading', { level: 1 })
  for (const keys of [[{ key: '?', shiftKey: true }], [{ key: 'g' }, { key: 'h' }], [{ key: 'i' }], [{ key: 'k', metaKey: true }], [{ key: 'k', ctrlKey: true }]]) {
    for (const key of keys) expect(fireEvent.keyDown(document.body, key)).toBe(true)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(heading).toBeVisible()
  }
  expect(screen.queryByRole('button', { name: 'Search North' })).not.toBeInTheDocument()
  const skip = screen.getByRole('link', { name: 'Skip to content' })
  expect(document.querySelector('a[href], button, input, select, textarea, [tabindex="0"]')).toBe(skip)
  fireEvent.click(skip)
  expect(document.getElementById('content')).toHaveFocus()
  const navigation = screen.getByRole('navigation', { name: 'Mobile navigation' })
  expect(within(navigation).getByRole('button', { name: /^Home/ }).tabIndex).toBe(0)
})

it("gives Spending, Plan and Payday one header with month controls and no more menu", async () => {
  localStorage.setItem(budgetStorageKey, JSON.stringify(withCard()))
  const { unmount } = render(<App />)
  for (const [route, headingName] of [
    ['/?view=spending&month=2026-01', /^Spending/],
    ['/?view=plan&month=2026-01', /^Plan, /],
    ['/?view=flow&flow=payday&month=2026-01', /^Payday · /],
  ] as const) {
    unmount()
    window.history.replaceState(null, '', route)
    const view = render(<App />)
    await screen.findByRole('heading', { level: 1, name: headingName }, { timeout: 5000 })
    const header = await screen.findByRole('heading', { level: 1, name: headingName }).then(heading => heading.closest<HTMLElement>('.page-header, .page-header-mobile')!)
    expect(within(header).getByRole('button', { name: 'Previous month' })).toBeInTheDocument()
    expect(within(header).getByRole('button', { name: 'Next month' })).toBeInTheDocument()
    expect(within(header).queryByRole('button', { name: /more|⋯/i })).toBeNull()
    view.unmount()
  }
})

it('Plan’s search and filters survive a visit to Spending', async () => {
  localStorage.setItem(budgetStorageKey, JSON.stringify(savedTransferDocument()))
  window.history.replaceState(null, '', '/?view=plan&month=2026-02')
  render(<App />)
  await planHeading()
  fireEvent.change(screen.getByPlaceholderText('Search items'), { target: { value: 'Rent' } })
  const visit = async (search: string) => {
    window.history.pushState(null, '', search)
    fireEvent(window, new PopStateEvent('popstate'))
    await waitFor(() => expect(screen.queryByPlaceholderText('Search items')).not.toBeInTheDocument())
  }
  for (const search of ['/?view=spending&month=2026-02', '/?view=spending&month=2026-02&pot=groceries', '/?view=flow&flow=sort&month=2026-02']) {
    await visit(search)
    window.history.pushState(null, '', '/?view=plan&month=2026-02')
    fireEvent(window, new PopStateEvent('popstate'))
    expect((await screen.findByPlaceholderText('Search items') as HTMLInputElement).value, search).toBe('Rent')
  }
})
