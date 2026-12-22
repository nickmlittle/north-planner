// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { Breadcrumb, EmptyState, ListRow, Meter, PageHeader, Section, StatStrip, StatTile, StatusChip, Tabs, useToast, ToastNoteContext } from '.'
afterEach(() => { cleanup(); vi.useRealTimers() })

it('PageHeader is the page’s only h1, and names the document', () => {
  const { unmount } = render(<PageHeader title="Settings" titleText="Settings" context="Household and accounts" breadcrumb={[{ label: 'Home', onClick: () => {} }, { label: 'Settings' }]} actions={<button type="button">Add</button>}/>)
  expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Settings')
  expect(document.title).toBe('Settings · North')
  unmount()
  render(<PageHeader title="Payday" titleText="Payday" monthLabel="November 2026"/>)
  expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Payday')
  expect(document.title).toBe('Payday · November 2026 · North')
})

it('Breadcrumb links back and marks the current page', () => {
  const back = vi.fn()
  render(<Breadcrumb items={[{ label: 'Month', onClick: back }, { label: 'Groceries' }]}/>)
  fireEvent.click(screen.getByRole('button', { name: 'Month' }))
  expect(back).toHaveBeenCalled()
  expect(screen.getByText('Groceries')).toHaveAttribute('aria-current', 'page')
  expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toBeInTheDocument()
})

it('ListRow is a button with onOpen, a link with href, and plain otherwise', () => {
  const open = vi.fn()
  render(<><ListRow title="Upload Amex transactions" meta="Last uploaded Mon 9 Nov" onOpen={open}/><ListRow title="Move £140.59" href="#move" trailing="£140.59"/><ListRow title="All sorted" tone="done"/></>)
  const button = screen.getByRole('button', { name: /Upload Amex transactions/ })
  fireEvent.click(button)
  expect(open).toHaveBeenCalled()
  expect(screen.getByRole('link', { name: /Move £140.59/ })).toHaveAttribute('href', '#move')
  expect(screen.getByText('All sorted').closest('.list-row')!.tagName).toBe('DIV')
  expect(screen.getByText('All sorted').closest('.list-row')).toHaveClass('is-done')
})

it('Tabs follow the ARIA tabs pattern, and arrow keys move and select', () => {
  function Harness() { const [tab, setTab] = useState('sort'); return <Tabs label="Spending" current={tab} onSelect={setTab} tabs={[{ id: 'sort', label: 'To sort', count: 4 }, { id: 'all', label: 'Transactions' }, { id: 'statements', label: 'Statements' }]}><p>{tab} panel</p></Tabs> }
  render(<Harness/>)
  const list = screen.getByRole('tablist', { name: 'Spending' })
  const [sort, all, statements] = screen.getAllByRole('tab')
  expect(sort).toHaveAttribute('aria-selected', 'true')
  expect(sort).toHaveAccessibleName('To sort4')
  expect(all).toHaveAttribute('tabindex', '-1')
  expect(screen.getByRole('tabpanel')).toHaveAccessibleName('To sort4')
  fireEvent.keyDown(list, { key: 'ArrowRight' })
  expect(all).toHaveAttribute('aria-selected', 'true')
  expect(all).toHaveFocus()
  fireEvent.keyDown(list, { key: 'End' })
  expect(statements).toHaveFocus()
  fireEvent.keyDown(list, { key: 'ArrowRight' })
  expect(sort).toHaveFocus()
  expect(screen.getByRole('tabpanel')).toHaveTextContent('sort panel')
})

it('Meter is an image with the caller’s words, and hatches what’s over', () => {
  render(<Meter value={442966} max={400000} label="Ada: £4,429.66 planned of £4,000.00, £429.66 over"/>)
  const meter = screen.getByRole('img', { name: 'Ada: £4,429.66 planned of £4,000.00, £429.66 over' })
  expect(meter.querySelector('.meter-over')).not.toBeNull()
  expect((meter.querySelector('.meter-fill') as HTMLElement).style.width).toBe(`${400000 / 442966 * 100}%`)
})

it('StatusChip always has words, and StatTile tones only its value', () => {
  render(<><StatusChip tone="warning" dot>Ahead of pace</StatusChip><StatStrip label="This month"><StatTile label="Plan" value="£1,141.87 over" tone="critical" onOpen={() => {}} openLabel="Open Plan"/></StatStrip></>)
  expect(screen.getByText('Ahead of pace')).toHaveClass('status-chip', 'is-warning')
  expect(screen.getByRole('region', { name: 'This month' })).toHaveTextContent('Plan£1,141.87 overOpen Plan')
  expect(screen.getByText('£1,141.87 over').closest('.stat-tile')).toHaveClass('is-critical')
})

