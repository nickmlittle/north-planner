// @vitest-environment jsdom
import { useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { newBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { emptyCardTracker, type CardTransaction } from '../domain/cardTracker'
import { markWaiting } from '../domain/cardSorting'
import type { SortSection } from '../domain/reviewFlow'
import { waitingListText } from './spendingFormat'
import { SortPage } from './SortPage'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })
const TODAY = '2026-11-29'
const desktop = () => vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
const placedRows = () => [...screen.getByRole('table', { name: 'Placed for you' }).querySelectorAll<HTMLElement>('tr[data-transaction]')]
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
function Harness({ initial, step, onMoves = () => {} }: { initial: BudgetDocument; step?: SortSection; onMoves?: () => void }) {
  const [document, setDocument] = useState(initial)
  return <SortPage document={document} setDocument={update => setDocument(current => { latest = typeof update === 'function' ? update(current) : update; return latest })} onOpenCardSettings={() => {}} today={TODAY} sortSection={step} onMoves={onMoves}/>
}

it('lists Placed for you with each pot and why, and no rail or Bring in step', () => {
  const document = household()
  document.card!.rules = [{ id: 'r-tesco', contains: 'TESCO', destination: pot('groceries'), createdAt: 'x' }]
  document.card!.transactions.push(
    tx('tesco', '2026-11-26', 'TESCO STORES', 6717, { sort: { lines: [{ amountPence: 6717, destination: pot('groceries') }], by: 'rule', ruleId: 'r-tesco', at: 'x' } }),
    tx('pret', '2026-11-27', 'PRET A MANGER', 640, { sort: { lines: [{ amountPence: 640, destination: pot('house') }], by: 'rule', at: 'x' } }),
  )
  desktop()
  render(<Harness initial={document}/>)
  expect(screen.getByRole('heading', { level: 1, name: 'Sort' })).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 2, name: 'Placed for you · 3' })).toBeInTheDocument()
  const rows = placedRows()
  // Every row, exact matches too, has its date (and person) under the vendor; the reason sits under the pot.
  expect(rows.map(row => row.querySelector('.sort-table-note')!.textContent)).toEqual(['Sat 28 Nov', 'Fri 27 Nov · Ada', 'Thu 26 Nov · Ada'])
  expect(rows.map(row => row.querySelector('.sort-placed-why')!.textContent)).toEqual(['Matches £56.25 on 12 Nov', 'same as last time', 'rule'])
  expect(rows[0]).toHaveTextContent('Back to House · Joint')
  expect(rows[2]).toHaveTextContent('Groceries · Joint')
  // Change opens the picker; the Amex pot is never offered.
  fireEvent.click(within(rows[2]!).getByRole('button', { name: 'Change TESCO STORES' }))
  expect(within(rows[2]!).getByLabelText('Pot for TESCO STORES')).toHaveDisplayValue('Groceries · Joint')
  expect([...within(rows[2]!).getByLabelText('Pot for TESCO STORES').querySelectorAll('option')].map(option => option.textContent)).not.toContain('Amex · Joint')
  expect(screen.queryByRole('heading', { name: /Bring in/ })).not.toBeInTheDocument()
  expect(screen.queryByText(/Step \d of/)).not.toBeInTheDocument()
})

