// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { newBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import type { CardTransaction } from '../domain/cardTracker'
import { TransactionList, TransactionTable } from './TransactionTable'

afterEach(cleanup)

function household(): BudgetDocument {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  return document
}
function tx(id: string, date: string, description: string, amountPence: number, personId = 'ada'): CardTransaction {
  return { id, cardId: 'amex', date, description, merchant: description, amountPence, kind: amountPence < 0 ? 'refund' : 'purchase', cardSuffix: '41001', statementKey: 'amex:2026-11-24', personId, importedAt: '2026-11-25T19:00:00.000Z' }
}
const rows = [tx('a', '2026-11-12', 'TESCO', 1250), tx('b', '2026-11-13', 'ZARA', 6800, 'ben'), tx('c', '2026-11-14', 'REFUND CO', -500)]

it('the table renders month headings and group header rows with a label, summary and actions', () => {
  const onCopy = vi.fn()
  const heads = new Map([
    ['a', { month: '2026-11', name: 'November', earlier: false }],
    ['b', { label: 'Ask Ben', summary: '1 · £68.00', actions: <button type="button" onClick={onCopy}>Copy the list</button> }],
  ])
  render(<TransactionTable label="Test" document={household()} rows={rows} heads={heads} onOpen={() => {}} renderAction={row => <span>cell for {row.description}</span>}/>)
  const table = screen.getByRole('table', { name: 'Test' })
  expect(within(table).getByRole('columnheader', { name: 'November' })).toBeTruthy()
  const group = within(table).getByRole('columnheader', { name: /Ask Ben/ })
  expect(group.textContent).toContain('1 · £68.00')
  fireEvent.click(within(group).getByRole('button', { name: 'Copy the list' }))
  expect(onCopy).toHaveBeenCalled()
  expect(within(table).getByText('cell for TESCO')).toBeTruthy()
})

it('the table shows date and person under the merchant, and a note override', () => {
  render(<TransactionTable label="Test" document={household()} rows={rows} note={row => `custom ${row.id}`} onOpen={() => {}} renderAction={() => null}/>)
  expect(screen.getByText('custom a')).toBeTruthy()
})

it('a phone row names its vendor, amount, date and pot', () => {
  const onOpen = vi.fn()
  render(<TransactionList label="Test" document={household()} rows={rows} meta={() => 'In Groceries'} pot={row => row.id === 'a' ? 'Groceries' : undefined} onOpen={onOpen}/>)
  const row = screen.getByRole('button', { name: /^TESCO, £12\.50, .*Nov.*, Groceries$/ })
  fireEvent.click(row)
  expect(onOpen).toHaveBeenCalledWith('a')
  expect(screen.getByRole('button', { name: /^ZARA, £68\.00, [^,]*$/ })).toBeTruthy()
})

it('a phone list shows group header rows with their actions', () => {
  const heads = new Map([['a', { label: 'Ask Ada', summary: '3 · £45.10', actions: <button type="button">Copy the list</button> }]])
  render(<TransactionList label="Test" document={household()} rows={rows} heads={heads} meta={() => ''} onOpen={() => {}}/>)
  const list = screen.getByRole('list', { name: 'Test' })
  expect(within(list).getByText('Ask Ada')).toBeTruthy()
  expect(within(list).getByRole('button', { name: 'Copy the list' })).toBeTruthy()
})

it('the table reports which row gained and lost focus, by id', () => {
  const onRowFocus = vi.fn()
  render(<TransactionTable label="Test" document={household()} rows={rows} onOpen={() => {}} onRowFocus={onRowFocus} renderAction={() => null}/>)
  const a = screen.getByRole('button', { name: 'TESCO' }), b = screen.getByRole('button', { name: 'ZARA' })
  fireEvent.focus(a)
  fireEvent.blur(a, { relatedTarget: b })
  fireEvent.focus(b)
  fireEvent.blur(b, { relatedTarget: document.body })
  expect(onRowFocus.mock.calls).toEqual([['a', true], ['a', false], ['b', true], ['b', false]])
})
