// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MonthHeading } from './MonthHeading'
afterEach(cleanup)

it('opens a year of months under the heading, marks this month, and picks one', () => {
  const onChange = vi.fn()
  render(<MonthHeading id="h" text="January" month="2027-01" today="2026-12-16" onChange={onChange}/>)
  const heading = screen.getByRole('heading', { level: 2, name: 'January' })
  const button = within(heading).getByRole('button')
  expect(button).toHaveAttribute('aria-expanded', 'false')
  fireEvent.click(button)
  const picker = screen.getByRole('dialog', { name: 'Choose a month' })
  expect(within(picker).getByRole('button', { name: /^January 2027/ })).toHaveAttribute('aria-current', 'true')
  fireEvent.click(within(picker).getByRole('button', { name: 'Previous year' }))
  expect(within(picker).getByRole('button', { name: /^December 2026, this month/ })).toBeInTheDocument()
  fireEvent.click(within(picker).getByRole('button', { name: /^October 2026/ }))
  expect(onChange).toHaveBeenCalledWith('2026-10')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

it('closes on Escape and gives focus back to the heading', () => {
  render(<MonthHeading id="h" text="January" month="2027-01" today="2026-12-16" onChange={() => {}}/>)
  fireEvent.click(screen.getByRole('button', { name: 'January' }))
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'January' })).toHaveFocus()
})
