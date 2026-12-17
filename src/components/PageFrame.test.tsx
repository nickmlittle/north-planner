// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { createRef } from 'react'
import { PageFrame } from './PageFrame'

it('exposes the page frame element to pages that own its scroll position', () => {
  const ref = createRef<HTMLDivElement>()
  render(<PageFrame frameRef={ref} title="Setup" hideHeading/>)
  expect(ref.current).toHaveClass('page-frame--reading')
})

it('places the summary, controls and body under the heading', () => {
  render(<PageFrame title="Setup" summary={<p>Summary</p>} pageControls={<p>Controls</p>}><p>Body</p></PageFrame>)
  expect(screen.getByRole('heading', { name: 'Setup' })).toBeInTheDocument()
  expect(screen.getByText('Summary').parentElement).toHaveClass('page-frame-summary')
  expect(screen.getByText('Controls').parentElement).toHaveClass('page-frame-controls')
  expect(screen.getByText('Body').parentElement).toHaveClass('page-frame-body')
})
