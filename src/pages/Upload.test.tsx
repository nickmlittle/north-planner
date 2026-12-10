// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { importAmexExport, readAmexExport } from '../domain/amexImport'
import { decodeBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { UploadSheet } from './UploadSheet'
import { fileFromDrop } from './uploadFiles'
import { Home } from './Home'
import { monthHeads } from './spendingFormat'
import { Spending } from './Spending'

afterEach(cleanup)

const seed = () => decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
const sample = () => new Uint8Array(readFileSync(resolve(process.cwd(), 'docs/fixtures/amex-export-sample.xlsx')))
const NOW = new Date('2026-11-12T09:00:00Z')

function Sheet({ initial, now = () => NOW, onSort = () => {} }: { initial: BudgetDocument; now?: () => Date; onSort?: () => void }) {
  const [document, setDocument] = useState(initial)
  return <UploadSheet document={document} setDocument={setDocument} onClose={() => {}} onSort={onSort} now={now}/>
}

it('is titled Upload and leads to Sort', async () => {
  render(<Sheet initial={seed()}/> )
  const sampleFile = new File([sample()], 'activity.xlsx')
  fireEvent.change(screen.getByLabelText('Choose the Excel file'), { target: { files: [sampleFile] } })
  const parsed = await readAmexExport(sample())
  const expected = importAmexExport(seed(), seed().card!.cards[0]!.id, parsed, 'activity.xlsx', NOW).result
  const dialog = screen.getByRole('dialog', { name: 'Upload' })
  await waitFor(() => expect(dialog.querySelector('.sheet-footer')).toBeInTheDocument())
  expect(within(dialog).getByText(`${expected.added} new transactions`)).toBeInTheDocument()
  expect(within(dialog).getByText(/November bill so far · up to .* · activity\.xlsx/)).toBeInTheDocument()
  expect(within(dialog).getByText(`${expected.sortedByRules} placed for you · ${expected.toSort} to sort`)).toBeInTheDocument()
  await waitFor(() => expect(within(dialog.querySelector('.sheet-footer')!).getByRole('button', { name: `Sort ${expected.toSort} ${expected.toSort === 1 ? 'transaction' : 'transactions'}` })).toBeInTheDocument())
})

it('gets an Amex file from a drop event', () => {
  const file = new File(['file'], 'activity.xlsx')
  const event = { dataTransfer: { files: [file] } } as unknown as DragEvent
  expect(fileFromDrop(event)).toBe(file)
  expect(fileFromDrop({ dataTransfer: { files: [] } } as unknown as DragEvent)).toBeNull()
})

it('keeps the Upload result focused on the bill-to-date, counts and Amex summary', async () => {
  render(<Sheet initial={seed()} now={() => new Date('2026-11-27T09:00:00Z')}/> )
  fireEvent.change(screen.getByLabelText('Choose the Excel file'), { target: { files: [new File([sample()], 'activity.xlsx')] } })
  const dialog = screen.getByRole('dialog', { name: 'Upload' })
  await waitFor(() => expect(dialog.querySelector('.bring-in-file-name')).toHaveTextContent('activity.xlsx'))
  expect(within(dialog).getByText('15 new transactions')).toBeInTheDocument()
  expect(within(dialog).getByText(/13 placed for you · 1 to sort/)).toBeInTheDocument()
  expect(dialog.querySelector('.bring-in-file-name')).toHaveTextContent(/November bill so far · up to .* · activity\.xlsx/)
  expect(within(dialog).getByText(/match Amex’s summary/)).toBeInTheDocument()
  expect(within(dialog).queryByText('Sorted to')).not.toBeInTheDocument()
  expect(within(dialog).queryByText('Earlier months')).not.toBeInTheDocument()
  expect(within(dialog).queryByText('Bills gone out')).not.toBeInTheDocument()
  expect(within(dialog).queryByText(/final export/)).not.toBeInTheDocument()
})

it('offers Check placed when the import has no rows left to sort', async () => {
  const start = seed()
  const parsed = await readAmexExport(sample())
  start.card!.rules = parsed.rows.map((row, index) => ({ id: `rule-${index}`, contains: row.rawDescription, destination: { kind: 'pot' as const, potId: 'groceries' }, createdAt: 'x' }))
  const onSort = vi.fn()
  render(<Sheet initial={start} onSort={onSort}/> )
  fireEvent.change(screen.getByLabelText('Choose the Excel file'), { target: { files: [new File([sample()], 'activity.xlsx')] } })
  const dialog = screen.getByRole('dialog', { name: 'Upload' })
  const action = await within(dialog).findByRole('button', { name: /^Check \d+ placed$/ })
  fireEvent.click(action)
  expect(onSort).toHaveBeenCalledOnce()
})

it('Home asks to review what a bring-in brought, from its first step (audit 9: Just brought in is retired)', async () => {
  const parsed = await readAmexExport(sample())
  const document = importAmexExport(seed(), seed().card!.cards[0]!.id, parsed, 'activity.xlsx', NOW).document
  const onOpen = vi.fn()
  render(<Home document={document} setDocument={vi.fn()} month="2026-11" today="2026-11-12" onOpen={onOpen}/>)
  expect(screen.queryByRole('region', { name: 'Just brought in' })).not.toBeInTheDocument()
  // The review lands on its first step with work: here the refunds it brought.
  const row = within(screen.getByRole('list', { name: 'Things to do' })).getByText('Check 2 refunds').closest('li')!
  expect(row).toHaveTextContent(/to sort/)
  fireEvent.click(within(row).getByRole('button'))
  expect(onOpen).toHaveBeenCalledWith({ view: 'review', step: 'sort' })
})

it('To sort lists earlier-month rows under their own month, only when there is more than one', async () => {
  const parsed = await readAmexExport(sample())
  // No history and no rules, so nothing is placed for you and October's rows are left to sort.
  const start = seed()
  start.card!.transactions = []
  start.card!.rules = []
  const document = importAmexExport(start, start.card!.cards[0]!.id, parsed, 'activity.xlsx', NOW).document
  render(<Spending sortSection="to-sort" document={document} setDocument={vi.fn()} view="sort" onSelectView={() => {}} onOpenCardSettings={() => {}} onOpenMonth={() => {}} today="2026-11-12"/>)
  const list = screen.getByRole('list', { name: 'To sort' })
  const heads = [...list.querySelectorAll('.spending-month-head')].map(node => node.textContent)
  expect(heads).toEqual(['November', 'October · earlier month'])
})

it('monthHeads: no headings for one month; a heading where each month starts', () => {
  const rows = [{ id: 'a', date: '2026-11-10' }, { id: 'b', date: '2026-11-02' }, { id: 'c', date: '2026-10-28' }]
  expect(monthHeads(rows.slice(0, 2), '2026-11-12').size).toBe(0)
  expect([...monthHeads(rows, '2026-11-12')]).toEqual([['a', { month: '2026-11', name: 'November', earlier: false }], ['c', { month: '2026-10', name: 'October', earlier: true }]])
})
