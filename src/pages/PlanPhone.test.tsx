// @vitest-environment jsdom
/** Plan under the phone's shared layout: what's to spare in the title row, then Items, Coming up or Pay. */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { useState } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { decodeBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { setItemPrice } from '../domain/itemPrices'
import { PlanScreen } from './PlanScreen'

let phone = true, listeners = new Set<() => void>()
beforeEach(() => {
  phone = true
  listeners = new Set()
  vi.stubGlobal('matchMedia', () => ({ get matches() { return phone }, addEventListener: (_: string, run: () => void) => listeners.add(run), removeEventListener: (_: string, run: () => void) => listeners.delete(run) }))
  const header = document.createElement('header')
  header.className = 'mobile-app-header'
  header.innerHTML = '<div id="mobile-header-page-slot"></div>'
  document.body.append(header)
})
afterEach(() => { cleanup(); document.querySelector('.mobile-app-header')?.remove(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.localStorage.clear(); window.sessionStorage.clear(); window.history.replaceState(null, '') })

const seed = (change: (document: BudgetDocument) => void = () => {}) => { const document = decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!; change(document); return document }
const spare = (document: BudgetDocument) => { for (const source of document.budget.incomeSources) source.baseAmountPence *= 2 }
type Props = Partial<Parameters<typeof PlanScreen>[0]>
function Plan({ initial, ...props }: Props & { initial: BudgetDocument }) {
  const [document, setDocument] = useState(initial), [month, setMonth] = useState<string | null>(null)
  return <PlanScreen document={document} setDocument={setDocument} month={month ?? undefined} onMonthChange={setMonth} today="2027-01-08" onOpenPayday={vi.fn()} {...props}/>
}
const show = (props: Props = {}, change?: (document: BudgetDocument) => void) => render(<Plan initial={seed(change)} {...props}/>)
const slot = () => document.getElementById('mobile-header-page-slot')!
const tabs = () => screen.queryAllByRole('tab').map(tab => tab.getAttribute('aria-label') ?? tab.textContent)
const tab = (name: RegExp) => screen.getByRole('tab', { name })
const selected = () => screen.getByRole('tab', { selected: true }).textContent

it('has its name and what’s to spare in the title row, and the date in the page', () => {
  const { container } = show()
  expect(within(slot()).getAllByText('Plan').length).toBeGreaterThan(0)
  expect(within(slot()).getByText('£1,141.87 over')).toHaveClass('status--attention')
  expect(screen.queryByRole('button', { name: 'Add item' })).toBeNull()
  expect(screen.getAllByRole('heading', { level: 1 }).map(heading => heading.textContent)).toEqual(['Plan'])
  expect(slot()).not.toHaveTextContent('Friday 8 January')
  expect(container).toHaveTextContent('Friday 8 January')
  expect(within(container).queryByText('£1,141.87 over')).toBeNull()
})

it('shows Items, Coming up or Pay, and Pay says when someone is over', () => {
  show()
  expect(tabs()).toEqual(['Items', 'Coming up', 'Pay, Needs attention'])
  expect(tab(/^Pay/).querySelector('.section-tab-mark.status--attention svg')).toBeTruthy()
  expect(selected()).toBe('Items')
  cleanup()
  show({}, spare)
  expect(tab(/^Pay/).querySelector('.section-tab-mark')).toBeNull()
  expect(within(slot()).getByText(/^£[\d,.]+ to spare$/)).toBeInTheDocument()
})

it('Items is the find box and the list; how many and how much show only for what was found', () => {
  show()
  const items = screen.getByRole('tabpanel', { name: 'Items' })
  expect(within(items).getByRole('table')).toBeInTheDocument()
  expect(within(items).getByRole('status')).toHaveClass('visually-hidden')
  expect(within(items).getByRole('status')).toHaveTextContent(/^\d+ items · £[\d,.]+ a month$/)
  fireEvent.change(within(items).getByLabelText('Find or add an item'), { target: { value: 'groceries' } })
  expect(within(items).getByRole('status')).not.toHaveClass('visually-hidden')
  expect(within(items).getByRole('status')).toHaveTextContent(/^\d+ items? · £[\d,.]+ a month$/)
  // Outside the pinned row, so the row never grows.
  expect(within(items).getByLabelText('Find or add an item').closest('.find')).not.toContainElement(within(items).getByRole('status'))
})

it('Coming up warns when a later month doesn’t fit, and the plan now does', () => {
  show({}, document => { spare(document); document.budget = setItemPrice(document.budget, document.budget.items[0]!.id, { from: '2027-03', pence: 99999900 }) })
  expect(tabs()).toEqual(['Items', 'Coming up, Needs attention', 'Pay'])
  fireEvent.click(tab(/^Coming up/))
  expect(within(screen.getByRole('tabpanel', { name: /^Coming up/ })).getByRole('heading', { level: 3, name: /^March.* over$/ })).toBeInTheDocument()
})

it('Pay is each person’s part, and Payday follows Coming up', () => {
  const onOpenPayday = vi.fn()
  show({ onOpenPayday })
  fireEvent.click(tab(/^Pay/))
  const pay = screen.getByRole('tabpanel', { name: 'Pay, Needs attention' })
  for (const name of ['Ada', 'Ben']) expect(within(within(pay).getByRole('group', { name })).getByRole('button', { name: 'Change' })).toBeVisible()
  fireEvent.click(tab(/^Coming up/))
  fireEvent.click(within(screen.getByRole('tabpanel', { name: 'Coming up' })).getByRole('button', { name: /^Payday for February/ }))
  expect(onOpenPayday).toHaveBeenCalledWith('2027-02')
  expect(screen.queryByRole('complementary')).toBeNull()
})

it('Show someone’s items goes to Items with their filter on, and takes the focus', () => {
  window.localStorage.setItem('north.transferPerson', 'ada')
  show()
  fireEvent.click(tab(/^Pay/))
  fireEvent.click(screen.getByRole('button', { name: 'Show Ada’s items' }))
  expect(selected()).toBe('Items')
  expect(document.activeElement).toBe(screen.getByRole('tabpanel', { name: 'Items' }))
  expect(screen.getByRole('button', { name: 'Remove filter: Ada’s accounts' })).toBeVisible()
})

it('opens on Pay for a link to income, and on Items for a link to an item or someone’s items', () => {
  window.history.replaceState({ northEditIncome: true }, '')
  show()
  expect(selected()).toMatch(/^Pay/)
  expect(screen.getByRole('dialog', { name: /^Income, January 2027/ })).toBeInTheDocument()
  cleanup()
  const item = seed().budget.items[0]!.id
  window.history.replaceState({ northEditItem: item }, '')
  show()
  expect(screen.getByRole('dialog')).toBeInTheDocument()
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
  expect(selected()).toBe('Items')
  cleanup()
  window.history.replaceState(null, '')
  show({ reviewPersonId: 'ben' })
  expect(selected()).toBe('Items')
  expect(screen.getByRole('button', { name: 'Remove filter: Ben’s accounts' })).toBeVisible()
})

it('shows one destination’s items alone', () => {
  show({ planDestination: { kind: 'pot', id: 'groceries' }, onClearPlanDestination: vi.fn() })
  expect(tabs()).toEqual([])
  expect(within(slot()).queryByText(/ over$| to spare$/)).toBeNull()
  expect(screen.getByRole('button', { name: 'Clear destination filter' })).toBeInTheDocument()
  expect(screen.getByRole('table')).toBeVisible()
  expect(screen.queryByRole('group', { name: 'Ada' })).toBeNull()
})

it('has no sections before there’s a plan or pay, and both once there’s pay', () => {
  show({}, document => { document.budget.items = []; document.budget.incomeSources = [] })
  expect(tabs()).toEqual([])
  expect(screen.getByRole('heading', { name: 'Start your plan' })).toBeVisible()
  cleanup()
  show({}, document => { document.budget.items = [] })
  expect(tabs()).toEqual(['Items', 'Pay'])
})

it('keeps the section and the search through turning the phone', () => {
  show()
  fireEvent.change(screen.getByLabelText('Find or add an item'), { target: { value: 'groceries' } })
  fireEvent.click(tab(/^Pay/))
  act(() => { phone = false; listeners.forEach(run => run()) })
  expect(screen.queryByRole('tab')).toBeNull()
  expect(document.documentElement.style.getPropertyValue('--pinned-title')).toBe('')
  act(() => { phone = true; listeners.forEach(run => run()) })
  expect(selected()).toMatch(/^Pay/)
  fireEvent.click(tab(/^Items/))
  expect(screen.getByLabelText('Find or add an item')).toHaveValue('groceries')
})

it('pins no group heading: an open group’s own heading stays in the list', async () => {
  show()
  const group = () => document.querySelector<HTMLElement>('.plan-group button')!
  fireEvent.click(group())
  // The table has scrolled past its top, and the first group's row with it.
  const wrap = document.querySelector<HTMLElement>('.budget-v3-table-wrap')!
  wrap.style.overflowY = 'auto'
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const [top, bottom] = this === wrap ? [100, 500] : this === document.querySelector('.plan-group') ? [80, 128] : [300, 348]
    return { top, bottom, left: 0, width: 343, height: bottom - top } as DOMRect
  })
  fireEvent.scroll(wrap)
  await act(() => new Promise(done => { setTimeout(done, 50) }))
  expect(document.querySelector('.plan-sticky-band')).toBeNull()
  expect(group()).toBeVisible()
  act(() => group().focus())
  expect(group()).toHaveFocus()
})
