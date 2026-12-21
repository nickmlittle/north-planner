// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { decodeBudgetDocument } from '../domain/budgetDocument'
import { Home } from './Home'
import { SpendingScreen } from './SpendingScreen'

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
  expect(window.history.state).toEqual({ northSection: 'household' })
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
  window.history.replaceState({ northSection: 'coming' }, '')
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

it('shows Spending one section at a time on a phone: Household, Yours and Transactions', () => {
  screenIs(true)
  window.localStorage.setItem('north.transferPerson', 'ada')
  render(<SpendingScreen view="trend" document={seed()} setDocument={() => {}} month="2026-11" onMonthChange={() => {}} onOpenPot={() => {}} onSort={() => {}} today="2026-11-09"/>)
  expect(names('Spending sections')).toEqual(['Household', 'Yours', 'Transactions'])
  expect(within(row('Spending sections')).getByRole('tab', { name: 'Household, Needs attention' })).toBeTruthy()
  expect(selected('Spending sections').textContent).toBe('Household')
  fireEvent.click(within(row('Spending sections')).getByRole('tab', { name: 'Transactions' }))
  expect(within(screen.getByRole('tabpanel', { name: 'Transactions' })).getByRole('button', { name: /All 10 November transactions/ })).toBeTruthy()
  expect(screen.queryByRole('region', { name: 'Household' })).toBeNull()
})
