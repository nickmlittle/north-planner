// @vitest-environment jsdom
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { newBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { emptyCardTracker, type CardTransaction } from '../domain/cardTracker'
import { openPanel, SpendingOrSort, type SpendingSection } from './Spending.testkit'
import { SpendingScreen } from './SpendingScreen'
import type { SortSection } from '../domain/reviewFlow'
import { setMonth } from '../test/months'

/** Links to a pot or a transaction on Spending, and how fresh its spending is. */

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.history.replaceState(null, '', '/') })

const desktop = () => vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
const TODAY = '2026-11-14'

const tx = (id: string, date: string, description: string, amountPence: number, overrides: Partial<CardTransaction> = {}): CardTransaction => ({
  id, cardId: 'amex', date, description, merchant: description, amountPence, kind: amountPence < 0 ? 'refund' : 'purchase', cardSuffix: '41001', statementKey: 'amex:2026-11-24', personId: 'ada', importedAt: '2026-11-14T10:00:00Z', ...overrides,
})
const to = (destination: { kind: 'pot'; potId: string } | { kind: 'account'; accountId: string }, amountPence: number) => ({ lines: [{ amountPence, destination }], by: 'person' as const, at: 'x' })

function household(): BudgetDocument {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  document.workflow.setupComplete = true
  document.budget.accounts = [{ id: 'joint', name: 'Joint', provider: 'Monzo', ownerPersonIds: ['ada', 'ben'] }]
  document.budget.pots = [{ id: 'groceries', name: 'Groceries', accountId: 'joint' }]
  document.budget.categories = [{ id: 'c', name: 'Food' }]
  setMonth(document.budget, '2026-11', [{ id: 'g', name: 'Groceries', categoryId: 'c', entryAmountPence: 45000, amountPence: 45000, frequency: 'monthly', destination: { kind: 'pot', potId: 'groceries' }, funding: 'equal' }])
  document.card = { ...emptyCardTracker(), cards: [{ id: 'amex', name: 'Amex', closeDay: 24, dueDaysAfterClose: 25, payFromAccountId: 'joint', cardholders: [{ suffix: '41001', personId: 'ada' }] }] }
  document.card.transactions = [
    tx('tesco-1', '2026-11-06', 'TESCO STORES', 13581, { sort: to({ kind: 'pot', potId: 'groceries' }, 13581) }),
    tx('tesco-2', '2026-11-13', 'TESCO STORES', 7276, { sort: to({ kind: 'pot', potId: 'groceries' }, 7276) }),
    tx('amazon', '2026-11-04', 'AMAZON MARKETPLACE', 1889, { sort: to({ kind: 'account', accountId: 'joint' }, 1889) }),
    tx('waiting', '2026-11-12', 'CORNER SHOP', 900),
    tx('paid', '2026-11-14', 'PAYMENT RECEIVED', -50000, { kind: 'payment' }),
  ]
  return document
}

function SpendingHarness({ initial = household(), view = 'transactions', onOpenMonth = () => {}, transactionId = null, step = 'to-sort', onChange }: { initial?: BudgetDocument; view?: SpendingSection; step?: SortSection; onOpenMonth?: (potId: string | null, month?: string) => void; transactionId?: string | null; onChange?: (document: BudgetDocument) => void }) {
  const [document, setDocumentState] = useState(initial)
  const setDocument: typeof setDocumentState = update => setDocumentState(current => { const next = typeof update === 'function' ? update(current) : update; onChange?.(next); return next })
  const [section, setSection] = useState<SpendingSection>(view)
  return <SpendingOrSort step={step} document={document} setDocument={setDocument} view={section} onSort={() => setSection('sort')} onOpenMonth={onOpenMonth} transactionId={transactionId} today={TODAY}/>
}

const month = (value: string, props: Partial<Parameters<typeof SpendingScreen>[0]> = {}) => <SpendingScreen document={household()} setDocument={() => {}} month={value} onMonthChange={() => {}} onOpenPot={() => {}} onSort={() => {}} today={TODAY} {...props}/>

it('says what day it is and how far spending is recorded, whichever month is showing', () => {
  const header = () => window.document.querySelector('.page-header')
  const { rerender } = render(month('2026-11'))
  expect(header()).toHaveTextContent('Saturday 14 NovemberSpending recorded to 14 November')
  rerender(month('2026-10'))
  expect(header()).toHaveTextContent('Saturday 14 NovemberSpending recorded to 14 November')
  expect(screen.getByText('Nothing on Amex in October.')).toBeInTheDocument()
})

