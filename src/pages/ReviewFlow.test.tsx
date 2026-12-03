// @vitest-environment jsdom
import { useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { newBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { emptyCardTracker, type CardTransaction } from '../domain/cardTracker'
import { markWaiting } from '../domain/cardSorting'
import type { SortSection } from '../domain/reviewFlow'
import { waitingListText } from './spendingFormat'
import { Spending } from './Spending'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })
const TODAY = '2026-11-29'
const pot = (potId: string) => ({ kind: 'pot' as const, potId })

function household(): BudgetDocument {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  document.workflow.setupComplete = true
  document.budget.accounts = [{ id: 'joint', name: 'Joint', provider: 'Monzo', ownerPersonIds: ['ada', 'ben'] }]
  document.budget.pots = [{ id: 'groceries', name: 'Groceries', accountId: 'joint' }, { id: 'house', name: 'House', accountId: 'joint' }, { id: 'amex-pot', name: 'Amex', accountId: 'joint' }]
  document.card = {
    ...emptyCardTracker(),
    cards: [{ id: 'amex', name: 'Amex', closeDay: 24, dueDaysAfterClose: 25, payFromAccountId: 'joint', cardholders: [{ suffix: '41001', personId: 'ada' }, { suffix: '41009', personId: 'ben' }], setAside: { potId: 'amex-pot', fromCloseDate: '2026-11-24' } }],
    imports: [{ at: '2026-11-25T19:00:00.000Z', cardId: 'amex', fileName: 'a.xlsx', statementKey: 'amex:2026-11-24', rows: 3, added: 3, skipped: 0, sortedByRules: 1, latestDate: '2026-11-24', matchesSummary: true }],
    transactions: [
      tx('buy', '2026-11-12', 'HUDSON HOME', 5625, { sort: { lines: [{ amountPence: 5625, destination: pot('house') }], by: 'person', at: 'x' } }),
      tx('back', '2026-11-28', 'HUDSON HOME', -5625, { refundOf: { transactionId: 'buy' }, sort: { lines: [{ amountPence: -5625, destination: pot('house') }], by: 'rule', at: 'x' } }),
      tx('zara', '2026-11-19', 'ZARA UK LONDON', 6800),
      tx('boots', '2026-11-17', 'BOOTS 1182 SIDCUP', 2345),
    ],
  }
  let next = markWaiting(document, 'zara', { kind: 'person', personId: 'ada' }, 'Keeping both?', new Date('2026-11-20T09:00:00Z'))
  next = markWaiting(next, 'boots', { kind: 'person', personId: 'ada' }, undefined, new Date('2026-11-20T09:00:00Z'))
  return next
}
function tx(id: string, date: string, description: string, amountPence: number, overrides: Partial<CardTransaction> = {}): CardTransaction {
  return { id, cardId: 'amex', date, description, merchant: description, amountPence, kind: amountPence < 0 ? 'refund' : 'purchase', cardSuffix: '41001', statementKey: 'amex:2026-11-24', personId: 'ada', importedAt: '2026-11-25T19:00:00.000Z', ...overrides }
}

let latest: BudgetDocument
function Harness({ initial, step, onDone }: { initial: BudgetDocument; step?: SortSection; onDone?: () => void }) {
  const [document, setDocument] = useState(initial)
  return <Spending document={document} setDocument={update => setDocument(current => { latest = typeof update === 'function' ? update(current) : update; return latest })} view="sort" onSelectView={() => {}} onOpenCardSettings={() => {}} today={TODAY} sortSection={step} onDone={onDone}/>
}

