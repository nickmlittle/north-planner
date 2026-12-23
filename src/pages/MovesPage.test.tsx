// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { decodeBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { cardTracker } from '../domain/cardTracker'
import { ledgerMovedOf } from './transactionFilters'
import { dismissMove, movesModel } from '../domain/moves'
import { sortTransaction } from '../domain/cardSorting'
import { SETTLE_PAY_KEY, setSettleTick } from '../domain/cardStatements'
import { rememberTransferPerson } from '../state/transferPerson'
import { SharedEditingContext } from '../state/sharedEditing'
import { sharedAs } from './shared.testkit'
import { MovesPage, type MovesDone } from './MovesPage'

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); window.history.replaceState(null, '') })

const TODAY = '2026-12-09'
const now = () => new Date(2026, 11, 9, 9, 41)

function baseline(): BudgetDocument {
  const document = decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))
  if (!document) throw new Error('Invalid baseline household fixture')
  return document
}

let latest: BudgetDocument
function Page({ initial = baseline(), onDone = () => {} }: { initial?: BudgetDocument; onDone?: (done: MovesDone) => void }) {
  const [document, setDocument] = useState(() => (latest = initial))
  return <MovesPage document={document} setDocument={update => setDocument(current => (latest = typeof update === 'function' ? update(current) : update))} onDone={onDone} today={TODAY} now={now}/>
}

const stubClipboard = (writeText = vi.fn().mockResolvedValue(undefined)) => { vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } }); return writeText }
const group = (name: string) => within(screen.getByRole('group', { name }))
/** A step, by its text. */
const step = (text: string) => screen.getByText(text).closest('li')!
const sentIt = (text: string) => within(step(text)).getByRole('button', { name: 'Sent it' })

it('groups the moves by the account they leave, the Amex pot’s own first', () => {
  render(<Page/>)
  expect(screen.getByRole('heading', { level: 1, name: 'Moves' })).toBeInTheDocument()
  expect(screen.getByText('Move £140.59 into the Amex pot')).toBeInTheDocument()
  expect(screen.getByText('What 3 Amex rows took from your pots')).toBeInTheDocument()
  expect(screen.getAllByRole('group').map(each => within(each).getByRole('heading').textContent)).toEqual(['Monzo Joint', 'Nationwide Ben'])
  expect(group('Monzo Joint').getAllByRole('listitem').map(item => item.querySelector('.step__text')!.textContent)).toEqual(['£62.40 from Groceries', '£19.99 from Bills'])
  expect(group('Monzo Joint').getByText('Same account as the Amex pot')).toBeInTheDocument()
  expect(group('Nationwide Ben').getByText('By bank transfer to Monzo Joint')).toBeInTheDocument()
  // A step's only row is named; Sent it is described by its step.
  expect(step('£58.20 from Spending')).toHaveTextContent('FUEL STOP 118 READING')
  expect(sentIt('£58.20 from Spending')).toHaveAccessibleDescription('£58.20 from Spending')
})

it('copies a step’s bare figure and says whether it worked beside it', async () => {
  const writeText = stubClipboard()
  render(<Page/>)
  fireEvent.click(screen.getByRole('button', { name: 'Copy £62.40' }))
  expect(writeText).toHaveBeenCalledWith('62.40')
  await waitFor(() => expect(step('£62.40 from Groceries')).toHaveTextContent('Copied'))
  expect(screen.getByRole('status')).toHaveTextContent('£62.40 copied')
  writeText.mockRejectedValueOnce(new Error('denied'))
  fireEvent.click(screen.getByRole('button', { name: 'Copy £19.99' }))
  await waitFor(() => expect(step('£19.99 from Bills')).toHaveTextContent('Couldn’t copy'))
  expect(screen.getByRole('status')).toHaveTextContent('Couldn’t copy £19.99. Type 19.99 in your banking app.')
  // Only the last copy shows.
  expect(step('£62.40 from Groceries')).not.toHaveTextContent('Copied')
})