it('Section has one heading style, and folds to a row that expands', () => {
  const expand = vi.fn()
  render(<><Section title="Pots" count={9} aside="In Monzo"><p>Body</p></Section><Section title="Payday" collapsed={{ summary: 'Done · 18 of 18', onExpand: expand }}/></>)
  expect(screen.getByRole('region', { name: 'Pots9' })).toHaveTextContent('Body')
  const fold = screen.getByRole('button', { name: /Payday/ })
  expect(fold).toHaveAttribute('aria-expanded', 'false')
  fireEvent.click(fold)
  expect(expand).toHaveBeenCalled()
})

it('EmptyState says what’s missing and offers one action', () => {
  render(<EmptyState title="Nothing to sort" action={<button type="button">Upload</button>}>Upload the latest export.</EmptyState>)
  expect(screen.getByText('Nothing to sort')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Upload' })).toBeInTheDocument()
})

it('useToast announces politely and clears after 2.5s', () => {
  vi.useFakeTimers()
  function Harness() { const { show, toast } = useToast(); return <><button type="button" onClick={() => show('Copied £2,215.45')}>Copy</button>{toast}</> }
  render(<Harness/>)
  fireEvent.click(screen.getByRole('button', { name: 'Copy' }))
  expect(screen.getByRole('status')).toHaveTextContent('Copied £2,215.45')
  act(() => { vi.advanceTimersByTime(2500) })
  expect(screen.getByRole('status')).toBeEmptyDOMElement()
})

it('useToast adds a note that arrives while the toast is still showing', () => {
  function Harness() { const { show, toast } = useToast(); return <><button type="button" onClick={() => show('Saved')}>Save</button>{toast}</> }
  const view = render(<ToastNoteContext.Provider value={undefined}><Harness/></ToastNoteContext.Provider>)
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(screen.getByRole('status')).toHaveTextContent('Saved')
  view.rerender(<ToastNoteContext.Provider value="only in this tab"><Harness/></ToastNoteContext.Provider>)
  expect(screen.getByRole('status')).toHaveTextContent('Saved · only in this tab')
})

it('useToast carries two actions for 8s, and either one closes it', () => {
  vi.useFakeTimers()
  const open = vi.fn(), undo = vi.fn()
  function Harness() { const { show, toast } = useToast(); return <><button type="button" onClick={() => show('Groceries is now £110 ahead of pace', [{ label: 'Open Groceries', onClick: open }, { label: 'Undo', onClick: undo }])}>Place</button>{toast}</> }
  render(<Harness/>)
  fireEvent.click(screen.getByRole('button', { name: 'Place' }))
  expect(screen.getByRole('status')).toHaveClass('has-action')
  expect(within(screen.getByRole('status')).getAllByRole('button').map(button => button.textContent)).toEqual(['Open Groceries', 'Undo'])
  act(() => { vi.advanceTimersByTime(7999) })
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
  expect(undo).toHaveBeenCalled()
  expect(open).not.toHaveBeenCalled()
  expect(screen.getByRole('status')).toBeEmptyDOMElement()
})

/** A page with a button to press, and a toast with Undo. */
function toastPage(onUndo = () => {}) {
  vi.useFakeTimers()
  function Harness() {
    const { show, hide, toast } = useToast()
    return <><main id="content" tabIndex={-1}><button type="button" onClick={() => show('Moved', { label: 'Undo', onClick: onUndo })}>Move</button><button type="button" onClick={() => show('Copied')}>Copy</button><button type="button" onClick={hide}>Hide</button></main>{toast}</>
  }
  render(<Harness/>)
  fireEvent.click(screen.getByRole('button', { name: 'Move' }))
}
const status = () => screen.getByRole('status')
const pass = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })

it('useToast waits while the pointer is on its action, then gives the rest of its time', () => {
  toastPage()
  pass(3000)
  fireEvent.pointerEnter(status())
  pass(60000)
  expect(status()).toHaveTextContent('Moved')
  fireEvent.pointerLeave(status())
  pass(4999)
  expect(status()).toHaveTextContent('Moved')
  pass(1)
  expect(status()).toBeEmptyDOMElement()
})

