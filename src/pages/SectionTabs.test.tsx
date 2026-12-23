// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { decodeBudgetDocument } from '../domain/budgetDocument'
import { Home } from './Home'
import { SpendingScreen } from './SpendingScreen'
import { navigateTo } from '../state/navigation'

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); window.history.replaceState(null, '') })
const seed = () => decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
/** A screen the browser says is a phone, or not. */
const screenIs = (phone: boolean) => vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: phone, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
/** Ada's own device, unless a test says it is shared. */
function renderHome(props: Partial<Parameters<typeof Home>[0]> = {}) {
  if (!window.localStorage.getItem('north.transferPerson')) window.localStorage.setItem('north.transferPerson', 'ada')
  return render(<Home document={seed()} setDocument={vi.fn()} today="2026-11-09" onOpen={vi.fn()} {...props}/>)
}
const row = (name: string) => screen.getByRole('tablist', { name })
const names = (name: string) => within(row(name)).getAllByRole('tab').map(tab => tab.textContent)
const selected = (name: string) => within(row(name)).getByRole('tab', { selected: true })

it('shows Home one section at a time on a phone, under the card, each name carrying its status', () => {
  screenIs(true)
  renderHome()
  expect(names('Home sections')).toEqual(['To do', 'Household', 'Yours', 'Coming up'])
  // The card stays above the row, whichever section shows.
  expect(screen.getByRole('region', { name: 'Next' })).toBeTruthy()
  expect(selected('Home sections').textContent).toBe('To do')
  expect(screen.getByRole('tabpanel', { name: 'To do' }).textContent).toContain('Sort 4 new transactions')
  expect(screen.queryByRole('region', { name: 'Household' })).toBeNull()

  const householdTab = within(row('Home sections')).getByRole('tab', { name: 'Household, Needs attention' })
  expect(householdTab.querySelector('.section-tab-mark.status--attention svg')).toBeTruthy()
  // On track shows no icon; its word is in the name.
  expect(within(row('Home sections')).getByRole('tab', { name: 'Yours, On track' }).querySelector('.section-tab-mark')).toBeNull()

  fireEvent.click(householdTab)
  const panel = screen.getByRole('tabpanel', { name: 'Household, Needs attention' })
  expect(within(panel).getByRole('button', { name: /Needs attention/ })).toBeTruthy()
  expect(within(panel).getByRole('list', { name: 'Household pots' })).toBeTruthy()
  expect(screen.queryByRole('tabpanel', { name: 'To do' })).toBeNull()
  // Kept in the history entry, so Back returns to it; the link doesn't change.
  expect(window.history.state).toEqual({ northSection: { page: 'Home sections', id: 'household' } })
})

it('names each adult on a shared device', () => {
  screenIs(true)
  window.localStorage.setItem('north.transferPerson', 'both')
  renderHome()
  expect(names('Home sections')).toEqual(['To do', 'Household', 'Ada', 'Ben', 'Coming up'])
})

it('moves between sections with the arrow keys, Home and End, keeping focus on the row', () => {
  screenIs(true)
  renderHome()
  const first = selected('Home sections')
  fireEvent.keyDown(first, { key: 'ArrowRight' })
  expect(selected('Home sections').textContent).toBe('Household')
  expect(document.activeElement).toBe(selected('Home sections'))
  fireEvent.keyDown(selected('Home sections'), { key: 'End' })
  expect(selected('Home sections').textContent).toBe('Coming up')
  fireEvent.keyDown(selected('Home sections'), { key: 'ArrowRight' })
  expect(selected('Home sections').textContent).toBe('To do')
  // A section that starts with words, not a control, can still take focus.
  expect(screen.getByRole('tabpanel', { name: 'To do' }).tabIndex).toBe(0)
})

it('returns to the section the history entry chose, and a linked pot opens on its own section', () => {
  screenIs(true)
  window.history.replaceState({ northSection: { page: 'Home sections', id: 'coming' } }, '')
  renderHome()
  expect(selected('Home sections').textContent).toBe('Coming up')
  cleanup()
  window.history.replaceState(null, '')
  renderHome({ potId: 'groceries', onPotChange: vi.fn() })
  expect(selected('Home sections').textContent).toBe('Household')
})