it('Sent it ticks a step in place and Undo puts it back, with focus on the button in its place', () => {
  rememberTransferPerson('ada')
  const before = baseline()
  render(<Page initial={before}/>)
  fireEvent.click(sentIt('£19.99 from Bills'))
  const undo = within(step('£19.99 from Bills')).getByRole('button', { name: 'Undo' })
  expect(undo).toHaveFocus()
  expect(step('£19.99 from Bills')).toHaveTextContent('Done')
  expect(screen.getByRole('status')).toHaveTextContent('£19.99 from Bills: done')
  expect(cardTracker(latest).moves!.at(-1)).toMatchObject({ by: 'ada', at: now().toISOString() })
  // The amount is this round's, ticked steps included.
  expect(screen.getByText('Move £140.59 into the Amex pot')).toBeInTheDocument()
  fireEvent.click(undo)
  expect(sentIt('£19.99 from Bills')).toHaveFocus()
  expect(screen.getByRole('status')).toHaveTextContent('£19.99 from Bills: back to do. No money was moved.')
  expect(latest).toEqual(before)
})

it('follows the signed-in adult over a different device choice: their pots are Yours and they record the tick', () => {
  rememberTransferPerson('ada')
  // The Pots panel shows this month's spending, so the rows the moves cover are dated into December.
  const document = baseline()
  const moving = new Set(movesModel(document, TODAY).accounts.flatMap(account => account.rows).flatMap(row => row.items.map(item => item.transaction.id)))
  document.card!.transactions = document.card!.transactions.map(row => moving.has(row.id) ? { ...row, date: '2026-12-03' } : row)
  render(<SharedEditingContext.Provider value={sharedAs('ben')}><Page initial={document}/></SharedEditingContext.Provider>)
  expect(within(screen.getByRole('list', { name: 'Pots, Yours' })).getByRole('button', { name: /^Open Spending/ })).toBeInTheDocument()
  fireEvent.click(sentIt('£58.20 from Spending'))
  expect(cardTracker(latest).moves!.at(-1)).toMatchObject({ by: 'ben' })
})

it('says who made a step someone else ticked', () => {
  rememberTransferPerson('ben')
  const { unmount } = render(<Page/>)
  fireEvent.click(sentIt('£19.99 from Bills'))
  unmount()
  rememberTransferPerson('ada')
  render(<Page initial={latest}/>)
  expect(step('£19.99 from Bills')).toHaveTextContent('Made by Ben')
})

it('sends the rest together with Undo, and the toast reads Sorted N · moved £X', () => {
  window.history.replaceState({ northBackTo: 'Sort', northSorted: 4 }, '')
  const onDone = vi.fn()
  const before = baseline()
  render(<Page initial={before} onDone={onDone}/>)
  expect(screen.getByRole('button', { name: 'Sent all 3' })).toBeInTheDocument()
  fireEvent.click(sentIt('£19.99 from Bills'))
  fireEvent.click(screen.getByRole('button', { name: 'Sent the other 2' }))
  expect(movesModel(latest, TODAY).accounts.flatMap(account => account.rows).every(row => row.tickId)).toBe(true)
  const done = onDone.mock.calls[0]![0] as MovesDone
  expect(done.text).toBe('Sorted 4 · moved £140.59')
  expect(cardTracker(done.undo!(latest)).moves).toHaveLength(cardTracker(before).moves!.length + 1)
})

it('says the money is moved once every step is done, and Done returns with nothing to undo', () => {
  const onDone = vi.fn()
  render(<Page onDone={onDone}/>)
  fireEvent.click(sentIt('£62.40 from Groceries'))
  fireEvent.click(sentIt('£19.99 from Bills'))
  expect(screen.getByRole('button', { name: 'Sent the last one' })).toBeInTheDocument()
  fireEvent.click(sentIt('£58.20 from Spending'))
  expect(screen.getByText('£140.59 moved into the Amex pot')).toBeInTheDocument()
  expect(screen.getAllByRole('button', { name: 'Undo' })).toHaveLength(3)
  fireEvent.click(screen.getByRole('button', { name: 'Done' }))
  expect(onDone).toHaveBeenCalledWith({ text: 'Moved £140.59' })
})

