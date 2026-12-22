// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { PageFind } from './PageFind'

const screenIs = (phone: boolean) => vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: phone, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })
const find = (query: string) => <PageFind query={query} chips={<div role="group" aria-label="Filters on">Ada</div>}><input aria-label="Search"/></PageFind>

it('keeps what’s on out of the pinned row on a phone, so the row never grows, and in the row on a wide page', () => {
  screenIs(true)
  render(find(''))
  const row = () => screen.getByLabelText('Search').closest('.find')!
  expect(row()).not.toContainElement(screen.getByRole('group', { name: 'Filters on' }))
  expect(row().compareDocumentPosition(screen.getByRole('group', { name: 'Filters on' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  cleanup()
  screenIs(false)
  render(find(''))
  expect(row()).toContainElement(screen.getByRole('group', { name: 'Filters on' }))
})

it('starts new results directly under a pinned row, and leaves the page alone otherwise', () => {
  screenIs(true)
  const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  let scrollY = 900
  vi.spyOn(window, 'scrollY', 'get').mockImplementation(() => scrollY)
  // The row sits 200px down the page and pins 100px from the top.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const place = 200 - scrollY
    return { top: this.style.position === 'static' ? place : Math.max(100, place) } as DOMRect
  })
  const style = window.getComputedStyle.bind(window)
  vi.spyOn(window, 'getComputedStyle').mockImplementation(element => (element as HTMLElement).classList.contains('page-find') ? { position: 'sticky', top: '100px' } as CSSStyleDeclaration : style(element))
  const { rerender } = render(find(''))
  expect(scrollTo).not.toHaveBeenCalled()
  rerender(find('gro'))
  expect(scrollTo).toHaveBeenLastCalledWith(0, 100)
  scrollTo.mockClear()
  // Clearing goes back to where the page chooses; and a row not yet pinned stays put.
  rerender(find(''))
  scrollY = 20
  rerender(find('g'))
  expect(scrollTo).not.toHaveBeenCalled()
})
