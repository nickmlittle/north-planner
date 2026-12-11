// @vitest-environment jsdom
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { newBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { markWaiting } from '../domain/cardSorting'
import { SETTLE_PAY_KEY, settleWithoutFinal } from '../domain/cardStatements'
import { emptyCardTracker, type CardTransaction } from '../domain/cardTracker'
import type { BudgetDestination } from '../domain/monthlyBudget'
import { recordMove } from '../domain/setAside'
import { Spending } from './Spending'

// Pay is ticked at the real time: it's Fri 18 Dec.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-18T12:00:00Z'))
})
afterEach(() => { cleanup(); vi.useRealTimers() })

const NOV = 'amex:2026-11-24', DEC = 'amex:2026-12-24', OCT = 'amex:2026-10-24'
const pot = (potId: string): BudgetDestination => ({ kind: 'pot', potId })
const tx = (id: string, date: string, amountPence: number, destination: BudgetDestination | null, overrides: Partial<CardTransaction> = {}): CardTransaction => ({
  id, cardId: 'amex', date, description: id.toUpperCase(), merchant: id.toUpperCase(), amountPence, kind: 'purchase', cardSuffix: '41001', personId: 'ada', statementKey: NOV, importedAt: 'x',
  ...destination ? { sort: { lines: [{ amountPence, destination }], by: 'person' as const, at: 'x' } } : {}, ...overrides,
})

/**
 * §3 example 4 (Ada and Ben, example figures). November's bill is £1,250.00: Tesco £1,160.00 moved in, Ada's question
 * £36.00 and a return of £54.00 on its way. December so far: £412.30, moved in. October settles once (before the pot).
 */
function household(decemberPence = 41230): BudgetDocument {
  let document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  document.budget.accounts = [{ id: 'joint', name: 'Monzo Joint', provider: 'Monzo', ownerPersonIds: ['ada', 'ben'] }]
  document.budget.pots = [{ id: 'amex-pot', name: 'Amex', accountId: 'joint', kind: 'credit-card' }, { id: 'groceries', name: 'Groceries', accountId: 'joint' }, { id: 'going-out', name: 'Going out', accountId: 'joint' }]
  document.card = {
    ...emptyCardTracker(),
    cards: [{ id: 'amex', name: 'Amex', closeDay: 24, dueDaysAfterClose: 25, payFromAccountId: 'joint', cardholders: [{ suffix: '41001', personId: 'ada' }, { suffix: '41009', personId: 'ben' }], setAside: { potId: 'amex-pot', fromCloseDate: '2026-11-24' } }],
    transactions: [
      tx('tesco', '2026-11-03', 116000, pot('groceries')), tx('question', '2026-11-12', 3600, null),
      tx('shoes', '2026-11-14', 5400, null, { sort: { lines: [{ amountPence: 5400, destination: pot('going-out'), expectingBack: true }], by: 'person', at: 'x' } }),
      tx('sainsburys', '2026-12-02', decemberPence, pot('groceries'), { statementKey: DEC }), tx('oct', '2026-10-10', 1500, null, { statementKey: OCT }),
    ],
  }
  document = recordMove(document, 'amex', ['tesco', 'sainsburys'], new Date('2026-12-10T09:00:00Z'), 'm1')
  document = markWaiting(document, 'question', { kind: 'person', personId: 'ada' }, 'Which jumper?', new Date('2026-11-21T09:00:00Z'))
  return settleWithoutFinal(document, NOV, new Date('2026-11-30T09:00:00Z'))
}

let latest: BudgetDocument
function open(document: BudgetDocument, statementKey = NOV) {
  latest = document
  const Harness = () => {
    const [current, setCurrent] = useState(document)
    return <Spending document={current} setDocument={update => setCurrent(value => { latest = typeof update === 'function' ? update(value) : update; return latest })} view="statements" onSelectView={() => {}} onSort={() => {}} onOpenCardSettings={() => {}} statementKey={statementKey} onOpenStatement={() => {}} today="2026-12-18"/>
  }
  render(<Harness/>)
}
const bill = () => document.querySelector<HTMLElement>('.pay-bill')!
const check = (text: string) => {
  fireEvent.change(screen.getByLabelText('Monzo shows'), { target: { value: text } })
  fireEvent.click(screen.getByRole('button', { name: 'Check' }))
}

