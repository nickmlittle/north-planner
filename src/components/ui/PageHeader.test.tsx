// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { PageHeader } from './PageHeader'

afterEach(cleanup)

it('carries a pinned title only when asked, silently, since the page already has that heading', () => {
  const { rerender } = render(<PageHeader title="Plan" titleText="Plan" date="Friday 18 December" pinnedTitle="January" portal={false}/>)
  expect(screen.getByText('January')).toHaveAttribute('aria-hidden', 'true')
  rerender(<PageHeader title="Spending" titleText="Spending" date="Friday 18 December" portal={false}/>)
  expect(document.querySelector('.page-header-pinned')).toBeNull()
})

it('puts the last title back when it goes, but never over one set since', () => {
  document.title = 'Before'
  const first = render(<PageHeader title="Home" titleText="Home" portal={false}/>)
  expect(document.title).toBe('Home · North')
  first.unmount()
  expect(document.title).toBe('Before')
  // A page still loading keeps the old one mounted after the new title is in.
  const second = render(<PageHeader title="Home" titleText="Home" portal={false}/>)
  document.title = 'Do my transfers · North'
  second.unmount()
  expect(document.title).toBe('Do my transfers · North')
})
