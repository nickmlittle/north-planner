// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { PageFrame } from './PageFrame'

it('keeps custom workspace regions beside the panel slot', () => {
  render(<PageFrame title="Plan" shape="workspace" regions={<p>Plan content</p>} panel={<p>Income summary</p>}/> )
  const workspace = document.querySelector('.workspace')
  expect(workspace).not.toBeNull()
  expect(within(workspace as HTMLElement).getByText('Plan content')).toBeInTheDocument()
  expect(within(screen.getByRole('complementary', { name: 'Workspace panel' })).getByText('Income summary')).toBeInTheDocument()
})