it('useToast waits while its action has the focus, and never goes the moment that ends', () => {
  toastPage()
  pass(7900)
  const undo = screen.getByRole('button', { name: 'Undo' })
  act(() => undo.focus())
  fireEvent.pointerEnter(status())
  fireEvent.pointerLeave(status())
  pass(60000)
  expect(undo).toHaveFocus()
  act(() => screen.getByRole('button', { name: 'Move' }).focus())
  pass(2499)
  expect(status()).toHaveTextContent('Moved')
  pass(1)
  expect(status()).toBeEmptyDOMElement()
  expect(screen.getByRole('button', { name: 'Move' })).toHaveFocus()
})

it('useToast starts afresh with each message, even one that comes while it’s held', () => {
  toastPage()
  fireEvent.pointerEnter(status())
  fireEvent.click(screen.getByRole('button', { name: 'Move' }))
  pass(60000)
  expect(status()).toHaveTextContent('Moved')
  // Nothing to press on this one, so nothing holds it.
  fireEvent.click(screen.getByRole('button', { name: 'Copy' }))
  pass(2500)
  expect(status()).toBeEmptyDOMElement()
  fireEvent.click(screen.getByRole('button', { name: 'Move' }))
  pass(8000)
  expect(status()).toBeEmptyDOMElement()
})

it('useToast leaves focus where it came from, or on the page, when it goes with the focus', () => {
  toastPage()
  const move = screen.getByRole('button', { name: 'Move' })
  act(() => move.focus())
  act(() => screen.getByRole('button', { name: 'Undo' }).focus())
  fireEvent.click(screen.getByRole('button', { name: 'Hide' }))
  pass(100)
  expect(move).toHaveFocus()
  cleanup()
  toastPage()
  act(() => screen.getByRole('button', { name: 'Undo' }).focus())
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
  pass(100)
  expect(document.getElementById('content')).toHaveFocus()
  cleanup()
  // An action that puts the focus somewhere itself keeps it there.
  toastPage(() => screen.getByRole('button', { name: 'Copy' }).focus())
  act(() => screen.getByRole('button', { name: 'Undo' }).focus())
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
  pass(100)
  expect(screen.getByRole('button', { name: 'Copy' })).toHaveFocus()
})

/** Where the toast is, as its message changes: jsdom lays nothing out. */
const toastFrom = (left: () => number) => vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) { const x = this.classList.contains('toast') ? left() : 0; return new DOMRect(x, 700, 400 - x, 48) })
/** jsdom's pointer events carry no place. */
const point = (type: string, target: Element, clientX: number) => act(() => { target.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX, clientY: 720 })) })

it('useToast isn’t held by a pointer that a shorter message has left behind', () => {
  let left = 100
  const rect = toastFrom(() => left)
  toastPage()
  // React hears pointerenter as pointerover. The button under the pointer goes with its message, so no leave follows.
  point('pointerover', status(), 120)
  left = 200
  fireEvent.click(screen.getByRole('button', { name: 'Move' }))
  pass(8000)
  expect(status()).toBeEmptyDOMElement()
  // Still under it: still held.
  left = 100
  fireEvent.click(screen.getByRole('button', { name: 'Move' }))
  point('pointerover', status(), 120)
  fireEvent.click(screen.getByRole('button', { name: 'Move' }))
  pass(60000)
  expect(status()).toHaveTextContent('Moved')
  // The next move elsewhere says it has gone, without a leave.
  point('pointermove', document.getElementById('content')!, 20)
  pass(8000)
  expect(status()).toBeEmptyDOMElement()
  rect.mockRestore()
})

it('useToast isn’t held by a focused action that a new message took away', () => {
  vi.useFakeTimers()
  function Harness() { const { show, toast } = useToast(); return <><main id="content" tabIndex={-1}><button type="button" onClick={() => show('Ahead', { label: 'Open', onClick: () => {} })}>First</button><button type="button" onClick={() => show('Moved', { label: 'Undo', onClick: () => {} })}>Second</button></main>{toast}</> }
  render(<Harness/>)
  fireEvent.click(screen.getByRole('button', { name: 'First' }))
  act(() => screen.getByRole('button', { name: 'Open' }).focus())
  fireEvent.click(screen.getByRole('button', { name: 'Second' }))
  pass(100)
  expect(document.getElementById('content')).toHaveFocus()
  pass(8000)
  expect(status()).toBeEmptyDOMElement()
})
