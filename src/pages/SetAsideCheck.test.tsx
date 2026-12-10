// @vitest-environment jsdom
import { useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { newBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { emptyCardTracker, type CardTransaction } from '../domain/cardTracker'
import type { BudgetDestination } from '../domain/monthlyBudget'
import { checkPotBalance } from '../domain/potBalances'
import { recordMove } from '../domain/setAside'
import { Spending } from './Spending'
import { AmexPotPage } from './SpendingMonth'

afterEach(cleanup)

const TODAY = '2026-11-15'
const NOV = 'amex:2026-11-24'
const pot = (potId: string): BudgetDestination => ({ kind: 'pot', potId })
const tx = (id: string, date: string, destination: BudgetDestination, amountPence: number, overrides: Partial<CardTransaction> = {}): CardTransaction => ({
  id, cardId: 'amex', date, description: id.toUpperCase(), merchant: id.toUpperCase(), amountPence, kind: 'purchase', cardSuffix: '41001', statementKey: NOV, importedAt: 'x',
  sort: { lines: [{ amountPence, destination }], by: 'person', at: 'x' }, ...overrides,
})

/** The Amex pot is in Monzo Joint; £109.20 of November has moved in (Tesco and Pizza), Fuel hasn't. */
function household(potPence?: number): BudgetDocument {
  let document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'immy', name: 'Immy' }, { id: 'nick', name: 'Nick' }] }
  document.budget.accounts = [{ id: 'joint', name: 'Monzo Joint', provider: 'Monzo', ownerPersonIds: ['immy', 'nick'] }]
  document.budget.pots = [
    { id: 'amex-pot', name: 'Amex', accountId: 'joint', kind: 'credit-card' }, { id: 'groceries', name: 'Groceries', accountId: 'joint' },
    { id: 'eating', name: 'Eating out', accountId: 'joint' }, { id: 'spending', name: 'Spending', accountId: 'joint' },
  ]
  document.card = {
    ...emptyCardTracker(),
    cards: [{ id: 'amex', name: 'Amex', closeDay: 24, dueDaysAfterClose: 25, payFromAccountId: 'joint', cardholders: [], setAside: { potId: 'amex-pot', fromCloseDate: '2026-11-24' } }],
    transactions: [tx('tesco', '2026-11-02', pot('groceries'), 8420), tx('pizza', '2026-11-03', pot('eating'), 2500), tx('fuel', '2026-11-05', pot('groceries'), 6000)],
  }
  document = recordMove(document, 'amex', ['tesco', 'pizza'], new Date('2026-11-10T09:00:00Z'), 'm1')
  return potPence === undefined ? document : checkPotBalance(document, 'amex-pot', potPence, new Date('2026-11-12T09:00:00Z'))
}

function Harness({ initial, onChange = () => {}, today = TODAY, onOpenStatement }: { initial: BudgetDocument; onChange?: (document: BudgetDocument) => void; today?: string; onOpenStatement?: (key: string) => void }) {
  const [document, setDocument] = useState(initial)
  return <AmexPotPage document={document} potId="amex-pot" month="2026-11" today={today} onBack={() => {}} {...onOpenStatement ? { onOpenStatement } : {}}
    setDocument={update => setDocument(current => { const next = typeof update === 'function' ? update(current) : update; onChange(next); return next })}/>
}

const lead = () => screen.getByRole('region', { name: 'In the Amex pot' })
const status = () => lead().querySelector('.pot-check-status')

describe('the Amex pot’s page (C4, K10: checked once, at Pay)', () => {
  it('is worked out from the moves until Pay checks it, and has no check of its own', () => {
    render(<Harness initial={household()}/>)
    expect(lead().querySelector('.pot-lead-value')).toHaveTextContent('£109.20')
    expect(status()).toHaveTextContent('Worked out from the moves · checked against Monzo at Pay')
    // It names the bill it holds money for (D1).
    expect(within(lead()).getByText('All of it is for the November bill so far.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Check/ })).toBeNull()
  })

  it('says Matched once a check after the last move found it right', () => {
    render(<Harness initial={household(10920)}/>)
    expect(status()).toHaveTextContent('Matched Monzo · Thu 12 Nov')
    expect(within(lead()).queryByRole('button')).toBeNull()
  })

  it('shows a gap the last check found, to even up at Pay', () => {
    render(<Harness initial={household(11500)}/>)
    expect(status()).toHaveTextContent('£5.80 extra · checked Thu 12 Nov · evened up at Pay')
    expect(within(lead()).getByText('Extra').nextSibling).toHaveTextContent('£5.80')
    expect(screen.queryByRole('button', { name: /^Moved/ })).toBeNull()
  })
})

describe('settling up from the Amex pot', () => {
  /** Everything on November is moved in and the statement is ready to settle on 30 Nov. */
  const ready = (potPence?: number) => {
    let document = recordMove(household(), 'amex', ['fuel'], new Date('2026-11-11T09:00:00Z'), 'm2')
    document.card!.statements[NOV] = { cardId: 'amex', closeDate: '2026-11-24', settleWithoutFinalAt: '2026-11-26T09:00:00Z' }
    if (potPence !== undefined) document = checkPotBalance(document, 'amex-pot', potPence, new Date('2026-11-27T09:00:00Z'))
    return document
  }
  const settle = (document: BudgetDocument) => {
    const Harness = () => { const [current, setCurrent] = useState(document); return <Spending sortSection="to-sort" document={current} setDocument={setCurrent} view="statements" onSelectView={() => {}} onOpenCardSettings={() => {}} statementKey={NOV} onOpenStatement={() => {}} today="2026-11-30"/> }
    render(<Harness/>)
    return window.document.querySelector<HTMLElement>('.pay-check')!
  }

  it('checks the Amex pot once, at Pay: ✓ Matches, or the gap', () => {
    expect(settle(ready(16920))).toHaveTextContent('✓ Matches · checked Fri 27 Nov')
    cleanup()
    expect(settle(ready(17500))).toHaveTextContent(/£5\.80 more in Monzo · move it to /)
    cleanup()
    expect(settle(ready(16000))).toHaveTextContent(/£9\.20 less in Monzo · top it up from /)
    cleanup()
    expect(within(settle(ready())).getByLabelText('Monzo shows')).toBeInTheDocument()
  })

  it('is the record once Pay is ticked', () => {
    settle(ready(16920))
    fireEvent.click(screen.getByRole('button', { name: 'Paid it' }))
    expect(window.document.querySelector('.pay-check')).toBeNull()
    expect(screen.getByText(/^Paid .* · £169\.20 from the Amex pot$/)).toBeInTheDocument()
  })
})