describe('Pay with the Amex pot as the float (§1.3)', () => {
  it('shows the bill page in five parts: the answer, the sum, the check, Pay, and what Pay leaves', () => {
    open(household())
    const parts = [...bill().children].map(child => child.className.split(' ')[0])
    expect(parts.slice(0, 5)).toEqual(['pay-answer', 'pay-sum', 'pay-check', 'pay-step', 'pay-leaves'])
    expect(screen.getByText('Covered · £90.00 floated by the Amex pot')).toBeInTheDocument()
    const sum = screen.getByRole('list', { name: 'What it floats' })
    expect(within(sum).getAllByRole('listitem').map(row => row.textContent)).toEqual(['Ada’s question£36.00', 'A return on its way£54.00'])
    expect(document.querySelector('.pay-sum')).toHaveTextContent('In the Amex pot£1,160.00The Amex pot floats£90.00')
    expect(document.querySelector('.pay-sum .is-total')).toHaveTextContent('The November bill£1,250.00')
    expect(screen.getByText('North expects £1,572.30: £1,160.00 for November + £412.30 for December so far.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Copy £1,250.00' })).toBeInTheDocument()
    expect(screen.getByText('After Pay, the Amex pot holds £322.30 for December: £90.00 under December’s £412.30 until Ada answers and the refund lands.')).toBeInTheDocument()
    // The old buffer cover and its source picker are gone.
    expect(screen.queryByRole('combobox', { name: 'Cover the waiting from' })).toBeNull()
  })

  it('the month’s one Amex pot check: ✓ Matches, or the gap with what to do', () => {
    open(household())
    check('1572.30')
    expect(screen.getByText('✓ Matches · checked Fri 18 Dec')).toBeInTheDocument()
    cleanup()
    open(household())
    check('1580.00')
    expect(screen.getByText('£7.70 more in Monzo · move it to Monzo Joint')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Moved £7.70' }))
    expect(latest.card!.gapMoves).toEqual([expect.objectContaining({ pence: 770 })])
  })

  it('Paid it records the whole bill from the pot, then the page is the record', () => {
    open(household())
    fireEvent.click(screen.getByRole('button', { name: 'Paid it' }))
    expect(latest.card!.statements[NOV]!.ticks![SETTLE_PAY_KEY]).toMatchObject({ amountPence: 125000 })
    expect(latest.card!.fronts).toBeUndefined()
    expect(screen.getByText('Paid Fri 18 Dec · £1,250.00 from the Amex pot · £90.00 floated')).toBeInTheDocument()
    expect(screen.getByText('£90.00 still floated: Ada’s question, a return on its way. It moves into the Amex pot once Ada answers and the refund lands.')).toBeInTheDocument()
    expect(screen.queryByText(/pay the buffer back/i)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Untick Paid' }))
    expect(latest.card!.statements[NOV]!.ticks?.[SETTLE_PAY_KEY]).toBeUndefined()
    expect(screen.getByRole('button', { name: 'Paid it' })).toBeInTheDocument()
  })

  it('short when the pot can’t float it and the buffer isn’t checked: Moved tops it up for the bill', () => {
    open(household(3000))
    expect(screen.getByText('£60.00 short · move it into the Amex pot first')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Moved £60.00' }))
    expect(latest.card!.gapMoves).toEqual([expect.objectContaining({ pence: -6000, id: expect.stringMatching(/^float:amex:2026-11-24:/) })])
    expect(screen.getByText('Covered · £30.00 floated by the Amex pot')).toBeInTheDocument()
  })

  it('anything still to move comes first', () => {
    const document = household()
    document.card!.transactions.push(tx('boots', '2026-11-20', 1250, pot('groceries')))
    open(document)
    expect(screen.getByText('£12.50 to move first')).toBeInTheDocument()
    fireEvent.click(within(bill()).getByRole('button', { name: 'Move it' }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })
})

describe('what’s waiting on a bill', () => {
  it('lists it, goes through a group from there, and says the pot floats it', () => {
    open(household())
    const list = screen.getByRole('list', { name: 'Waiting on this bill' })
    expect(within(list).getAllByRole('listitem').map(row => row.textContent)).toEqual(['Ask Ada · 1£36.00Go through themGo through'])
    expect(screen.getByText('The Amex pot floats them at Pay. Sorted first, they move in as usual and it floats less.')).toBeInTheDocument()
    expect(screen.getByRole('list', { name: 'Expecting back' }).closest('section')).toHaveTextContent('If you pay first, the Amex pot floats it until the refund lands.')
    fireEvent.click(within(list).getByRole('button', { name: 'Go through them: Ask Ada' }))
    expect(screen.getByRole('dialog', { name: 'Go through with Ada' })).toBeInTheDocument()
  })

  it('a statement that settles once still waits for every row to be sorted (WP3)', () => {
    open(markWaiting(settleWithoutFinal(household(), OCT, new Date('2026-11-30T09:00:00Z')), 'oct', { kind: 'discuss' }, undefined, new Date('2026-11-21T09:00:00Z')), OCT)
    expect(screen.getByRole('heading', { name: 'Before you can settle up' })).toBeInTheDocument()
    expect(screen.getByText('The October bill settles once, so sort them before you settle up.')).toBeInTheDocument()
  })
})
