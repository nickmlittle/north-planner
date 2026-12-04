// @vitest-environment jsdom
import { useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { newBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { emptyCardTracker, type CardTransaction } from '../domain/cardTracker'
import { closeMonth, setCoverTick } from '../domain/monthStages'
import type { BudgetDestination } from '../domain/monthlyBudget'
import { Home } from './Home'
import { MonthPage } from './MonthPage'

afterEach(cleanup)

const pot = (potId: string): BudgetDestination => ({ kind: 'pot', potId })
let next = 0
const tx = (date: string, destination: BudgetDestination | null, amountPence: number, statementKey = 'amex:2026-10-24'): CardTransaction => ({
  id: `t${next++}`, cardId: 'amex', date, description: 'SHOP', merchant: 'SHOP', amountPence, kind: amountPence < 0 ? 'refund' : 'purchase', cardSuffix: '41001', statementKey, importedAt: 'x',
  ...destination ? { sort: { lines: [{ amountPence, destination }], by: 'person' as const, at: 'x' } } : {},
})
const now = new Date('2026-11-04T09:00:00Z')

/** October: Groceries £8.20 left, Eating out £35.00 over, Car £45.00 left, Bills (carries over) £40.00 gone out, Holidays (Saving) put by. */
function household(): BudgetDocument {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  document.workflow.setupComplete = true
  document.budget.categories = [{ id: 'c', name: 'Spending' }]
  document.budget.accounts = [{ id: 'joint', name: 'Joint', provider: 'Monzo', ownerPersonIds: ['ada', 'ben'] }]
  document.budget.pots = [{ id: 'groceries', name: 'Groceries', accountId: 'joint' }, { id: 'eating', name: 'Eating out', accountId: 'joint' }, { id: 'car', name: 'Car', accountId: 'joint' }, { id: 'bills', name: 'Bills', accountId: 'joint' }, { id: 'holidays', name: 'Holidays', accountId: 'joint' }]
  document.budget.incomeSources = [{ id: 'a', personId: 'ada', name: 'Pay', type: 'employment', baseAmountPence: 300000, changes: {} }, { id: 'b', personId: 'ben', name: 'Pay', type: 'employment', baseAmountPence: 200000, changes: {} }]
  const item = (id: string, potId: string, pence: number) => ({ id, name: id, categoryId: 'c', entryAmountPence: pence, amountPence: pence, frequency: 'monthly' as const, destination: pot(potId), funding: 'proportional' as const })
  const items = [item('g', 'groceries', 52000), item('e', 'eating', 15000), item('c', 'car', 8000), item('b', 'bills', 15000), item('h', 'holidays', 20000)]
  document.budget.snapshots['2026-09'] = { items }
  document.budget.snapshots['2026-10'] = { items }
  document.card = {
    ...emptyCardTracker(),
    cards: [{ id: 'amex', name: 'Amex', closeDay: 24, dueDaysAfterClose: 25, payFromAccountId: 'joint', cardholders: [] }],
    pots: { bills: { kind: 'carries-over', carriesOver: true }, holidays: { kind: 'saving' } },
    transactions: [tx('2026-09-06', pot('groceries'), 47000, 'amex:2026-09-24'), tx('2026-09-15', pot('eating'), 12000, 'amex:2026-09-24'),
      tx('2026-10-05', pot('groceries'), 51180), tx('2026-10-10', pot('eating'), 18500), tx('2026-10-12', pot('car'), 3500), tx('2026-10-28', pot('bills'), 4000, 'amex:2026-11-24')],
    imports: [{ at: '2026-11-04T08:00:00.000Z', cardId: 'amex', fileName: 'a.xlsx', statementKey: 'amex:2026-11-24', rows: 1, added: 1, skipped: 0, sortedByRules: 0, latestDate: '2026-10-28', matchesSummary: true }],
  }
  return document
}
const closed = (document = household()) => closeMonth(document, '2026-10', '2026-11-04', now)

function LiveHome({ initial, today, onOpen = vi.fn() }: { initial: BudgetDocument; today: string; onOpen?: (target: unknown) => void }) {
  const [document, setDocument] = useState(initial)
  return <Home document={document} setDocument={setDocument} month={today.slice(0, 7)} today={today} onOpen={onOpen}/>
}
function LiveMonth({ initial, today }: { initial: BudgetDocument; today: string }) {
  const [document, setDocument] = useState(initial)
  return <MonthPage document={document} setDocument={setDocument} month="2026-10" onMonthChange={() => {}} payday={null} onOpenPot={() => {}} onSort={() => {}} today={today}/>
}

it('links from Home’s Spending to how the closed month went for 7 days after Close (audit 9, D6)', () => {
  const onOpen = vi.fn()
  render(<LiveHome initial={closed()} today="2026-11-04" onOpen={onOpen}/>)
  // The summary no longer leads Home.
  expect(screen.queryByRole('region', { name: 'How did October go?' })).not.toBeInTheDocument()
  const spending = screen.getByRole('region', { name: 'Spending · November' })
  fireEvent.click(within(spending).getByRole('button', { name: 'How October went' }))
  expect(onOpen).toHaveBeenLastCalledWith({ view: 'spending', month: '2026-10', summary: true })
  cleanup()
  render(<LiveHome initial={closed()} today="2026-11-11"/>)
  expect(screen.getByRole('button', { name: 'How October went' })).toBeInTheDocument()
  cleanup()
  render(<LiveHome initial={closed()} today="2026-11-12"/>)
  expect(screen.queryByRole('button', { name: 'How October went' })).not.toBeInTheDocument()
  cleanup()
  render(<LiveHome initial={household()} today="2026-11-04"/>)
  expect(screen.queryByRole('button', { name: 'How October went' })).not.toBeInTheDocument()
})

it('Spending › October leads with How October went, then how each pot ended, What happened and the ledger (§1.4)', () => {
  const onOpenPot = vi.fn()
  function Month() { const [document, setDocument] = useState(closed()); return <MonthPage document={document} setDocument={setDocument} month="2026-10" onMonthChange={() => {}} payday={null} onOpenPot={onOpenPot} onSort={() => {}} onOpenTarget={() => {}} today="2026-11-04"/> }
  render(<Month/>)
  expect(screen.getByRole('region', { name: 'How October went' })).toHaveTextContent('Eating out £35.00 over, covered from Joint. Car £45.00 left, stayed in Car. Groceries £8.20 left, stayed in Groceries. Closed Wed 4 Nov.')
  // How each pot ended, from October's figures: Bills went out, Holidays got its money in October.
  expect(screen.getByRole('button', { name: 'Eating out: £185.00 of £150.00 · £35.00 over' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Bills: £40.00 of £150.00 went out' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Holidays: +£200.00 in October' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: /^Groceries: / }))
  expect(onOpenPot).toHaveBeenLastCalledWith('groceries', '2026-10')
  const happened = screen.getByRole('region', { name: 'What happened' })
  expect(happened).toHaveTextContent('Eating out · £35.00 coveredfrom Joint · not moved yet')
  expect(happened).toHaveTextContent('Car · £45.00 leftstayed in Car')
  expect(happened).toHaveTextContent('Payday0 of 7 sentOctober bill · £731.80due Wed 18 NovNovember bill so far · £40.00closes Tue 24 Nov')
  expect(screen.getByRole('region', { name: 'October’s transactions' })).toBeInTheDocument()
  // No Start, no live Amex and no checks.
  expect(screen.queryByRole('button', { name: /Check pots/ })).not.toBeInTheDocument()
})

it('the cover reads moved on Spending › October once it is ticked in Close', () => {
  const ticked = setCoverTick(closed(), '2026-10', 'eating', 3500, now)
  render(<LiveMonth initial={ticked} today="2026-11-04"/>)
  expect(screen.getByRole('region', { name: 'What happened' })).toHaveTextContent('from Joint · moved')
})
