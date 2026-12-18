// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { PlannerHeader } from './PlannerHeader'

afterEach(() => { cleanup(); localStorage.clear() })

it('keeps save failures visible and sends the phone account button to Settings', () => {
  const signOut = vi.fn()
  const selectView = vi.fn()
  render(<PlannerHeader currentView="spending" setupComplete warning="The latest changes could not be saved to cloud storage." saveStatus="Unsaved changes" email="person@example.com" onSignOut={signOut} onSelectView={selectView} />)
  // Cloud saves get the page's own Notice (App); the header keeps the status in its account button.
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Account and settings' }))
  expect(selectView).toHaveBeenCalledWith('settings')
  expect(screen.queryByRole('dialog', { name: 'Account and settings' })).not.toBeInTheDocument()
  expect(signOut).not.toHaveBeenCalled()
  cleanup()
  render(<PlannerHeader currentView="spending" setupComplete warning="Your browser storage is full." saveStatus="Saved" onSelectView={() => {}}/>)
  expect(screen.getByRole('alert')).toHaveTextContent('Save failed')
})

it.each([
  ['Saving…', 'Saving…', '◌'],
  ['Unsaved changes', 'Unsaved changes', '◌'],
  ['Loading budget…', 'Loading…', '◌'],
  ['Choose a version', 'Choose a version', '!'],
  ['Not saved', 'Save failed', '!'],
])('shows a status only when it isn’t Saved: %s', (saveStatus, label, mark) => {
  render(<PlannerHeader currentView="plan" setupComplete saveStatus={saveStatus} onSelectView={() => {}} />)
  expect(screen.getByRole('button', { name: 'Account and settings' })).toHaveTextContent(mark)
  expect(document.querySelector('.sidebar-account-status')).toHaveAttribute('title', label)
})