it('changing a pot in Placed for you places it there, and Looks right folds the section', () => {
  const document = household()
  document.card!.transactions.push(
    tx('pret', '2026-11-27', 'PRET A MANGER', 640, { sort: { lines: [{ amountPence: 640, destination: pot('house') }], by: 'rule', at: 'x' } }),
    tx('cafe', '2026-11-26', 'CORNER CAFE', 900),
  )
  desktop()
  render(<Harness initial={document}/>)
  fireEvent.click(screen.getByRole('button', { name: 'Change PRET A MANGER' }))
  fireEvent.change(screen.getByLabelText('Pot for PRET A MANGER'), { target: { value: 'pot:groceries' } })
  expect(latest.card!.transactions.find(row => row.id === 'pret')!.sort).toMatchObject({ lines: [{ amountPence: 640, destination: pot('groceries') }], by: 'person' })
  expect(screen.getByRole('status')).toHaveTextContent('PRET A MANGER moved to Groceries · Joint.')
  fireEvent.click(screen.getByRole('button', { name: 'Looks right · 1' }))
  expect(latest.card!.transactions.find(row => row.id === 'back')!.sort!.checkedAt).toEqual(expect.any(String))
  expect(screen.queryByRole('table', { name: 'Placed for you' })).not.toBeInTheDocument()
  expect(within(screen.getByRole('table', { name: 'To sort' })).getByText('CORNER CAFE')).toBeInTheDocument()
})

it('Waiting: Ask Ada with the merchants and Copy the list, and Talk it through rows that open the sort sheet; neither blocks', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
  const start = household()
  start.card!.transactions.push(tx('lewis', '2026-11-21', 'JOHN LEWIS', 3800))
  const document = markWaiting(start, 'lewis', { kind: 'discuss' }, undefined, new Date('2026-11-22T09:00:00Z'))
  render(<Harness initial={document} step="questions"/>)
  const waiting = screen.getByRole('region', { name: 'Waiting · 3' })
  expect(waiting).toHaveTextContent('Ask Ada · 2 · £91.45')
  expect(waiting).toHaveTextContent('ZARA UK LONDON, BOOTS 1182 SIDCUP')
  expect(waiting).toHaveTextContent('Talk it through · 1')
  fireEvent.click(within(waiting).getByRole('button', { name: 'Copy the list' }))
  await waitFor(() => expect(writeText).toHaveBeenCalledWith('Amex: can you tell me what these were for?\nThu 19 Nov · ZARA UK LONDON · £68.00 · “Keeping both?”\nTue 17 Nov · BOOTS 1182 SIDCUP · £23.45'))
  expect(await screen.findByText('Copied the list for Ada. Paste it into WhatsApp or Messages.')).toBeInTheDocument()
  fireEvent.click(within(waiting).getByRole('button', { name: 'JOHN LEWIS · £38.00 ›' }))
  expect(screen.getByRole('dialog', { name: 'Sort JOHN LEWIS' })).toBeInTheDocument()
  // Waiting rows are out of To sort: they never hold anything up.
  expect(screen.getByRole('region', { name: 'To sort' })).toHaveTextContent('✓ Nothing left to sort')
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
  desktop()
  render(<Harness initial={waiting}/>)
  const pair = placedRows().find(row => row.textContent!.includes('AMZNMKTPLACE AMAZON.CO.UK'))!
  expect(pair).toHaveTextContent('Cancels out AMZNMKTPLACE*1C8LD7BX5 AMAZON.CO.UK · no pot')
  expect(pair.querySelector('.sort-table-note')).toHaveTextContent('Tue 24 Nov')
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
  // No sure match: the sheet leads with Which purchase is it from?, that shop only, closest amount first.
  const sheet = screen.getByRole('dialog')
  expect(within(sheet).getByRole('heading', { name: 'Which purchase is it from?' })).toBeInTheDocument()
  const list = within(sheet).getByRole('list', { name: 'Purchases it could be' })
  expect(within(list).getAllByRole('button').map(button => button.textContent)).toEqual([
    'AMZNMKTPLACE*H4N9P2L61 AMAZON.CO.UKBought Tue 10 Nov · House · Joint£120.00', 'AMZNMKTPLACE*D8C3V5T07 AMAZON.CO.UKBought Thu 12 Nov · Groceries · Joint£150.00',
  ])
  fireEvent.click(within(list).getByRole('button', { name: /H4N9P2L61/ }))
  expect(within(sheet).getByText('Goes back to House · Joint.')).toBeInTheDocument()
  fireEvent.click(within(sheet).getByRole('button', { name: 'Link to this purchase' }))
  expect(latest.card!.transactions.find(item => item.id === 'part')).toMatchObject({ refundOf: { transactionId: 'order-a' }, sort: { lines: [{ amountPence: -4500, destination: pot('house') }], by: 'person' } })
  expect(screen.getByRole('status')).toHaveTextContent('Sorted back to House · Joint.')
})