it('opens the rows a step covers', () => {
  const start = baseline()
  const row = cardTracker(start).transactions.find(each => each.description === 'TRAIN TICKETS ONLINE')!
  render(<Page initial={sortTransaction(start, row.id, [{ amountPence: row.amountPence, destination: { kind: 'pot', potId: 'groceries' } }], now())}/>)
  const toggle = screen.getByRole('button', { name: '2 rows' })
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByText('TRAIN TICKETS ONLINE')).not.toBeInTheDocument()
  fireEvent.click(toggle)
  expect(toggle).toHaveAttribute('aria-expanded', 'true')
  expect(within(screen.getByRole('list', { name: /^Rows in £175.21 from Groceries/ })).getByText('TRAIN TICKETS ONLINE').closest('li')).toHaveTextContent('£112.81')
})

const withRefund = (amountPence: number) => {
  const document = baseline()
  const train = cardTracker(document).transactions.find(row => row.description === 'TRAIN TICKETS ONLINE')!
  document.card!.transactions.push({ ...train, id: 'book-back', date: '2026-12-05', description: 'BOOK NOOK refund', merchant: 'BOOK NOOK', amountPence: -amountPence, kind: 'refund',
    sort: { lines: [{ amountPence: -amountPence, destination: { kind: 'pot', potId: 'holidays' } }], by: 'person', at: '2026-12-06T10:00:00Z' } })
  return document
}

it('puts money going back out of the Amex pot last, and says why the amount is less', () => {
  render(<Page initial={withRefund(3000)}/>)
  expect(screen.getByText('Move £110.59 into the Amex pot')).toBeInTheDocument()
  expect(screen.getByText('What 4 Amex rows took from your pots, less £30.00 going back')).toBeInTheDocument()
  expect(screen.getAllByRole('group').map(each => within(each).getByRole('heading').textContent)).toEqual(['Monzo Joint', 'Nationwide Ben', 'Back out of the Amex pot'])
  expect(step('£30.00 back to Holidays')).toHaveTextContent('BOOK NOOK refund')
})

it.each([
  [20000, 'Move £59.41 back out of the Amex pot', 'What 4 Amex rows gave back to your pots, less £140.59 going in'],
  [14059, 'These moves cancel out', '£140.59 goes into the Amex pot and £140.59 comes back out'],
])('says what the moves come to when £%i pence goes back', (pence, amount, why) => {
  render(<Page initial={withRefund(pence)}/>)
  expect(screen.getByText(amount)).toBeInTheDocument()
  expect(screen.getByText(why)).toBeInTheDocument()
})

it('has only its own Sent it when there is one step, and says when there is none', () => {
  const document = baseline()
  let one = document
  for (const row of movesModel(document, TODAY).accounts.flatMap(account => account.rows).slice(1).flatMap(move => move.items.map(item => item.transaction)))
    one = { ...one, card: { ...one.card!, transactions: one.card!.transactions.filter(each => each.id !== row.id) } }
  const { unmount } = render(<Page initial={one}/>)
  expect(screen.getAllByRole('button', { name: /^Sent/ })).toHaveLength(1)
  unmount()
  render(<Page initial={{ ...one, card: { ...one.card!, transactions: [] } }}/>)
  expect(screen.getByText('Nothing to move')).toBeInTheDocument()
})

it('shows the pots the moves come from beside them, and not a pot they don’t touch', () => {
  const document = baseline()
  // The baseline's moves cover November's spending, which December's pots don't show.
  const { unmount } = render(<Page initial={document}/>)
  expect(screen.queryByRole('heading', { name: 'Pots' })).not.toBeInTheDocument()
  unmount()
  const grocer = movesModel(document, TODAY).accounts[0]!.rows[0]!.items[0]!.transaction.id
  render(<Page initial={{ ...document, card: { ...document.card!, transactions: document.card!.transactions.map(row => row.id === grocer ? { ...row, date: '2026-12-03' } : row) } }}/>)
  expect(within(screen.getByRole('complementary')).getAllByRole('button').map(button => button.getAttribute('aria-label'))).toEqual([expect.stringMatching(/^Open Groceries, /)])
})

/** The baseline with one of its purchases' bills marked paid before it was moved. */
const paidBefore = (description: string, document = baseline()) => {
  const row = cardTracker(document).transactions.find(each => each.description.startsWith(description) && each.statementKey.endsWith('2026-11-24') && each.date > '2026-11-01')!
  return { row, document: setSettleTick(document, row.statementKey, SETTLE_PAY_KEY, 1, now()) }
}