it('shows no status mark when saved, with the status retained in the desktop account control', () => {
  render(<PlannerHeader currentView="plan" setupComplete saveStatus="Saved" onSelectView={() => {}} />)
  const trigger = screen.getByRole('button', { name: 'Account and settings' })
  expect(trigger.textContent).toBe('')
  expect(document.querySelector('.sidebar-account-status')).toHaveTextContent('✓')
  expect(document.querySelector('.sidebar-account-status')).toHaveAttribute('title', 'Saved')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

it('lists Home, Spending and Plan before an account button that opens Settings', () => {
  const selectView = vi.fn()
  localStorage.setItem('north.transferPerson', 'ada')
  render(<PlannerHeader currentView="spending" setupComplete counts={{ spending: 4 }} loop={{ toSort: 4, toMovePence: 14059, onOpen: vi.fn() }} email="ada@example.com" people={[{ id: 'ada', name: 'Ada' }]} onSelectView={selectView} />)
  const sidebar = within(screen.getByRole('navigation', { name: 'Main navigation' }))
  const phone = within(screen.getByRole('navigation', { name: 'Mobile navigation' }))
  const sidebarButtons = sidebar.getAllByRole('button').filter(button => !button.classList.contains('sidebar-loop'))
  expect(sidebarButtons.map(button => button.getAttribute('aria-label'))).toEqual(['Home', 'Spending, 4 to sort · £140.59 to move', 'Plan', 'Ada'])
  expect(phone.getAllByRole('button').map(button => button.textContent)).toEqual(['Home', '4Spending', 'Plan'])
  expect(phone.getByRole('button', { name: 'Spending, 4 to sort' })).toBeInTheDocument()
  expect(sidebar.getByRole('button', { name: 'Spending, 4 to sort · £140.59 to move' })).toHaveAttribute('aria-current', 'page')
  expect(sidebar.getByRole('button', { name: 'Spending, 4 to sort · £140.59 to move' }).querySelector('.sidebar-count')).toBeNull()
  expect(sidebar.getByRole('button', { name: 'Plan' })).not.toHaveAttribute('aria-current')
  fireEvent.click(sidebar.getByRole('button', { name: 'Plan' }))
  expect(selectView).toHaveBeenCalledWith('plan')
  fireEvent.click(sidebar.getByRole('button', { name: 'Ada' }))
  expect(selectView).toHaveBeenCalledWith('settings')
  fireEvent.click(phone.getByRole('button', { name: /^Spending/ }))
  expect(selectView).toHaveBeenCalledWith('spending')
})

it('offers only Settings until setup is done', () => {
  render(<PlannerHeader currentView="settings" setupComplete={false} onSelectView={() => {}} />)
  expect(within(screen.getByRole('navigation', { name: 'Main navigation' })).getAllByRole('button').map(button => button.getAttribute('aria-label'))).toEqual(['Settings'])
  expect(screen.queryByRole('navigation', { name: 'Mobile navigation' })).not.toBeInTheDocument()
})

it.each(['home', 'plan', 'spending', 'settings'] as const)('keeps the account button top right on %s and sends it to Settings', view => {
  const selectView = vi.fn(), signOut = vi.fn()
  render(<PlannerHeader currentView={view} setupComplete saveStatus="Saved" email="ada@example.com" people={[{ id: 'ada', name: 'Ada' }]} onSignOut={signOut} onSelectView={selectView} />)
  const bar = document.querySelector('.mobile-header-bar')!
  expect(bar.lastElementChild).toHaveAccessibleName('Account and settings')
  fireEvent.click(within(bar as HTMLElement).getByRole('button', { name: 'Account and settings' }))
  expect(selectView).toHaveBeenCalledWith('settings')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(signOut).not.toHaveBeenCalled()
})

it('expands the sidebar on wide windows unless someone collapsed it, and remembers the toggle', () => {
  const media = (wide: boolean) => vi.stubGlobal('matchMedia', vi.fn((query: string) => ({ matches: query.includes('1280') ? wide : false, addEventListener: vi.fn(), removeEventListener: vi.fn() })))
  try {
    localStorage.removeItem('north.sidebar')
    media(true)
    const { unmount } = render(<PlannerHeader currentView="home" setupComplete onSelectView={() => {}} />)
    const toggle = () => screen.getByRole('button', { name: /sidebar$/ })
    expect(document.querySelector('.planner-sidebar')).toHaveClass('desktop-expanded')
    expect(toggle()).toHaveAccessibleName('Collapse sidebar')
    fireEvent.click(toggle())
    expect(document.querySelector('.planner-sidebar')).not.toHaveClass('desktop-expanded')
    expect(localStorage.getItem('north.sidebar')).toBe('collapsed')
    unmount()
    render(<PlannerHeader currentView="home" setupComplete onSelectView={() => {}} />)
    expect(document.querySelector('.planner-sidebar')).not.toHaveClass('desktop-expanded')
    cleanup()
    localStorage.removeItem('north.sidebar')
    media(false)
    render(<PlannerHeader currentView="home" setupComplete onSelectView={() => {}} />)
    expect(document.querySelector('.planner-sidebar')).not.toHaveClass('desktop-expanded')
    fireEvent.click(toggle())
    expect(document.querySelector('.planner-sidebar')).toHaveClass('desktop-expanded')
    expect(localStorage.getItem('north.sidebar')).toBe('expanded')
  } finally { vi.unstubAllGlobals(); localStorage.removeItem('north.sidebar') }
})

it('pins only the header bar once its rows scroll away, keeping the header’s height so the page does not jump', () => {
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { callback(0); return 1 })
  vi.stubGlobal('cancelAnimationFrame', () => {})
  const scrollY = vi.spyOn(window, 'scrollY', 'get').mockReturnValue(0)
  const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(180)
  try {
    render(<PlannerHeader currentView="settings" setupComplete onSelectView={() => {}} />)
    const header = document.querySelector<HTMLElement>('.mobile-app-header')!
    expect(header).not.toHaveClass('is-collapsed')
    // jsdom has no stylesheet, so the bar's safe-area padding reads as 0 and the pinned bar is one 48px row.
    scrollY.mockReturnValue(140)
    act(() => { window.dispatchEvent(new Event('scroll')) })
    expect(header).toHaveClass('is-collapsed')
    expect(header.style.height).toBe('180px')
    scrollY.mockReturnValue(120)
    act(() => { window.dispatchEvent(new Event('scroll')) })
    expect(header).not.toHaveClass('is-collapsed')
    expect(header.style.height).toBe('')
    // A date header stays whole (CSS pins it), and says how far into its first 32px the page has scrolled.
    document.getElementById('mobile-header-page-slot')!.innerHTML = '<div class="page-header-date"></div>'
    for (const [y, progress, scrolled] of [[0, '0', false], [16, '0.5', true], [140, '1', true]] as const) {
      scrollY.mockReturnValue(y)
      act(() => { window.dispatchEvent(new Event('scroll')) })
      expect(header).not.toHaveClass('is-collapsed')
      expect(header.style.getPropertyValue('--header-scrolled')).toBe(progress)
      expect(header.classList.contains('is-scrolled')).toBe(scrolled)
    }
    // The header is the page's solid top edge itself; no separate strip for content to vanish behind.
    expect(document.querySelector('.mobile-status-background')).toBeNull()
  } finally {
    height.mockRestore()
    scrollY.mockRestore()
    vi.unstubAllGlobals()
  }
})

it('marks the current page in the phone nav with the icon pill', () => {
  render(<PlannerHeader currentView="spending" setupComplete onSelectView={() => {}} />)
  const nav = screen.getByRole('navigation', { name: 'Mobile navigation' })
  const current = within(nav).getByRole('button', { name: 'Spending' })
  expect(current).toHaveAttribute('aria-current', 'page')
  expect(current.querySelector('.mobile-nav-icon')).toHaveAttribute('aria-hidden', 'true')
  expect(within(nav).getByRole('button', { name: 'Plan' })).not.toHaveAttribute('aria-current')
})

it('shows the loop line only when there is something to do and the page doesn’t hide it', () => {
  const onOpen = vi.fn()
  const { rerender } = render(<PlannerHeader currentView="plan" setupComplete loop={{ toSort: 4, toMovePence: 14059, onOpen }} onSelectView={() => {}} />)
  const sidebar = within(screen.getByRole('navigation', { name: 'Main navigation' }))
  const line = sidebar.getByRole('button', { name: '4 to sort · £140.59 to move' })
  expect(line).toHaveTextContent('4 to sort · £140.59 to move')
  fireEvent.click(line)
  expect(onOpen).toHaveBeenCalledOnce()
  // Collapsed, it's a dot on Spending's icon, with the same words for screen readers.
  expect(sidebar.getByRole('button', { name: 'Spending, 4 to sort · £140.59 to move' }).querySelector('.sidebar-dot')).not.toBeNull()
  rerender(<PlannerHeader currentView="plan" setupComplete loop={{ toSort: 0, toMovePence: 14059, onOpen }} onSelectView={() => {}} />)
  expect(sidebar.getByRole('button', { name: '£140.59 to move' })).toBeInTheDocument()
  rerender(<PlannerHeader currentView="plan" setupComplete loop={{ toSort: 4, toMovePence: 0, onOpen }} onSelectView={() => {}} />)
  expect(sidebar.getByRole('button', { name: '4 to sort' })).toBeInTheDocument()
  rerender(<PlannerHeader currentView="spending" setupComplete hideLoop loop={{ toSort: 4, toMovePence: 14059, onOpen }} onSelectView={() => {}} />)
  expect(sidebar.queryByRole('button', { name: /to sort|to move/ })).not.toBeInTheDocument()
  expect(sidebar.getByRole('button', { name: 'Spending' })).toBeInTheDocument()
  rerender(<PlannerHeader currentView="plan" setupComplete loop={{ toSort: 0, toMovePence: 0, onOpen }} onSelectView={() => {}} />)
  expect(sidebar.queryByRole('button', { name: /to sort|to move/ })).not.toBeInTheDocument()
  expect(sidebar.getByRole('button', { name: 'Spending' }).querySelector('.sidebar-dot')).toBeNull()
})

const accountButton = () => document.querySelector('.sidebar-account-link') as HTMLElement

it('labels the sidebar account row with the person and keeps the email only in the title', () => {
  localStorage.setItem('north.transferPerson', 'ada')
  render(<PlannerHeader currentView="plan" setupComplete email="ada@example.com" people={[{ id: 'ada', name: 'Ada' }]} onSelectView={() => {}} />)
  expect(accountButton().querySelector('.sidebar-account-name')).toHaveTextContent('Ada')
  expect(accountButton()).toHaveAttribute('title', 'ada@example.com')
  expect(accountButton()).toHaveAccessibleName('Ada')
})

it('falls back to the email, which truncates, when no person is known', () => {
  render(<PlannerHeader currentView="plan" setupComplete email="someone@example.com" onSelectView={() => {}} />)
  expect(accountButton().querySelector('.sidebar-account-name')).toHaveTextContent('someone@example.com')
  expect(accountButton()).toHaveAttribute('title', 'someone@example.com')
})

it.each(['expanded', 'collapsed'])('shows Saved as a tick when the sidebar is %s', state => {
  localStorage.setItem('north.sidebar', state)
  render(<PlannerHeader currentView="plan" setupComplete saveStatus="Saved" onSelectView={() => {}} />)
  expect(document.querySelector('.sidebar-account-status')).toHaveTextContent(/^✓$/)
})

it.each([['Saving…', 'Saving…'], ['Not saved', 'Save failed']])('shows %s as words when the sidebar is expanded', (saveStatus, words) => {
  localStorage.setItem('north.sidebar', 'expanded')
  render(<PlannerHeader currentView="plan" setupComplete saveStatus={saveStatus} onSelectView={() => {}} />)
  expect(document.querySelector('.sidebar-account-status')).toHaveTextContent(new RegExp(`^${words}$`))
})

it('announces the save status in a polite live region outside the account button', () => {
  const { rerender } = render(<PlannerHeader currentView="plan" setupComplete saveStatus="Saved" onSelectView={() => {}} />)
  const region = screen.getByRole('status', { name: '' , hidden: true })
  expect(region).toHaveAttribute('aria-live', 'polite')
  expect(region).toHaveTextContent('Saved')
  expect(accountButton().contains(region)).toBe(false)
  rerender(<PlannerHeader currentView="plan" setupComplete saveStatus="Saving…" onSelectView={() => {}} />)
  expect(region).toHaveTextContent('Saving…')
})

it.each(['expanded', 'collapsed'])('announces a failed save in the live region when the sidebar is %s', state => {
  localStorage.setItem('north.sidebar', state)
  const { rerender } = render(<PlannerHeader currentView="plan" setupComplete saveStatus="Saved" onSelectView={() => {}} />)
  const region = screen.getByRole('status', { name: '', hidden: true })
  expect(region).toHaveAttribute('aria-live', 'polite')
  rerender(<PlannerHeader currentView="plan" setupComplete saveStatus="Not saved" onSelectView={() => {}} />)
  expect(screen.getByRole('status', { name: '', hidden: true })).toBe(region)
  expect(region).toHaveTextContent('Save failed')
})
