// @vitest-environment jsdom
import { useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { newBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { markWaiting } from '../domain/cardSorting'
import { emptyCardTracker, type CardTransaction } from '../domain/cardTracker'
import { SortPage } from './SortPage'

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear() })
const TODAY = '2026-12-09'
const desktop = () => vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
const pot = (potId: string) => ({ kind: 'pot' as const, potId })
const DEC = 'amex:2026-12-24'
const tx = (id: string, date: string, description: string, amountPence: number, overrides: Partial<CardTransaction> = {}): CardTransaction => ({
  id, cardId: 'amex', date, description, merchant: description, amountPence, kind: amountPence < 0 ? 'refund' : 'purchase', cardSuffix: '41001', statementKey: DEC, personId: 'ada', importedAt: '2026-12-08T10:00:00Z', ...overrides,
})
const byRule = (potId: string, amountPence: number) => ({ sort: { lines: [{ amountPence, destination: pot(potId) }], by: 'rule' as const, ruleId: 'r', at: 'x' } })

/** Ada and Ben, an Amex paid from the Amex pot: two to sort, one waiting on Ada, four placed by a rule. */
function household({ toSort = true } = {}): BudgetDocument {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  document.workflow.setupComplete = true
  document.budget.accounts = [{ id: 'joint', name: 'Joint', provider: 'Monzo', ownerPersonIds: ['ada', 'ben'] }]
  document.budget.pots = [{ id: 'groceries', name: 'Groceries', accountId: 'joint' }, { id: 'going-out', name: 'Going out', accountId: 'joint' }, { id: 'amex-pot', name: 'Amex', accountId: 'joint' }]
  document.card = {
    ...emptyCardTracker(),
    cards: [{ id: 'amex', name: 'Amex', closeDay: 24, dueDaysAfterClose: 25, payFromAccountId: 'joint', cardholders: [{ suffix: '41001', personId: 'ada' }, { suffix: '41009', personId: 'ben' }], setAside: { potId: 'amex-pot', fromCloseDate: '2026-11-24' } }],
    rules: [{ id: 'r', contains: 'GROCER', destination: pot('groceries'), createdAt: 'x' }],
    transactions: [
      tx('g1', '2026-12-07', 'GREEN GROCER', 6240, byRule('groceries', 6240)),
      tx('g2', '2026-12-06', 'GREEN GROCER', 1000, byRule('groceries', 1000)),
      tx('g3', '2026-12-05', 'GREEN GROCER', 2000, byRule('groceries', 2000)),
      tx('g4', '2026-12-04', 'GREEN GROCER', 3000, byRule('groceries', 3000)),
      ...toSort ? [tx('train', '2026-12-07', 'TRAIN TICKETS', 11281), tx('pharmacy', '2026-12-06', 'PHARMACY', 849, { personId: 'ben', cardSuffix: '41009' })] : [],
      tx('cafe', '2026-12-05', 'CORNER CAFE', 4140),
    ],
  }
  return markWaiting(document, 'cafe', { kind: 'person', personId: 'ada' }, undefined, new Date('2026-12-08T09:00:00Z'))
}

let latest: BudgetDocument
function Harness({ initial, onMoves = () => {} }: { initial: BudgetDocument; onMoves?: () => void }) {
  const [document, setDocument] = useState(initial)
  return <SortPage document={document} setDocument={update => setDocument(current => { latest = typeof update === 'function' ? update(current) : update; return latest })} onOpenCardSettings={() => {}} onMoves={onMoves} today={TODAY}/>
}

it('orders To sort, Waiting, Placed for you, then the Moves step', () => {
  render(<Harness initial={household()}/>)
  expect(screen.getAllByRole('heading', { level: 2 }).map(heading => heading.textContent)).toEqual(['To sort · 2', 'Waiting · 1', 'Placed for you · 4', 'Moves'])
})

