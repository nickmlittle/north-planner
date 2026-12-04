// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { decodeBudgetDocument } from '../domain/budgetDocument'
import { trends } from '../domain/trends'
import { MonthPage } from './MonthPage'
import { signedPounds } from './spendingFormat'
import { Trends } from './Trends'

afterEach(() => { cleanup(); window.localStorage.clear() })

const seed = () => decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
const TODAY = '2026-11-11'
const page = (props: { potId?: string | null; onOpenMonth?: (month: string, pot: string | null) => void; onAllPots?: () => void } = {}) =>
  <Trends document={seed()} today={TODAY} potId={props.potId ?? null} onAllPots={props.onAllPots ?? (() => {})} onOpenMonth={props.onOpenMonth ?? (() => {})} onBack={() => {}}/>

describe('Trends (sections plan §1.4, PR 13)', () => {
  it('stacks each month by pot with a legend, fades the current month, and a bar opens its rows', () => {
    const onOpenMonth = vi.fn()
    render(page({ onOpenMonth }))
    const data = trends(seed(), TODAY, { count: 6 })
    expect(screen.getByRole('heading', { level: 1, name: 'Trends' })).toBeInTheDocument()
    expect(within(screen.getByRole('list', { name: 'Pots' })).getAllByRole('listitem')).toHaveLength(data.series.length)
    const october = screen.getByRole('button', { name: `October 2026: ${signedPounds(data.months[0]!.totalPence)}. Open its rows` })
    const november = screen.getByRole('button', { name: `November 2026, so far: ${signedPounds(data.months[1]!.totalPence)}. Open its rows` })
    expect(november).toHaveClass('is-current')
    expect(october).not.toHaveClass('is-current')
    // The value shows on hover; a click opens the month.
    fireEvent.mouseEnter(october)
    expect(window.document.querySelector('.trends-readout-head')).toHaveTextContent(`October 2026${signedPounds(data.months[0]!.totalPence)}`)
    fireEvent.click(october)
    expect(onOpenMonth).toHaveBeenCalledWith('2026-10', null)
  })

  it('switches to Amex only, and shows the same figures as a table', () => {
    render(page())
    const amex = trends(seed(), TODAY, { scope: 'amex', count: 6 })
    fireEvent.click(screen.getByRole('button', { name: /Amex only/ }))
    const rows = within(screen.getByRole('list', { name: 'Spend by month' })).getAllByRole('button')
    // Newest first.
    expect(rows[0]).toHaveAccessibleName(`November 2026, ${signedPounds(amex.months[1]!.totalPence)}`)
    expect(rows[1]).toHaveAccessibleName(`October 2026, ${signedPounds(amex.months[0]!.totalPence)}`)
  })

  it('opens on one pot from a pot page; its bars open the pot’s page for that month; All pots clears it', () => {
    const onOpenMonth = vi.fn(), onAllPots = vi.fn()
    render(page({ potId: 'groceries', onOpenMonth, onAllPots }))
    expect(screen.getByRole('heading', { level: 1, name: 'Trends · Groceries' })).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Pots' })).toBeNull()
    const groceries = trends(seed(), TODAY, { potId: 'groceries', count: 6 })
    fireEvent.click(screen.getByRole('button', { name: `October 2026: ${signedPounds(groceries.months[0]!.totalPence)}. Open its rows` }))
    expect(onOpenMonth).toHaveBeenCalledWith('2026-10', 'groceries')
    fireEvent.click(screen.getByRole('button', { name: 'Groceries only. Show all pots' }))
    expect(onAllPots).toHaveBeenCalled()
  })
})

describe('the ways into Trends', () => {
  it('Spending’s header has Trends ›, and a pot page’s Months opens Trends on that pot', () => {
    const onOpenTarget = vi.fn()
    const view = render(<MonthPage document={seed()} setDocument={() => {}} month="2026-11" onMonthChange={() => {}} payday={null} onOpenPot={() => {}} onSort={() => {}} onOpenTarget={onOpenTarget} today={TODAY}/>)
    fireEvent.click(screen.getByRole('button', { name: 'Trends' }))
    expect(onOpenTarget).toHaveBeenCalledWith({ view: 'trends' })
    view.unmount()
    render(<MonthPage document={seed()} setDocument={() => {}} month="2026-11" onMonthChange={() => {}} payday={null} potId="groceries" onOpenPot={() => {}} onSort={() => {}} onOpenTarget={onOpenTarget} today={TODAY}/>)
    fireEvent.click(screen.getByRole('button', { name: 'Trends for this pot' }))
    expect(onOpenTarget).toHaveBeenCalledWith({ view: 'trends', pot: 'groceries' })
  })
})