describe('arriving at Spending', () => {
  const rows = () => [...window.document.querySelectorAll('.record .txn__name')].map(node => node.textContent)
  it('arrives filtered to the route’s pot, with a chip that clears it there', () => {
    const onOpenPot = vi.fn()
    const { rerender } = render(month('2026-11', { potId: 'groceries', onOpenPot }))
    expect(rows()).toEqual(['TESCO STORES', 'TESCO STORES'])
    expect(screen.getByText('2 transactions · £208.57')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Remove filter: Groceries' }))
    expect(onOpenPot).toHaveBeenCalledWith(null, '2026-11')
    rerender(month('2026-11', { onOpenPot }))
    expect(rows()).toHaveLength(4)
  })

  it.each([['a phone', () => {}], ['desktop', desktop]])('brings a linked transaction into view on %s, focused and marked', (_, width) => {
    width()
    render(<SpendingHarness transactionId="tesco-1"/>)
    const row = screen.getByRole('button', { name: /^TESCO STORES, £135.81/ })
    expect(row).toHaveFocus()
    expect(row.closest('li')).toHaveClass('txn--marked')
    expect(window.document.querySelectorAll('.txn--marked')).toHaveLength(1)
  })
})

it('offers the pot’s transactions in the full panel once a transaction is placed in a pot', () => {
  const onOpenMonth = vi.fn()
  render(<SpendingHarness onOpenMonth={onOpenMonth}/>)
  fireEvent.click(within(openPanel(/^TESCO STORES, £72.76/)).getByRole('button', { name: 'Groceries transactions' }))
  expect(onOpenMonth).toHaveBeenCalledWith('groceries', '2026-11')
})

it('has no link to a pot’s transactions for one still to sort', () => {
  render(<SpendingHarness/>)
  expect(within(openPanel(/^CORNER SHOP/)).queryByRole('button', { name: / transactions$/ })).toBeNull()
})

/** Pace in the pot picker and the impact line. */
describe('Pace where you sort', () => {
  // Groceries is on track on the 14th (£208.57 of £450.00, £210.00 expected). This £60.00 shop tips it £59 ahead.
  const tipping = () => {
    const document = household()
    document.card!.transactions.push(tx('big', '2026-11-14', 'TESCO STORES', 6000))
    return document
  }

  it('shows Left and pace on each pot, and what placing the suggestion would change, on phones', () => {
    render(<SpendingHarness initial={tipping()} view="transactions"/>)
    const dialog = openPanel(/^TESCO STORES, £60\.00/)
    const suggested = within(within(dialog).getByRole('list', { name: 'Suggested pots and accounts' })).getAllByRole('button')
    expect(suggested[0]).toHaveTextContent(/^Groceries · JointSuggested.*£241\.43 left$/)
    expect(within(dialog).getByText('Groceries: On track → £59 ahead · runs out ~24 November')).toHaveClass('sort-impact', 'is-warning')
  })

  it('puts a placing back in To sort with Undo', () => {
    render(<SpendingHarness initial={tipping()} view="transactions"/>)
    fireEvent.click(within(openPanel(/^TESCO STORES, £60\.00/)).getByRole('button', { name: /^Groceries · Joint/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(screen.getByRole('button', { name: /^TESCO STORES, £60\.00/ })).toBeInTheDocument()
    expect(screen.getByText('TESCO STORES is back in To sort')).toBeInTheDocument()
  })

  it('puts a waiting row placed from its sheet back in Waiting with Undo', () => {
    const document = tipping()
    const mark = { on: { kind: 'discuss' as const }, note: 'Ours?', at: '2026-11-14T09:00:00Z' }
    document.card!.transactions.find(row => row.id === 'big')!.waiting = mark
    render(<SpendingHarness initial={document} view="transactions"/>)
    fireEvent.click(within(openPanel(/^TESCO STORES, £60\.00/)).getByRole('button', { name: /^Groceries · Joint/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(screen.getByText('TESCO STORES is back in Waiting')).toBeInTheDocument()
  })
})

/** One tap places it. */
describe('Tap a pot', () => {
  it('tapping the pot it’s in now changes nothing; another pot moves it', () => {
    let saved: BudgetDocument | undefined
    render(<SpendingHarness onChange={next => { saved = next }}/>)
    const dialog = openPanel(/^TESCO STORES, £72\.76/)
    fireEvent.click(within(dialog).getByRole('button', { name: /^Groceries · Joint/ }))
    expect(saved).toBeUndefined()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: /^Joint/ }))
    expect(saved).toBeDefined()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})
