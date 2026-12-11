// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { decodeBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { cardTracker } from '../domain/cardTracker'
import { movesModel } from '../domain/moves'
import { rememberTransferPerson } from '../state/transferPerson'
import { MovesPage, type MovesDone } from './MovesPage'

afterEach(() => { cleanup(); window.localStorage.clear(); window.history.replaceState(null, '') })

const TODAY = '2026-12-09'
const now = () => new Date(2026, 11, 9, 9, 41)

function baseline(): BudgetDocument {
  const document = decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))
  if (!document) throw new Error('Invalid baseline household fixture')
  return document
}

let latest: BudgetDocument
function Page({ initial = baseline(), onDone = () => {} }: { initial?: BudgetDocument; onDone?: (done?: MovesDone) => void }) {
  const [document, setDocument] = useState(() => (latest = initial))
  return <MovesPage document={document} setDocument={update => setDocument(current => (latest = typeof update === 'function' ? update(current) : update))} onDone={onDone} today={TODAY} now={now}/>
}

it('groups moves by account with each amount as a copy button', () => {
  const writeText = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
  render(<Page/>)
  expect(screen.getByRole('heading', { level: 1, name: 'Move £140.59 into the Amex pot' })).toBeInTheDocument()
  const groups = screen.getAllByRole('region').filter(region => region.classList.contains('moves-account'))
  expect(groups.map(group => within(group).getByRole('heading').textContent)).toEqual(['In Monzo Joint', 'Nationwide Ben · by bank transfer'])
  expect(within(groups[0]!).getAllByRole('listitem').filter(item => item.classList.contains('moves-row')).map(item => item.querySelector('.moves-row-name')!.textContent)).toEqual(['Groceries', 'Bills'])
  expect(within(groups[1]!).getByText('Ben’s Spending')).toBeInTheDocument()
  fireEvent.click(within(groups[0]!).getByRole('button', { name: 'Copy £62.40 for Groceries' }))
  expect(writeText).toHaveBeenCalledWith('62.40')
  vi.unstubAllGlobals()
})

it('Moved ticks them all with Undo, and the toast reads Sorted N · moved £X', () => {
  rememberTransferPerson('ada')
  window.history.replaceState({ northBackTo: 'Sort', northSorted: 4 }, '')
  const onDone = vi.fn()
  const before = baseline()
  render(<Page initial={before} onDone={onDone}/>)
  // Tick one as you go: it says who and when, and stays in view.
  fireEvent.click(screen.getByRole('checkbox', { name: 'Bills' }))
  expect(screen.getByRole('checkbox', { name: 'Bills' })).toBeChecked()
  expect(screen.getByRole('checkbox', { name: 'Bills' }).closest('li')).toHaveTextContent('Ticked 09:41 · Ada')
  fireEvent.click(screen.getByRole('button', { name: 'Moved £140.59' }))
  expect(movesModel(latest, TODAY).accounts.flatMap(account => account.rows).every(row => row.tickId || row.tickedAt)).toBe(true)
  const done = onDone.mock.calls[0]![0] as MovesDone
  expect(done.text).toBe('Sorted 4 · moved £140.59')
  expect(cardTracker(done.undo!(latest)).moves).toHaveLength(cardTracker(before).moves!.length + 1)
})

it('shows Back to moves too', () => {
  const document = baseline()
  const train = cardTracker(document).transactions.find(row => row.description === 'TRAIN TICKETS ONLINE')!
  document.card!.transactions.push({ ...train, id: 'book-back', date: '2026-12-05', description: 'BOOK NOOK refund', merchant: 'BOOK NOOK', amountPence: -3000, kind: 'refund',
    sort: { lines: [{ amountPence: -3000, destination: { kind: 'pot', potId: 'holidays' } }], by: 'person', at: '2026-12-06T10:00:00Z' } })
  render(<Page initial={document}/>)
  expect(screen.getByRole('heading', { level: 1, name: 'Move £110.59 into the Amex pot' })).toBeInTheDocument()
  const back = screen.getByRole('checkbox', { name: 'Back to Holidays' }).closest('li')!
  expect(back).toHaveTextContent('BOOK NOOK refund')
  expect(within(back).getByRole('button', { name: 'Copy £30.00 for Back to Holidays' })).toHaveTextContent('£30.00')
})

it('returns to what opened it', () => {
  window.history.replaceState({ northBackTo: 'Home' }, '')
  const onDone = vi.fn()
  render(<Page onDone={onDone}/>)
  fireEvent.click(screen.getByRole('button', { name: '← Home' }))
  expect(onDone).toHaveBeenCalledWith()
  // Moved from Home: the toast only says what moved.
  fireEvent.click(screen.getByRole('button', { name: 'Moved £140.59' }))
  expect((onDone.mock.calls[1]![0] as MovesDone).text).toBe('Moved £140.59')
})
