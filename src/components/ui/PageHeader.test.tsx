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
