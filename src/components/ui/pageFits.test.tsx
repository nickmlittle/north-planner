// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { pageFits, usePageFits } from './pageFits'

function Page() { usePageFits(); return null }
const pageHeight = (height: number) => vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(height)

describe('pageFits', () => {
  afterEach(() => { cleanup(); vi.restoreAllMocks() })

  it('fits when the page is no taller than the screen, give or take a rounded pixel', () => {
    expect(pageFits(812, 812)).toBe(true)
    expect(pageFits(813, 812)).toBe(true)
    expect(pageFits(814, 812)).toBe(false)
  })

  it('marks the page while it fits, follows a resize, and tidies up', () => {
    const height = pageHeight(window.innerHeight)
    const { unmount } = render(<Page />)
    expect(document.documentElement.hasAttribute('data-page-fits')).toBe(true)
    height.mockReturnValue(window.innerHeight + 400)
    window.dispatchEvent(new Event('resize'))
    expect(document.documentElement.hasAttribute('data-page-fits')).toBe(false)
    height.mockReturnValue(window.innerHeight)
    window.dispatchEvent(new Event('resize'))
    unmount()
    expect(document.documentElement.hasAttribute('data-page-fits')).toBe(false)
  })
})
