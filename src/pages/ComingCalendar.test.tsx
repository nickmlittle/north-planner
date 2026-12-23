// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { CalendarRow, ComingUpRow } from '../domain/comingUp'
import { ComingCalendar } from './ComingCalendar'

afterEach(cleanup)

const row = (date: string, name: string, extra: Partial<CalendarRow> = {}): CalendarRow => ({ key: `${name}:${date}`, date, kind: 'bill', name, pence: 4500, side: 'household', short: false, done: false, ...extra })
const calendar = { from: '2026-12-01', until: '2026-12-31', rows: [
  row('2026-12-02', 'Water', { done: true }),
  row('2026-12-18', 'Broadband'), row('2026-12-18', 'Energy', { pence: 12000 }),
  row('2026-12-24', 'Your pay', { kind: 'pay', pence: undefined, personId: 'ada', side: 'ada' }),
  row('2026-12-28', 'Council tax', { short: true }), row('2026-12-30', 'Phone'),
] }
const view = (rows: ComingUpRow[] = [], onEditPay?: (row: ComingUpRow) => void) => render(<ComingCalendar calendar={calendar} rows={rows} today="2026-12-16" sideName={() => 'Household'} onEditPay={onEditPay}/>)
const dayOf = (name: RegExp) => screen.getByRole('button', { name })
const listed = () => screen.getAllByRole('listitem').map(item => item.textContent)

it('draws the month in whole weeks from Monday, with each day’s total going out and Pay on a payday', () => {
  view()
  const grid = screen.getByRole('group', { name: 'This month, day by day' })
  expect(within(grid).getAllByRole('button')).toHaveLength(31)
  // 1 December 2026 is a Tuesday: one empty cell leads, and three follow the 31st.
  expect(grid.querySelectorAll(':scope > span:not(.home-cal__head)')).toHaveLength(4)
  expect(dayOf(/^Friday 18 December, Broadband, Energy$/)).toHaveTextContent('18£165')
  expect(dayOf(/^Thursday 24 December, Your pay$/)).toHaveTextContent('24Pay')
  expect(dayOf(/^Wednesday 16 December$/)).toHaveAttribute('aria-current', 'date')
  expect(dayOf(/^Tuesday 15 December$/)).toHaveTextContent(/^15$/)
})

it('lists the next three things, and a pressed day’s own until it is pressed again', () => {
  view()
  expect(screen.getByRole('heading', { name: 'Next' })).toBeInTheDocument()
  expect(listed()).toEqual(['Broadband £45Friday 18 December', 'Energy £120Friday 18 December', 'Your payThursday 24 December'])
  fireEvent.click(dayOf(/^Wednesday 2 December/))
  expect(screen.getByRole('heading', { name: 'Wednesday 2 December' })).toBeInTheDocument()
  expect(listed()).toEqual(['Water £45Gone out'])
  fireEvent.click(dayOf(/^Monday 28 December/))
  expect(listed()).toEqual(['Council tax £45HouseholdShort'])
  fireEvent.click(dayOf(/^Tuesday 15 December$/))
  expect(screen.getByText('Nothing went out')).toBeInTheDocument()
  fireEvent.click(dayOf(/^Tuesday 15 December$/))
  expect(screen.getByRole('heading', { name: 'Next' })).toBeInTheDocument()
})

it('keeps the date button on your own pay', () => {
  const own: ComingUpRow = { key: 'pay:2027-01:ada', date: '2026-12-24', kind: 'pay', name: 'Your pay', side: 'ada', short: false, personId: 'ada', month: '2027-01', editable: true }
  const onEditPay = vi.fn()
  view([own], onEditPay)
  fireEvent.click(screen.getByRole('button', { name: 'Change your pay date for December, now Thursday 24 December' }))
  expect(onEditPay).toHaveBeenCalledWith(own)
})

it('names the next month on its first day when the calendar runs on', () => {
  render(<ComingCalendar calendar={{ from: '2026-12-01', until: '2027-01-05', rows: [] }} rows={[]} today="2026-12-29" sideName={() => 'Household'}/>)
  expect(dayOf(/^Friday 1 January$/)).toHaveTextContent('1 Jan')
  expect(screen.getByText('Nothing is due')).toBeInTheDocument()
})

it('lets you say your pay is in from its own row, when it is due and not yet confirmed', () => {
  const due = row('2026-12-16', 'Your pay', { kind: 'pay', pence: undefined, personId: 'ada', side: 'ada', month: '2027-01', confirm: true })
  const onPayIn = vi.fn()
  render(<ComingCalendar calendar={{ ...calendar, rows: [due, ...calendar.rows.slice(1)] }} rows={[]} today="2026-12-16" sideName={() => 'Household'} onPayIn={onPayIn}/>)
  expect(listed()[0]).toContain('Your pay')
  fireEvent.click(screen.getByRole('button', { name: 'Yes, it’s in' }))
  expect(onPayIn).toHaveBeenCalledWith(expect.objectContaining({ month: '2027-01', personId: 'ada' }))
})

it('has no Yes, it’s in on a pay that is not yours to confirm', () => {
  view()
  expect(screen.queryByRole('button', { name: 'Yes, it’s in' })).toBeNull()
})