it('names the paid bill a row is from, and leaves it out once it was covered another way, until undone', () => {
  rememberTransferPerson('ada')
  const { document } = paidBefore('FUEL STOP')
  render(<Page initial={document}/>)
  expect(step('£58.20 from Spending')).toHaveTextContent('FUEL STOP 118 READING · from November’s bill')
  fireEvent.click(within(step('£58.20 from Spending')).getByRole('button', { name: 'Covered another way: FUEL STOP 118 READING' }))
  expect(screen.queryByText('£58.20 from Spending')).not.toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent('FUEL STOP 118 READING: covered another way. No money was moved.')
  expect(cardTracker(latest).dismissedMoves).toMatchObject([{ amountPence: 5820, by: 'ada' }])
  const fold = screen.getByRole('button', { name: '1 covered another way' })
  expect(fold).toHaveFocus()
  fireEvent.click(fold)
  fireEvent.click(within(screen.getByRole('list', { name: 'Covered another way' })).getByRole('button', { name: 'Undo: FUEL STOP 118 READING' }))
  expect(step('£58.20 from Spending')).toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent('FUEL STOP 118 READING: back to do. No money was moved.')
  expect(latest).toEqual(document)
})

it('offers it on each row of a step, and only for a paid bill', () => {
  const start = baseline()
  const train = cardTracker(start).transactions.find(each => each.description === 'TRAIN TICKETS ONLINE')!
  const sorted = sortTransaction(start, train.id, [{ amountPence: train.amountPence, destination: { kind: 'pot', potId: 'groceries' } }], now())
  sorted.card!.transactions = sorted.card!.transactions.map(row => row.id === train.id ? { ...row, statementKey: `${row.cardId}:2026-12-24` } : row)
  const { document } = paidBefore('FUEL STOP', sorted)
  render(<Page initial={document}/>)
  fireEvent.click(screen.getByRole('button', { name: '2 rows' }))
  const rows = within(screen.getByRole('list', { name: /^Rows in £175.21 from Groceries/ }))
  expect(rows.getAllByRole('button')).toHaveLength(1)
  expect(rows.getByText('TRAIN TICKETS ONLINE').closest('li')).not.toHaveTextContent('from November')
  fireEvent.click(rows.getByRole('button'))
  expect(step('£112.81 from Groceries')).toHaveTextContent('TRAIN TICKETS ONLINE')
})

it('can still undo when that leaves nothing to move', () => {
  const { document, row } = paidBefore('FUEL STOP')
  render(<Page initial={{ ...document, card: { ...document.card!, transactions: [row] , moves: [] } }}/>)
  fireEvent.click(screen.getByRole('button', { name: /^Covered another way/ }))
  expect(screen.getByText('Nothing to move')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: '1 covered another way' }))
  fireEvent.click(screen.getByRole('button', { name: /^Undo/ }))
  expect(step('£58.20 from Spending')).toBeInTheDocument()
})

it('shows the moves as they are now when the row was sorted somewhere else since', () => {
  const { document, row } = paidBefore('FUEL STOP')
  const setDocument = vi.fn()
  const page = (current: BudgetDocument) => <MovesPage document={current} setDocument={setDocument} onDone={() => {}} today={TODAY} now={now}/>
  const { rerender } = render(page(document))
  rerender(page(sortTransaction(document, row.id, [{ amountPence: row.amountPence, destination: { kind: 'pot', potId: 'groceries' } }], now())))
  fireEvent.click(within(step('£58.20 from Spending')).getByRole('button', { name: /^Covered another way/ }))
  expect(setDocument).not.toHaveBeenCalled()
  expect(screen.queryByText('£58.20 from Spending')).not.toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent('FUEL STOP 118 READING was sorted somewhere else since. The moves are up to date now.')
})

it('labels it covered another way in the transactions, not still to move', () => {
  const { document, row } = paidBefore('FUEL STOP')
  expect(ledgerMovedOf(document, TODAY)(row)).toBe('not-moved')
  expect(ledgerMovedOf(dismissMove(document, row.id, 'pot:ben-spend', 'ben', now(), TODAY), TODAY)(row)).toBe('covered')
})