it('opens on Placed for you: each automatic placement with its pot and why, and no rail or Bring in step', () => {
  const document = household()
  document.card!.rules = [{ id: 'r-tesco', contains: 'TESCO', destination: pot('groceries'), createdAt: 'x' }]
  document.card!.transactions.push(
    tx('tesco', '2026-11-26', 'TESCO STORES', 6717, { sort: { lines: [{ amountPence: 6717, destination: pot('groceries') }], by: 'rule', ruleId: 'r-tesco', at: 'x' } }),
    tx('pret', '2026-11-27', 'PRET A MANGER', 640, { sort: { lines: [{ amountPence: 640, destination: pot('house') }], by: 'rule', at: 'x' } }),
  )
  render(<Harness initial={document}/>)
  expect(screen.getByRole('heading', { level: 1, name: 'Sort' })).toBeInTheDocument()
  expect(screen.getByText('Amex · 3 to check')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Placed for you · 3' })).toHaveAttribute('aria-expanded', 'true')
  const rows = within(screen.getByRole('list', { name: 'Placed for you' })).getAllByRole('listitem')
  expect(rows.map(row => row.querySelector('.sort-placed-meta')!.textContent)).toEqual(['Sat 28 Nov · Exact match', 'Fri 27 Nov · Same as last time', 'Thu 26 Nov · Rule TESCO'])
  expect(within(rows[2]!).getByLabelText('Pot for TESCO STORES')).toHaveDisplayValue('Groceries · Joint')
  // The Amex pot is never offered.
  expect([...within(rows[2]!).getByLabelText('Pot for TESCO STORES').querySelectorAll('option')].map(option => option.textContent)).not.toContain('Amex · Joint')
  expect(screen.queryByRole('heading', { name: /Bring in/ })).not.toBeInTheDocument()
  expect(screen.queryByText(/Step \d of/)).not.toBeInTheDocument()
})

it('changing a pot in Placed for you places it there, and Looks right folds the section and opens To sort', () => {
  const document = household()
  document.card!.transactions.push(
    tx('pret', '2026-11-27', 'PRET A MANGER', 640, { sort: { lines: [{ amountPence: 640, destination: pot('house') }], by: 'rule', at: 'x' } }),
    tx('cafe', '2026-11-26', 'CORNER CAFE', 900),
  )
  render(<Harness initial={document}/>)
  fireEvent.change(screen.getByLabelText('Pot for PRET A MANGER'), { target: { value: 'pot:groceries' } })
  expect(latest.card!.transactions.find(row => row.id === 'pret')!.sort).toMatchObject({ lines: [{ amountPence: 640, destination: pot('groceries') }], by: 'person' })
  expect(screen.getByRole('status')).toHaveTextContent('PRET A MANGER moved to Groceries · Joint.')
  expect(screen.getByRole('button', { name: 'To sort · 1' })).toHaveAttribute('aria-expanded', 'false')
  fireEvent.click(screen.getByRole('button', { name: 'Looks right · 1' }))
  expect(latest.card!.transactions.find(row => row.id === 'back')!.sort!.checkedAt).toEqual(expect.any(String))
  expect(screen.queryByRole('heading', { name: /^Placed for you/ })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'To sort · 1' })).toHaveAttribute('aria-expanded', 'true')
  expect(within(screen.getByRole('list', { name: 'To sort' })).getByText('CORNER CAFE')).toBeInTheDocument()
})