it('Placed for you shows three, then + N more, and Looks right folds it', () => {
  desktop()
  render(<Harness initial={household()}/>)
  const placed = screen.getByRole('region', { name: 'Placed for you · 4' })
  const rows = () => placed.querySelectorAll('tr[data-transaction]')
  expect(rows()).toHaveLength(3)
  fireEvent.click(within(placed).getByRole('button', { name: '+ 1 more' }))
  expect(rows()).toHaveLength(4)
  fireEvent.click(within(placed).getByRole('button', { name: 'Looks right · 4' }))
  // Folded: the rows are checked and the list is gone. They counted as sorted all along.
  expect(screen.queryByRole('table', { name: 'Placed for you' })).not.toBeInTheDocument()
  expect(latest.card!.transactions.filter(row => row.sort?.by === 'rule').every(row => row.sort!.checkedAt)).toBe(true)
})

it('while rows are left, the Moves step has no button', () => {
  render(<Harness initial={household()}/>)
  const moves = screen.getByRole('region', { name: 'Moves' })
  // The four placed rows already count: £122.40 so far.
  expect(moves).toHaveTextContent('£122.40 to move into the Amex pot so far. Sort the last 2, then move it once.')
  expect(within(moves).queryByRole('button')).not.toBeInTheDocument()
})

it('when To sort is empty it shows Nothing left to sort and Make the moves', () => {
  const onMoves = vi.fn()
  render(<Harness initial={household({ toSort: false })} onMoves={onMoves}/>)
  expect(screen.getByRole('region', { name: 'To sort' })).toHaveTextContent('✓ Nothing left to sort')
  const moves = screen.getByRole('region', { name: 'Moves' })
  expect(moves).toHaveTextContent('£122.40 to move into the Amex pot')
  // Make the moves is the page's only main button.
  expect([...window.document.querySelectorAll('.primary-button')].map(button => button.textContent)).toEqual(['Make the moves'])
  fireEvent.click(within(moves).getByRole('button', { name: 'Make the moves' }))
  expect(onMoves).toHaveBeenCalled()
})

it('a phone row opens the sort sheet, and tapping a pot places it and opens the next row', () => {
  render(<Harness initial={household()}/>)
  const toSort = screen.getByRole('list', { name: 'To sort' })
  fireEvent.click(within(toSort).getByRole('button', { name: /^TRAIN TICKETS/ }))
  const sheet = screen.getByRole('dialog', { name: 'Sort TRAIN TICKETS' })
  // One tap places it, and the next row opens straight away.
  fireEvent.click(within(sheet).getByRole('button', { name: /^Going out/ }))
  expect(screen.getByRole('dialog', { name: 'Sort PHARMACY' })).toBeInTheDocument()
  expect(latest.card!.transactions.find(row => row.id === 'train')!.sort!.lines[0]!.destination).toEqual(pot('going-out'))
})

it('saving a split opens the next row too', () => {
  render(<Harness initial={household()}/>)
  fireEvent.click(within(screen.getByRole('list', { name: 'To sort' })).getByRole('button', { name: /^TRAIN TICKETS/ }))
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Sort TRAIN TICKETS' })).getByRole('button', { name: /^Split across pots/ }))
  const split = screen.getByRole('dialog', { name: 'Split TRAIN TICKETS' })
  fireEvent.click(within(split).getByRole('button', { name: 'Half each' }))
  fireEvent.click(within(split).getByRole('button', { name: 'Save the split' }))
  expect(latest.card!.transactions.find(row => row.id === 'train')!.sort!.lines).toHaveLength(2)
  expect(screen.getByRole('dialog', { name: 'Sort PHARMACY' })).toBeInTheDocument()
})

it('Make the moves passes how many rows this visit sorted, for the toast', () => {
  const onMoves = vi.fn()
  render(<Harness initial={household()} onMoves={onMoves}/>)
  fireEvent.click(within(screen.getByRole('list', { name: 'To sort' })).getByRole('button', { name: /^TRAIN TICKETS/ }))
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Sort TRAIN TICKETS' })).getByRole('button', { name: /^Going out/ }))
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Sort PHARMACY' })).getByRole('button', { name: /^Groceries/ }))
  fireEvent.click(screen.getAllByRole('button', { name: 'Make the moves' })[0]!)
  expect(onMoves).toHaveBeenCalledWith(2)
})

it('has no Sorted by rules list', () => {
  render(<Harness initial={household()}/>)
  expect(screen.queryByText(/sorted by rules?/i)).not.toBeInTheDocument()
})
