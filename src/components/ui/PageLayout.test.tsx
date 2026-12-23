// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { PageLayout, type PageLayoutParts } from './PageLayout'

let height = 96
let resized: () => void = () => {}
const queries = (matches: (query: string) => boolean) => vi.stubGlobal('matchMedia', (query: string) => ({ matches: matches(query), addEventListener: vi.fn(), removeEventListener: vi.fn() }))
const phone = () => queries(() => true)
const pinned = () => document.documentElement.style.getPropertyValue('--pinned-title')
const slot = () => document.getElementById('mobile-header-page-slot')!

beforeEach(() => {
  height = 96
  // The app's own header, as PlannerHeader draws it.
  const header = document.createElement('header')
  header.className = 'mobile-app-header'
  header.innerHTML = '<div id="mobile-header-page-slot"></div>'
  header.getBoundingClientRect = () => ({ height }) as DOMRect
  document.body.append(header)
  vi.stubGlobal('ResizeObserver', class { constructor(callback: () => void) { resized = callback } observe() {} disconnect() {} })
})
afterEach(() => { cleanup(); document.querySelector('.mobile-app-header')?.remove(); vi.unstubAllGlobals(); window.history.replaceState(null, '') })

let parts: PageLayoutParts
const view = () => render(<PageLayout className="north-foundation" bodyClassName="body" header={{ title: 'December', titleText: 'Home', titlePrefix: 'Home, ', titleInDate: true, date: 'Tuesday 8 December', basis: 'Spending recorded to 7 December', menu: <button>More</button> }}
  figure={<p>£10.00 to spare</p>} card={<p>Card</p>} after={<p>After</p>} sections={{ label: 'Sections', tabs: [{ id: 'one', label: 'One' }, { id: 'two', label: 'Two' }] }}>{given => {
    parts = given
    return <><section {...given.panel('one')}>First</section><section {...given.panel('two')}>Second</section></>
  }}</PageLayout>)
/** The order things come in the page, by their own text. */
const order = (...texts: string[]) => { const all = document.body.textContent!; return texts.map(text => all.indexOf(text)) }

it('pins the title, figure and menu in the header, and leaves the date, card and sections to the page in that order', () => {
  phone()
  view()
  expect(slot().textContent).toBe('Home, December£10.00 to spareMore')
  const at = order('More', 'Tuesday 8 December', 'Spending recorded', 'Card', 'One', 'First', 'After')
  expect(at).toEqual([...at].sort((a, b) => a - b))
  expect(at).not.toContain(-1)
  expect(screen.getByText('Second')).not.toBeVisible()
})

it('shows a card that belongs to a section under the tabs, with that section only', () => {
  phone()
  render(<PageLayout className="north-foundation" bodyClassName="body" header={{ title: 'December', titleText: 'Home' }} card={<p>Card</p>} cardSection="one"
    sections={{ label: 'Sections', tabs: [{ id: 'one', label: 'One' }, { id: 'two', label: 'Two' }] }}>{given => <><section {...given.panel('one')}>First</section><section {...given.panel('two')}>Second</section></>}</PageLayout>)
  const at = order('Two', 'Card', 'First')
  expect(at).toEqual([...at].sort((a, b) => a - b))
  expect(screen.getByText('Card')).toBeVisible()
  act(() => screen.getByRole('tab', { name: 'Two' }).click())
  expect(screen.getByText('Card')).not.toBeVisible()
})

it('leads with the card when its section has no tab', () => {
  phone()
  render(<PageLayout className="north-foundation" bodyClassName="body" header={{ title: 'December', titleText: 'Home' }} card={<p>Card</p>} cardSection="todo"
    sections={{ label: 'Sections', tabs: [{ id: 'one', label: 'One' }, { id: 'two', label: 'Two' }] }}>{given => <><section {...given.panel('one')}>First</section><section {...given.panel('two')}>Second</section></>}</PageLayout>)
  const at = order('Card', 'One', 'First')
  expect(at).toEqual([...at].sort((a, b) => a - b))
})

it('measures the title row, and lets go of it when the page leaves', () => {
  phone()
  const { unmount } = view()
  expect(pinned()).toBe('96px')
  // Larger text, or a figure that wraps.
  height = 130.6
  act(() => resized())
  expect(pinned()).toBe('130px')
  unmount()
  expect(pinned()).toBe('')
})

it('pins nothing above the sections on a phone held sideways', () => {
  queries(query => !query.includes('portrait') || query.includes('max-width'))
  view()
  expect(pinned()).toBe('0px')
})

it('leaves a wide page as it was: its own header, no figure, no row, no measuring', () => {
  queries(() => false)
  view()
  expect(slot()).toBeEmptyDOMElement()
  expect(pinned()).toBe('')
  expect(screen.queryByText('£10.00 to spare')).toBeNull()
  expect(screen.queryByRole('tablist')).toBeNull()
  expect(screen.getAllByText('Tuesday 8 December')).toHaveLength(1)
  expect(document.querySelector('.page-header--date')).toHaveTextContent('Tuesday 8 December')
  const at = order('December', 'Tuesday 8 December', 'Card', 'First', 'Second', 'After')
  expect(at).toEqual([...at].sort((a, b) => a - b))
})

it('shows a section from inside the page, and can take the focus there', () => {
  phone()
  view()
  act(() => parts.show('two', { focus: true }))
  expect(screen.getByRole('tab', { name: 'Two' })).toHaveAttribute('aria-selected', 'true')
  expect(document.activeElement).toBe(screen.getByRole('tabpanel', { name: 'Two' }))
})

it.each(['Home', 'SpendingTrend', 'SpendingRecordView', 'PlanScreen'])('%s leaves the header, the tabs and anything pinned to the layout', page => {
  const source = readFileSync(resolve(process.cwd(), `src/pages/${page}.tsx`), 'utf8')
  expect(source).toContain('<PageLayout')
  expect(source).not.toMatch(/<PageHeader|useSectionTabs|--pinned-/)
})

it('ends the phone’s quiet line with a link, on one row with its own shorter words', () => {
  phone()
  const onClick = vi.fn()
  const { container } = render(<PageLayout className="north-foundation" bodyClassName="body" header={{ title: 'December', titleText: 'Spending', titleInDate: true, date: 'Tuesday 8 December', basis: 'Spending recorded to 7 December', basisLink: { label: '58 transactions', onClick, short: 'Recorded to 7 December' } }}>{() => <p>Body</p>}</PageLayout>)
  const line = container.querySelector('.page-date .page-header-basis')!
  expect(line).toHaveClass('page-basis-linked')
  expect(line.textContent).toBe('Recorded to 7 December58 transactions')
  fireEvent.click(within(line as HTMLElement).getByRole('button', { name: '58 transactions' }))
  expect(onClick).toHaveBeenCalledTimes(1)
})

it('keeps the link on a wide page, beside the line’s full words', () => {
  queries(() => false)
  const onClick = vi.fn()
  const { container } = render(<PageLayout className="north-foundation" bodyClassName="body" header={{ title: 'December', titleText: 'Spending', date: 'Tuesday 8 December', basis: 'Spending recorded to 7 December', basisLink: { label: '58 transactions', onClick, short: 'Recorded to 7 December' } }}>{() => <p>Body</p>}</PageLayout>)
  expect(container.querySelector('.page-header-basis')!.textContent).toBe('Spending recorded to 7 December58 transactions')
  fireEvent.click(screen.getByRole('button', { name: '58 transactions' }))
  expect(onClick).toHaveBeenCalledTimes(1)
})