it('Not this purchase… on a pair that cancels out: Not a return puts it in a pot, with no link', () => {
  const document = household()
  document.card!.transactions.push(
    tx('amzn', '2026-11-20', 'AMZNMKTPLACE*1C8LD7BX5 AMAZON.CO.UK', 2549, { merchant: 'AMZNMKTPLACE' }),
    tx('amzn-back', '2026-11-24', 'AMZNMKTPLACE AMAZON.CO.UK', -2549, { merchant: 'AMZNMKTPLACE' }),
  )
  desktop()
  render(<Harness initial={document} step="placed"/>)
  fireEvent.click(screen.getByRole('button', { name: 'Change AMZNMKTPLACE AMAZON.CO.UK' }))
  const sheet = screen.getByRole('dialog')
  expect(within(sheet).getByRole('heading', { name: 'Which purchase is it from?' })).toBeInTheDocument()
  expect(within(sheet).getByRole('button', { name: /1C8LD7BX5/ })).toHaveTextContent('Exact amount · Matched now')
  fireEvent.click(within(sheet).getByRole('button', { name: 'Not a return: sort it like any other' }))
  expect(within(sheet).queryByRole('heading', { name: 'Which purchase is it from?' })).not.toBeInTheDocument()
  fireEvent.click(within(sheet).getByRole('button', { name: /^Groceries/ }))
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
  desktop()
  render(<Harness initial={markWaiting(document, 'amzn', { kind: 'person', personId: 'ada' }, undefined, new Date('2026-11-21T09:00:00Z'))} step="placed"/>)
  fireEvent.click(screen.getByRole('button', { name: 'Change AMZNMKTPLACE AMAZON.CO.UK' }))
  const sheet = screen.getByRole('dialog')
  fireEvent.click(within(sheet).getByRole('button', { name: 'Cancel' }))
  fireEvent.click(within(sheet).getByRole('button', { name: 'Returned in full · cancel them out' }))
  expect(latest.card!.transactions.find(item => item.id === 'amzn')!.waiting).toBeUndefined()
  expect(screen.getByRole('status')).toHaveTextContent('Returned in full: AMZNMKTPLACE AMAZON.CO.UK cancels out AMZNMKTPLACE*1C8LD7BX5 AMAZON.CO.UK, which leaves Waiting.')
})

it('Placed for you on a phone: one tap target per row, no Change, a verb-first meta, and the sheet opens on the current pot', () => {
  const document = household()
  document.card!.rules = [{ id: 'r-tesco', contains: 'TESCO', destination: pot('groceries'), createdAt: 'x' }]
  document.card!.transactions.push(tx('tesco', '2026-11-26', 'TESCO STORES', 6717, { sort: { lines: [{ amountPence: 6717, destination: pot('groceries') }], by: 'rule', ruleId: 'r-tesco', at: 'x' } }))
  render(<Harness initial={document}/>)
  const list = screen.getByRole('list', { name: 'Placed for you' })
  expect(within(list).queryByRole('button', { name: /^Change/ })).not.toBeInTheDocument()
  const row = within(list).getByRole('button', { name: /^TESCO STORES/ })
  expect(row).toHaveAccessibleName('TESCO STORES, £67.17, Thu 26 Nov, Groceries · Joint')
  expect(row.closest('li')!.querySelector('.list-row-meta')!.textContent).toMatch(/^In Groceries · Joint · rule/)
  fireEvent.click(row)
  const dialog = screen.getByRole('dialog', { name: 'Sort TESCO STORES' })
  expect(within(dialog).getByRole('button', { name: /^Groceries · Joint/, pressed: true })).toBeInTheDocument()
})
