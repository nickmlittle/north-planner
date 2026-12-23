// @vitest-environment jsdom
// A linked spending pot that holds less than its budget has left: on Home, on Spending and in its panel.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { potDetail } from '../domain/potDetail'
import { holding, household, MONTH, TODAY } from '../domain/potLeft.testkit'
import { Home } from './Home'
import { PotSheet } from './PotSheet'
import { SpendingTrend } from './SpendingTrend'

/** £400 planned, £150 spent and £80 of that still to move. */
const LOWERED = 18000, EMPTY = 8000, SHORT = 5000

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(`${TODAY}T09:41:00`)) })
afterEach(() => { cleanup(); vi.useRealTimers(); window.localStorage.clear() })
const noop = () => {}

describe('potDetail', () => {
  it.each([[LOWERED, 10000], [EMPTY, 0], [SHORT, -3000]])('adds up to the headline, holding %s', (pence, shown) => {
    const detail = potDetail(holding(pence), 'groceries', TODAY)!
    expect(detail.sum.map(part => part.label)).toEqual(['Planned this month', 'Spent', 'Not in the pot'])
    expect(detail.sum.reduce((total, part) => total + part.pence, 0)).toBe(shown)
  })
  it('has no such part for a pot that holds enough, or isn’t linked', () => {
    for (const document of [holding(40000), household()]) expect(potDetail(document, 'groceries', TODAY)!.sum.map(part => part.label)).toEqual(['Planned this month', 'Spent'])
  })
})

describe('Home', () => {
  const open = (document: BudgetDocument) => render(<Home document={document} setDocument={noop} today={TODAY} onOpen={noop}/>)
  const entry = () => screen.getByRole('button', { name: /^Open Groceries/ })
  const section = () => screen.getByRole('region', { name: 'Household' })

  it('has what the pot holds, less what it owes, over what’s planned', () => {
    open(holding(LOWERED))
    expect(entry()).toHaveTextContent('Groceries£100.00 leftof £400 · about £4 a day')
    expect(section()).not.toHaveTextContent('Groceries is')
  })
  it('says there’s nothing left to spend, and is still on track', () => {
    open(holding(EMPTY))
    expect(entry()).toHaveTextContent('Groceries£0.00 leftof £400 · nothing left to spend')
    expect(section()).not.toHaveTextContent('Groceries is')
  })
  it('needs attention when it’s short, first in the list, with nothing to do about it', () => {
    open(holding(SHORT))
    expect(entry()).toHaveTextContent('Groceries£30.00 shortMore has been spent than it holds')
    expect(entry()).toHaveClass('tracker--status')
    expect(section()).toHaveTextContent('Needs attention')
    expect(within(section()).getAllByRole('button', { name: /^Open / })[0]).toBe(entry())
    expect(screen.getByRole('region', { name: 'Next' })).not.toHaveTextContent('Groceries')
    expect(screen.queryByText(/Find £/)).not.toBeInTheDocument()
    fireEvent.click(within(section()).getByRole('button', { name: /Needs attention/ }))
    expect(screen.getByText('Groceries is £30 short.')).toBeInTheDocument()
  })
})

describe('the pot’s panel', () => {
  const open = (document: BudgetDocument) => render(<PotSheet document={document} setDocument={noop} potId="groceries" month={MONTH} today={TODAY} onClose={noop} onTransactions={noop} onToast={noop} note="About £20 a week keeps it on plan"/>)
  const sum = () => within(screen.getByRole('list', { name: 'How this adds up' })).getAllByRole('listitem').map(row => row.textContent)

  it('says why it’s less, and the sum reaches the figure', () => {
    open(holding(LOWERED))
    expect(screen.getByText('£100.00 left')).toBeInTheDocument()
    expect(screen.getByText('£250.00 of the budget is left, but the pot has £180.00, with £80.00 to move to the Amex pot.')).toBeInTheDocument()
    expect(sum()).toEqual(['Planned this month£400.00', 'Spent−£150.00', 'Not in the pot−£150.00'])
    expect(screen.getByRole('button', { name: /Not moved yet/ })).toHaveTextContent('£80.00')
    expect(screen.getByText(/than an even pace/)).toBeInTheDocument()
  })
  it.each([[EMPTY, '£0.00 left', '−£250.00'], [SHORT, '£30.00 short', '−£280.00']])('says nothing of where it’s heading, holding %s', (pence, figure, gap) => {
    open(holding(pence))
    expect(screen.getByText(figure)).toBeInTheDocument()
    expect(sum().at(-1)).toBe(`Not in the pot${gap}`)
    expect(screen.queryByText(/even pace|Heading for|keeps it on plan/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Find/ })).not.toBeInTheDocument()
  })
})

describe('Spending', () => {
  const open = (document: BudgetDocument, month = MONTH) => render(<SpendingTrend document={document} setDocument={noop} month={month} onMonthChange={noop} onOpenPot={noop} onOpenRecord={noop} onSort={noop} today={TODAY}/>)
  const entry = () => screen.getByRole('button', { name: /^Groceries, £150.00 of £400/ })

  it('says the pot has nothing left, and is on track', () => {
    open(holding(EMPTY))
    expect(entry()).toHaveTextContent('Nothing left to spend')
    expect(screen.queryByText(/Needs attention/)).not.toBeInTheDocument()
  })
  it('says how short it is, and needs attention', () => {
    open(holding(SHORT))
    expect(entry()).toHaveTextContent('£30.00 short')
    expect(screen.getByRole('region', { name: 'Household' })).toHaveTextContent('Needs attention')
    expect(screen.getByRole('region', { name: 'Household' })).toHaveTextContent('Groceries is £30.00 short.')
  })
  it('says neither of another month, or of a pot that isn’t linked', () => {
    open(household())
    expect(screen.queryByText(/short|Nothing left/)).not.toBeInTheDocument()
  })
})