it('shows every section, with no row, from 768px', () => {
  screenIs(false)
  renderHome()
  expect(screen.queryByRole('tablist')).toBeNull()
  expect(screen.queryByRole('tabpanel')).toBeNull()
  for (const name of ['Household', 'Yours', 'Coming up']) expect(screen.getByRole('region', { name })).toBeTruthy()
})

it('shows Spending one section at a time on a phone: Household and Yours, with the transactions a press away on the quiet line', () => {
  screenIs(true)
  window.localStorage.setItem('north.transferPerson', 'ada')
  const onOpenRecord = vi.fn()
  const { container } = render(<SpendingScreen view="trend" document={seed()} setDocument={() => {}} month="2026-11" onMonthChange={() => {}} onOpenPot={() => {}} onOpenRecord={onOpenRecord} onSort={() => {}} today="2026-11-09"/>)
  expect(names('Spending sections')).toEqual(['Household', 'Yours'])
  expect(within(row('Spending sections')).getByRole('tab', { name: 'Household, Needs attention' })).toBeTruthy()
  expect(selected('Spending sections').textContent).toBe('Household')
  // The line under the date says how far spending is recorded, then opens the month's transactions, whichever section shows.
  const line = container.querySelector('.page-date .page-header-basis')!
  expect(line.textContent).toMatch(/^Recorded to .+10 transactions$/)
  fireEvent.click(within(row('Spending sections')).getByRole('tab', { name: /^Yours/ }))
  fireEvent.click(within(line as HTMLElement).getByRole('button', { name: '10 transactions' }))
  expect(onOpenRecord).toHaveBeenCalledTimes(1)
  // The wide page's Transactions links stay on the wide page.
  expect(screen.queryByRole('button', { name: /All 10 November transactions/ })).toBeNull()
})

const renderTrend = () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  return render(<SpendingScreen view="trend" document={seed()} setDocument={() => {}} month="2026-11" onMonthChange={() => {}} onOpenPot={() => {}} onSort={() => {}} today="2026-11-09"/>)
}
const choose = (page: string, name: RegExp) => fireEvent.click(within(row(page)).getByRole('tab', { name }))

it('returns to each entry’s own section while the page stays on screen', async () => {
  screenIs(true)
  renderTrend()
  choose('Spending sections', /^Yours/)
  // Changing month is a new entry on the same page: it keeps the section.
  act(() => navigateTo({ view: 'spending', month: '2026-10' }))
  expect(selected('Spending sections').textContent).toBe('Yours')
  choose('Spending sections', /^Household/)
  act(() => window.history.back())
  await waitFor(() => expect(selected('Spending sections').textContent).toBe('Yours'))
  act(() => window.history.forward())
  await waitFor(() => expect(selected('Spending sections').textContent).toBe('Household'))
})

it('never takes another page’s section', () => {
  screenIs(true)
  window.history.replaceState({ northSection: { page: 'Home sections', id: 'ada' } }, '')
  renderTrend()
  expect(selected('Spending sections').textContent).toBe('Household')
})

it('leaves history alone from 768px', () => {
  screenIs(false)
  renderTrend()
  expect(window.history.state).toBeNull()
})

/** The app's header, where a phone's title row goes. */
function withHeader(run: (slot: HTMLElement) => void) {
  const header = document.createElement('header')
  header.className = 'mobile-app-header'
  header.innerHTML = '<div id="mobile-header-page-slot"></div>'
  document.body.append(header)
  try { run(header.firstElementChild as HTMLElement) } finally { cleanup(); header.remove() }
}

it('puts Spending’s month and ⋯ in the title row, and its date in the page', () => {
  screenIs(true)
  withHeader(slot => {
    const { container } = renderTrend()
    expect(within(slot).getByRole('button', { name: 'November' })).toBeTruthy()
    expect(within(slot).getByRole('button', { name: 'More Spending options' })).toBeTruthy()
    expect(slot.textContent).not.toContain('Recorded to')
    expect(container.textContent).toContain('Recorded to')
  })
})