it('any section opens early: To sort before Placed for you is confirmed, and back', () => {
  const document = household()
  document.card!.transactions.push(tx('cafe', '2026-11-26', 'CORNER CAFE', 900))
  render(<Harness initial={document}/>)
  fireEvent.click(screen.getByRole('button', { name: 'To sort · 1' }))
  expect(screen.getByRole('button', { name: 'Placed for you · 1' })).toHaveAttribute('aria-expanded', 'false')
  expect(screen.getByRole('list', { name: 'To sort' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Placed for you · 1' }))
  expect(screen.getByRole('list', { name: 'Placed for you' })).toBeInTheDocument()
})

it('Questions: one line per person with Copy the list, and To discuss goes through them; neither blocks', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
  const start = household()
  start.card!.transactions.push(tx('lewis', '2026-11-21', 'JOHN LEWIS', 3800))
  const document = markWaiting(start, 'lewis', { kind: 'discuss' }, undefined, new Date('2026-11-22T09:00:00Z'))
  render(<Harness initial={document} step="questions"/>)
  const lines = within(screen.getByRole('region', { name: 'Questions' })).getAllByRole('listitem')
  expect(lines.map(line => line.firstElementChild!.textContent)).toEqual(['Ada · 2 · £91.45 · since Fri 20 Nov', 'To discuss · 1 · £38.00 · since Sun 22 Nov'])
  fireEvent.click(within(lines[0]!).getByRole('button', { name: 'Copy the list' }))
  await waitFor(() => expect(writeText).toHaveBeenCalledWith('Amex: can you tell me what these were for?\nThu 19 Nov · ZARA UK LONDON · £68.00 · “Keeping both?”\nTue 17 Nov · BOOTS 1182 SIDCUP · £23.45'))
  expect(await screen.findByText('Copied the list for Ada. Paste it into WhatsApp or Messages.')).toBeInTheDocument()
  fireEvent.click(within(lines[1]!).getByRole('button', { name: 'Go through them: To discuss' }))
  expect(screen.getByRole('dialog')).toBeInTheDocument()
})

it('says All sorted with what is left to move, and Done goes back', () => {
  const document = household()
  document.card!.transactions = document.card!.transactions.filter(row => row.id !== 'back')
  const onDone = vi.fn()
  render(<Harness initial={document} onDone={onDone}/>)
  expect(screen.getByText('All sorted · £56.25 to move whenever it suits')).toBeInTheDocument()
  expect(window.document.querySelector('.sort-flow-done')).toHaveTextContent('All sorted£56.25 to move whenever it suits')
  // Questions and To move are still listed; they never block.
  expect(screen.getByRole('region', { name: 'Questions' })).toBeInTheDocument()
  expect(screen.getByRole('region', { name: 'To move' })).toHaveTextContent('£56.25 is sorted and not in the Amex pot yet · whenever suits')
  fireEvent.click(screen.getByRole('button', { name: 'Done' }))
  expect(onDone).toHaveBeenCalled()
})

it('writes the list for Messages: a lead line, then date, short merchant, amount and note', () => {
  expect(waitingListText([{ date: '2026-11-20', description: 'SP DEYA BREWING COMPANY CHELTENHAM', amountPence: 5199, waiting: { on: { kind: 'discuss' }, note: 'Split?', at: 'x' } }])).toBe('Amex: can you tell me what these were for?\nFri 20 Nov · SP DEYA BREWING COMPANY CHE… · £51.99 · “Split?”')
})

it('a refund that cancels its Waiting purchase out is in Placed for you, and Looks right takes it off Waiting (R-a)', () => {
  const document = household()
  document.card!.transactions.push(
    tx('amzn', '2026-11-20', 'AMZNMKTPLACE*1C8LD7BX5 AMAZON.CO.UK', 2549, { merchant: 'AMZNMKTPLACECLDBX', cardSuffix: '41009', personId: 'ben' }),
    tx('amzn-back', '2026-11-24', 'AMZNMKTPLACE AMAZON.CO.UK', -2549, { merchant: 'AMZNMKTPLACE', cardSuffix: '41009', personId: 'ben' }),
  )
  const waiting = markWaiting(document, 'amzn', { kind: 'person', personId: 'ben' }, 'Amazon lookup', new Date('2026-11-21T09:00:00Z'))
  render(<Harness initial={waiting}/>)
  const rows = within(screen.getByRole('list', { name: 'Placed for you' })).getAllByRole('listitem')
  const pair = rows.find(row => row.textContent!.includes('AMZNMKTPLACE AMAZON.CO.UK'))!
  expect(pair).toHaveTextContent('Returned in full')
  expect(pair).toHaveTextContent('Cancels out AMZNMKTPLACE*1C8LD7BX5 AMAZON.CO.UK · no pot')
  fireEvent.click(screen.getByRole('button', { name: 'Looks right · 2' }))
  expect(latest.card!.transactions.find(row => row.id === 'amzn')!.waiting).toBeUndefined()
  expect(latest.card!.transactions.find(row => row.id === 'amzn-back')!.refundOf?.transactionId).toBe('amzn')
  expect(screen.getByRole('status')).toHaveTextContent('2 placements confirmed.')
})

it('asks which purchase an unmatched refund in To sort is of, and sorts it back to the one picked', () => {
  const document = household()
  document.card!.transactions.push(
    tx('order-a', '2026-11-10', 'AMZNMKTPLACE*H4N9P2L61 AMAZON.CO.UK', 12000, { merchant: 'AMZNMKTPLACE', sort: { lines: [{ amountPence: 12000, destination: pot('house') }], by: 'person', at: 'x' } }),
    tx('order-b', '2026-11-12', 'AMZNMKTPLACE*D8C3V5T07 AMAZON.CO.UK', 15000, { merchant: 'AMZNMKTPLACE', sort: { lines: [{ amountPence: 15000, destination: pot('groceries') }], by: 'person', at: 'x' } }),
    tx('part', '2026-11-19', 'AMZNMKTPLACE AMAZON.CO.UK', -4500, { merchant: 'AMZNMKTPLACE' }),
  )
  render(<Harness initial={document} step="to-sort"/>)
  fireEvent.click(within(screen.getByRole('list', { name: 'To sort' })).getByRole('button', { name: /^AMZNMKTPLACE AMAZON.CO.UK, −£45.00/ }))
  const sheet = screen.getByRole('dialog')
  fireEvent.click(within(sheet).getByRole('button', { name: 'Which purchase is it a refund of?' }))
  const list = within(sheet).getByRole('list', { name: 'Purchases it could be' })
  expect(within(list).getAllByRole('button').map(button => button.textContent)).toEqual([
    'AMZNMKTPLACE*D8C3V5T07 AMAZON.CO.UKBought Thu 12 Nov · Groceries · Joint£150.00', 'AMZNMKTPLACE*H4N9P2L61 AMAZON.CO.UKBought Tue 10 Nov · House · Joint£120.00',
  ])
  fireEvent.click(within(list).getByRole('button', { name: /H4N9P2L61/ }))
  expect(within(sheet).getByText('Goes back to House · Joint.')).toBeInTheDocument()
  fireEvent.click(within(sheet).getByRole('button', { name: 'Link to this purchase' }))
  expect(latest.card!.transactions.find(item => item.id === 'part')).toMatchObject({ refundOf: { transactionId: 'order-a' }, sort: { lines: [{ amountPence: -4500, destination: pot('house') }], by: 'person' } })
  expect(screen.getByRole('status')).toHaveTextContent('Sorted back to House · Joint.')
})

it('Not this purchase… on a pair that cancels out: None of these puts it in a pot, with no link', () => {
  const document = household()
  document.card!.transactions.push(
    tx('amzn', '2026-11-20', 'AMZNMKTPLACE*1C8LD7BX5 AMAZON.CO.UK', 2549, { merchant: 'AMZNMKTPLACE' }),
    tx('amzn-back', '2026-11-24', 'AMZNMKTPLACE AMAZON.CO.UK', -2549, { merchant: 'AMZNMKTPLACE' }),
  )
  render(<Harness initial={document} step="placed"/>)
  fireEvent.click(screen.getByRole('button', { name: 'Not this purchase: AMZNMKTPLACE AMAZON.CO.UK −£25.49' }))
  const sheet = screen.getByRole('dialog')
  expect(within(sheet).getByRole('heading', { name: 'Which purchase is this a refund of?' })).toBeInTheDocument()
  expect(within(sheet).getByRole('button', { name: /1C8LD7BX5/ })).toHaveTextContent('Exact amount · Matched now')
  fireEvent.click(within(sheet).getByRole('button', { name: 'None of these · put it in a pot' }))
  expect(within(sheet).queryByRole('heading', { name: 'Which purchase is this a refund of?' })).not.toBeInTheDocument()
  fireEvent.click(within(sheet).getByRole('button', { name: /^Groceries/ }))
  fireEvent.click(within(sheet).getByRole('button', { name: 'Place in Groceries · Joint' }))
  const refund = latest.card!.transactions.find(item => item.id === 'amzn-back')!
  expect(refund.refundOf).toBeUndefined()
  expect(refund.sort!.lines).toEqual([{ amountPence: -2549, destination: pot('groceries') }])
})

it('the sort sheet offers to cancel an exact pair out, instead of sorting the refund to a pot', () => {
  const document = household()
  document.card!.transactions.push(
    tx('amzn', '2026-11-20', 'AMZNMKTPLACE*1C8LD7BX5 AMAZON.CO.UK', 2549, { merchant: 'AMZNMKTPLACE' }),
    tx('amzn-back', '2026-11-24', 'AMZNMKTPLACE AMAZON.CO.UK', -2549, { merchant: 'AMZNMKTPLACE' }),
  )
  render(<Harness initial={markWaiting(document, 'amzn', { kind: 'person', personId: 'ada' }, undefined, new Date('2026-11-21T09:00:00Z'))} step="placed"/>)
  fireEvent.click(screen.getByRole('button', { name: 'Not this purchase: AMZNMKTPLACE AMAZON.CO.UK −£25.49' }))
  const sheet = screen.getByRole('dialog')
  fireEvent.click(within(sheet).getByRole('button', { name: 'Cancel' }))
  fireEvent.click(within(sheet).getByRole('button', { name: 'Returned in full · cancel them out' }))
  expect(latest.card!.transactions.find(item => item.id === 'amzn')!.waiting).toBeUndefined()
  expect(screen.getByRole('status')).toHaveTextContent('Returned in full: AMZNMKTPLACE AMAZON.CO.UK cancels out AMZNMKTPLACE*1C8LD7BX5 AMAZON.CO.UK, which leaves Waiting.')
})
