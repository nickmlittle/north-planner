// @vitest-environment jsdom
import { useState } from 'react'
import { afterEach, expect, it, onTestFinished, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { newBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { emptyCardTracker, type CardTransaction } from '../domain/cardTracker'
import { markWaiting } from '../domain/cardSorting'
import type { ReviewStepId } from '../domain/reviewFlow'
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
function Harness({ initial, step }: { initial: BudgetDocument; step?: ReviewStepId }) {
  const [document, setDocument] = useState(initial)
  return <Spending document={document} setDocument={update => setDocument(current => { latest = typeof update === 'function' ? update(current) : update; return latest })} view="sort" onSelectView={() => {}} onOpenCardSettings={() => {}} today={TODAY} reviewStep={step}/>
}

it('opens on Bring in, and ticking up to date moves Bring in to done and on to Refunds', () => {
  // The tick is stamped with the clock, so the clock has to be on TODAY too.
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(`${TODAY}T12:00:00`))
  onTestFinished(() => { vi.useRealTimers() })
  render(<Harness initial={household()}/>)
  expect(screen.getByRole('heading', { name: 'Bring in what’s new' })).toBeInTheDocument()
  expect(screen.getByText('Spending since Wed 25 Nov isn’t in North yet. Download the Excel export from Amex online and choose it here.')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /^Bring in/, current: 'step' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('checkbox', { name: 'Nothing new: Amex is up to date' }))
  expect(latest.card!.upToDate!.amex).toEqual(expect.any(String))
  expect(screen.getByRole('button', { name: /^Bring inUp to date · today, done/ })).toHaveClass('is-done')
  fireEvent.click(screen.getByRole('button', { name: 'Next: Refunds' }))
  expect(screen.getByRole('heading', { name: 'Refunds · 1 to check' })).toBeInTheDocument()
})

it('confirms a matched refund, and Waiting copies the list for a person', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
  const document = household()
  // The purchase was moved before its refund came: the refund moves back out of the Amex pot.
  document.card!.moves = [{ id: 'm0', cardId: 'amex', at: '2026-11-13T09:00:00.000Z', transactions: [{ transactionId: 'buy', lines: [{ amountPence: 5625, destination: pot('house') }] }] }]
  render(<Harness initial={document} step="refunds"/>)
  const pair = screen.getByRole('checkbox', { name: 'Confirm HUDSON HOME −£56.25' }).closest('li')!
  expect(pair).toHaveTextContent('Back to House · Joint')
  fireEvent.click(screen.getByRole('button', { name: 'Looks right · confirm 1' }))
  expect(latest.card!.transactions.find(row => row.id === 'back')!.sort!.checkedAt).toEqual(expect.any(String))
  // Nothing left in Refunds or Sort: on to Waiting.
  expect(screen.getByRole('heading', { name: 'Waiting · 2 · £91.45' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Copy the list for Ada' }))
  await waitFor(() => expect(writeText).toHaveBeenCalledWith('Amex: can you tell me what these were for?\nThu 19 Nov · ZARA UK LONDON · £68.00 · “Keeping both?”\nTue 17 Nov · BOOTS 1182 SIDCUP · £23.45'))
  expect(await screen.findByText('Copied the list for Ada. Paste it into WhatsApp or Messages.')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Leave 2 for later · next: Set aside' }))
  expect(screen.getByRole('heading', { name: 'Move £56.25 back out of the Amex pot' })).toBeInTheDocument()
})

it('ends on Done with what is still open, and Go through them', () => {
  const document = household()
  document.card!.transactions = document.card!.transactions.filter(row => row.id !== 'back')
  document.card!.upToDate = { amex: '2026-11-29T12:00:00.000Z' }
  document.card!.moves = [{ id: 'm1', cardId: 'amex', at: '2026-11-29T12:30:00.000Z', transactions: [{ transactionId: 'buy', lines: [{ amountPence: 5625, destination: pot('house') }] }] }]
  document.card!.pots = { 'amex-pot': { checkedBalance: { pence: 5625, at: '2026-11-29T13:00:00.000Z' } } }
  render(<Harness initial={document}/>)
  const done = screen.getByRole('region', { name: 'Amex is up to date to Thu 19 Nov' })
  expect(within(done).getByText('Still open: 2 waiting on Ada · £91.45')).toBeInTheDocument()
  fireEvent.click(within(done).getByRole('button', { name: 'Go through them' }))
  expect(screen.getByRole('dialog', { name: 'Go through with Ada' })).toBeInTheDocument()
})

it('writes the list for Messages: a lead line, then date, short merchant, amount and note', () => {
  expect(waitingListText([{ date: '2026-11-20', description: 'SP DEYA BREWING COMPANY CHELTENHAM', amountPence: 5199, waiting: { on: { kind: 'discuss' }, note: 'Split?', at: 'x' } }])).toBe('Amex: can you tell me what these were for?\nFri 20 Nov · SP DEYA BREWING COMPANY CHE… · £51.99 · “Split?”')
})

it('cancels a refund out against its Waiting purchase: Returned in full, and Waiting drops (R-a)', () => {
  const document = household()
  document.card!.transactions.push(
    tx('amzn', '2026-11-20', 'AMZNMKTPLACE*1C8LD7BX5 AMAZON.CO.UK', 2549, { merchant: 'AMZNMKTPLACECLDBX', cardSuffix: '41009', personId: 'ben' }),
    tx('amzn-back', '2026-11-24', 'AMZNMKTPLACE AMAZON.CO.UK', -2549, { merchant: 'AMZNMKTPLACE', cardSuffix: '41009', personId: 'ben' }),
  )
  const waiting = markWaiting(document, 'amzn', { kind: 'person', personId: 'ben' }, 'Amazon lookup', new Date('2026-11-21T09:00:00Z'))
  render(<Harness initial={waiting} step="refunds"/>)
  expect(screen.getByRole('heading', { name: 'Refunds · 2 to check' })).toBeInTheDocument()
  const pair = screen.getByRole('checkbox', { name: 'Confirm AMZNMKTPLACE AMAZON.CO.UK −£25.49' }).closest('li')!
  expect(pair).toHaveTextContent('Returned in full · cancels outThe purchase leaves Waiting. No pot.')
  expect(pair).toHaveTextContent('Waiting · Ask Ben')
  expect(screen.getByText('Waiting drops from 3 to 2 when you confirm.')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Looks right · confirm 2' }))
  const purchase = latest.card!.transactions.find(row => row.id === 'amzn')!
  expect(purchase.waiting).toBeUndefined()
  expect(latest.card!.transactions.find(row => row.id === 'amzn-back')!.refundOf?.transactionId).toBe('amzn')
  expect(screen.getByRole('status')).toHaveTextContent('1 refund checked. 1 refund cancelled out, 1 off Waiting.')
  expect(screen.getByRole('heading', { name: 'Waiting · 2 · £91.45' })).toBeInTheDocument()
})

it('asks which purchase a refund is of when several orders could be it, and sorts it back to the one picked', () => {
  const document = household()
  document.card!.transactions.push(
    tx('order-a', '2026-11-10', 'AMZNMKTPLACE*H4N9P2L61 AMAZON.CO.UK', 12000, { merchant: 'AMZNMKTPLACE', sort: { lines: [{ amountPence: 12000, destination: pot('house') }], by: 'person', at: 'x' } }),
    tx('order-b', '2026-11-12', 'AMZNMKTPLACE*D8C3V5T07 AMAZON.CO.UK', 15000, { merchant: 'AMZNMKTPLACE', sort: { lines: [{ amountPence: 15000, destination: pot('groceries') }], by: 'person', at: 'x' } }),
    tx('part', '2026-11-19', 'AMZNMKTPLACE AMAZON.CO.UK', -4500, { merchant: 'AMZNMKTPLACE' }),
  )
  render(<Harness initial={document} step="refunds"/>)
  const row = screen.getByRole('button', { name: 'Choose the purchase: AMZNMKTPLACE AMAZON.CO.UK −£45.00' }).closest('li')!
  expect(row).toHaveTextContent('No purchase matched')
  fireEvent.click(within(row).getByRole('button', { name: /^Choose the purchase/ }))
  const sheet = screen.getByRole('dialog')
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
  render(<Harness initial={document} step="refunds"/>)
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
  render(<Harness initial={markWaiting(document, 'amzn', { kind: 'person', personId: 'ada' }, undefined, new Date('2026-11-21T09:00:00Z'))} step="refunds"/>)
  fireEvent.click(screen.getByRole('button', { name: 'Not this purchase: AMZNMKTPLACE AMAZON.CO.UK −£25.49' }))
  const sheet = screen.getByRole('dialog')
  fireEvent.click(within(sheet).getByRole('button', { name: 'Cancel' }))
  fireEvent.click(within(sheet).getByRole('button', { name: 'Returned in full · cancel them out' }))
  expect(latest.card!.transactions.find(item => item.id === 'amzn')!.waiting).toBeUndefined()
  expect(screen.getByRole('status')).toHaveTextContent('Returned in full: AMZNMKTPLACE AMAZON.CO.UK cancels out AMZNMKTPLACE*1C8LD7BX5 AMAZON.CO.UK, which leaves Waiting.')
})
