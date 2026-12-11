// @vitest-environment jsdom
import { useState } from 'react'
import { afterEach, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { newBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { emptyCardTracker, type CardTransaction, type SplitLine } from '../domain/cardTracker'
import type { BudgetDestination } from '../domain/monthlyBudget'
import { SpendingScreen } from './SpendingScreen'
import { MoveToPotSheet } from './MoveToPotSheet'
import type { SortSection } from '../domain/reviewFlow'
import { SpendingOrSort } from './Spending.testkit'
import { SplitEditor } from './SplitEditor'

afterEach(cleanup)

// Phone layout (jsdom has no matchMedia). Day 1 of December: the December bill (closes 24 Dec) is open.
const TODAY = '2026-12-01'
const DEC = 'amex:2026-12-24'
const pot = (potId: string): BudgetDestination => ({ kind: 'pot', potId })
const tx = (id: string, date: string, description: string, amountPence: number, overrides: Partial<CardTransaction> = {}): CardTransaction => ({
  id, cardId: 'amex', date, description, merchant: description, amountPence, kind: amountPence < 0 ? 'refund' : 'purchase', cardSuffix: '41001', statementKey: DEC, personId: 'ada', importedAt: '2026-11-30T10:00:00Z', ...overrides,
})
// The ASOS order (plan §6): Ada keeps the jeans; the coat and boots go back.
const asosLines: SplitLine[] = [
  { amountPence: 6900, destination: pot('ada-spending'), item: 'Jeans' },
  { amountPence: 4500, destination: pot('ada-spending'), item: 'Coat', expectingBack: true },
  { amountPence: 3400, destination: pot('ada-spending'), item: 'Boots', expectingBack: true },
]

function household(held = true): BudgetDocument {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  document.workflow.setupComplete = true
  document.budget.accounts = [{ id: 'joint', name: 'Joint', provider: 'Monzo', ownerPersonIds: ['ada', 'ben'] }, { id: 'ada-own', name: 'Ada', provider: 'Starling', ownerPersonIds: ['ada'] }]
  document.budget.pots = [{ id: 'amex-pot', name: 'Amex', accountId: 'joint', kind: 'credit-card' }, { id: 'going-out', name: 'Going out', accountId: 'joint' }, { id: 'ada-spending', name: 'Spending', accountId: 'ada-own' }]
  document.card = {
    ...emptyCardTracker(),
    cards: [{ id: 'amex', name: 'Amex', closeDay: 24, dueDaysAfterClose: 25, payFromAccountId: 'joint', cardholders: [{ suffix: '41001', personId: 'ada' }], setAside: { potId: 'amex-pot', fromCloseDate: '2026-11-24' } }],
    transactions: [
      tx('asos', '2026-11-26', 'ASOS', 14800, held ? { sort: { lines: asosLines.map(line => ({ ...line })), by: 'person', at: '2026-11-27T12:00:00Z' } } : {}),
      tx('pizza', '2026-11-27', 'PIZZA UNION', 2740, { sort: { lines: [{ amountPence: 2740, destination: pot('going-out') }], by: 'person', at: 'x' } }),
    ],
  }
  return document
}

function SpendingHarness({ initial, onChange = () => {}, view = 'sort', step = 'placed' }: { initial: BudgetDocument; onChange?: (document: BudgetDocument) => void; view?: 'sort' | 'transactions'; step?: SortSection }) {
  const [document, setDocument] = useState(initial)
  return <SpendingOrSort step={step} document={document} view={view} onSelectView={() => {}} onOpenCardSettings={() => {}} onOpenMonth={() => {}} today={TODAY} setDocument={update => setDocument(current => { const next = typeof update === 'function' ? update(current) : update; onChange(next); return next })}/>
}

function MonthHarness({ initial, potId }: { initial: BudgetDocument; potId: string }) {
  const [document, setDocument] = useState(initial)
  return <SpendingScreen document={document} month="2026-12" onMonthChange={() => {}} potId={potId} onOpenPot={() => {}} onSort={() => {}} today={TODAY} setDocument={setDocument}/>
}

it('ticks Back on receipt items: they are saved as expecting back, and the sheet says what is held', () => {
  let saved: BudgetDocument | undefined
  let message = ''
  function Harness() {
    const [document, setDocument] = useState(household(false))
    return <SplitEditor document={document} transaction={document.card!.transactions[0]!} onClose={() => {}} onSaved={text => { message = text }} now={() => new Date('2026-11-27T12:00:00Z')}
      setDocument={update => setDocument(current => { const next = typeof update === 'function' ? update(current) : update; saved = next; return next })}/>
  }
  render(<Harness/>)
  const dialog = screen.getByRole('dialog')
  fireEvent.click(within(dialog).getByRole('button', { name: 'By item' }))
  expect(within(dialog).getByText(/Tick/)).toHaveTextContent('Tick Sending back for anything you’re sending back. It stays in its pot, not spent, until the refund (or Not coming back).')
  const items: Array<[string, string, boolean]> = [['Jeans', '69', false], ['Coat', '45', true], ['Boots', '34', true]]
  items.forEach(([name, amount, back], index) => {
    fireEvent.click(within(dialog).getByRole('button', { name: '+ Add an item' }))
    const row = within(dialog).getByRole('listitem', { name: `Item ${index + 1}` })
    fireEvent.change(within(row).getByLabelText('Item'), { target: { value: name } })
    fireEvent.change(within(row).getByLabelText('Amount'), { target: { value: amount } })
    fireEvent.change(within(row).getByLabelText('Pot or account'), { target: { value: 'pot:ada-spending' } })
    if (back) fireEvent.click(within(row).getByRole('checkbox', { name: 'Sending back' }))
  })
  expect(within(dialog).getByText('£148.00 in items · £79.00 expecting back')).toBeInTheDocument()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save 3 items' }))
  expect(saved!.card!.transactions[0]!.sort!.lines).toEqual(asosLines)
  expect(message).toBe('ASOS: £79.00 expecting back, held in its pot until the refund (or Not coming back).')
})

it('has no Back tick on a refund', () => {
  const document = household(false)
  const refund = tx('r', '2026-11-28', 'ASOS', -4500)
  document.card!.transactions.push(refund)
  render(<SplitEditor document={document} setDocument={() => {}} transaction={refund} onClose={() => {}} onSaved={() => {}}/>)
  fireEvent.click(screen.getByRole('button', { name: 'By item' }))
  fireEvent.click(screen.getByRole('button', { name: '+ Add an item' }))
  expect(screen.queryByRole('checkbox', { name: 'Sending back' })).not.toBeInTheDocument()
})

it('each item offers Not coming back: it turns that item into spending, with Undo', () => {
  let saved: BudgetDocument | undefined
  // It's no longer at the end of Sort (sections plan PR 9): it lives with the record.
  const { unmount } = render(<SpendingHarness initial={household()}/>)
  expect(screen.queryByRole('list', { name: 'Expecting back' })).not.toBeInTheDocument()
  unmount()
  render(<SpendingHarness view="transactions" initial={household()} onChange={next => { saved = next }}/>)
  const list = screen.getByRole('list', { name: 'Expecting back' })
  expect(screen.getByRole('heading', { name: 'Expecting back£79.00' })).toBeInTheDocument()
  expect(list.querySelector('.expecting-row')).toHaveTextContent('ASOS£79.00Bought Thu 26 Nov · marked Back 4 days agoHeld in Spending · Ada until the refund (or Not coming back)')
  expect(within(list).getAllByRole('listitem').filter(item => item.classList.contains('expecting-item')).map(item => item.textContent)).toEqual(['Coat£45.00Not coming back', 'Boots£34.00Not coming back'])
  fireEvent.click(within(list).getByRole('button', { name: 'Coat: not coming back' }))
  expect(saved!.card!.transactions[0]!.sort!.lines.filter(line => line.notComingBackAt).map(line => line.item)).toEqual(['Coat'])
  expect(screen.getByText('ASOS · Coat: £45.00 now counts as spending.')).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Expecting back£34.00' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
  expect(saved!.card!.transactions[0]!.sort!.lines.some(line => line.notComingBackAt)).toBe(false)
  fireEvent.click(within(screen.getByRole('list', { name: 'Expecting back' })).getByRole('button', { name: 'Boots: not coming back' }))
  fireEvent.click(within(screen.getByRole('list', { name: 'Expecting back' })).getByRole('button', { name: 'Coat: not coming back' }))
  expect(screen.queryByRole('list', { name: 'Expecting back' })).not.toBeInTheDocument()
})

it('offers Not coming back only on items still out, at what is still out', () => {
  // The Coat's refund is linked (More to come), and £10.00 of the Boots came back.
  const document = household()
  document.card!.transactions.push(
    tx('coat-back', '2026-11-30', 'ASOS', -4500, { refundOf: { transactionId: 'asos', lineIndex: 1 }, sort: { lines: [{ amountPence: -4500, destination: pot('ada-spending'), item: 'Coat', expectingBack: true }], by: 'person', at: 'x' } }),
    tx('boots-part', '2026-11-30', 'ASOS', -1000, { refundOf: { transactionId: 'asos', lineIndex: 2 }, sort: { lines: [{ amountPence: -1000, destination: pot('ada-spending'), item: 'Boots', expectingBack: true }], by: 'person', at: 'x' } }),
  )
  render(<SpendingHarness view="transactions" initial={document}/>)
  const list = screen.getByRole('list', { name: 'Expecting back' })
  expect(within(list).getAllByRole('listitem').filter(item => item.classList.contains('expecting-item')).map(item => item.textContent)).toEqual(['Boots£24.00Not coming back'])
  fireEvent.click(within(list).getByRole('button', { name: 'Boots: not coming back' }))
  expect(screen.getByText('ASOS · Boots: £24.00 now counts as spending.')).toBeInTheDocument()
})

it('keeps held money out of the set-aside moves, and says it stays in the pot', () => {
  render(<SpendingHarness step="move" initial={household()}/>)
  // £69.00 kept + £27.40 pizza: the £79.00 held stays in Ada's Spending.
  expect(screen.getByRole('region', { name: 'Moves' })).toHaveTextContent('£96.40 to move into the Amex pot')
  cleanup()
  render(<MoveToPotSheet document={household()} setDocument={() => {}} cardId="amex" onClose={() => {}} onMoved={() => {}} now={() => new Date('2026-12-01T10:00:00Z')}/>)
  expect(screen.getByText('ASOS: £79.00 expecting back stays in Spending · Ada until the refund (or Not coming back).')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Moved £96.40' })).toBeInTheDocument()
})

it('keeps what is still held once the bill has closed, through Pay (audit 8, D5; sections F1)', () => {
  render(<MoveToPotSheet document={household()} setDocument={() => {}} cardId="amex" onClose={() => {}} onMoved={() => {}} now={() => new Date('2026-12-28T10:00:00Z')}/>)
  expect(screen.getByText(/^ASOS: £79.00 expecting back stays in .* until the refund \(or Not coming back\)\.$/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Moved £96.40' })).toBeInTheDocument()
})

it('shows the bill’s fifth part and the list on the Amex pot page', () => {
  render(<MonthHarness initial={household()} potId="amex-pot"/>)
  const bills = within(screen.getByRole('list', { name: 'Bills it pays' })).getAllByRole('listitem')
  expect(bills[0]).toHaveTextContent('December bill so far£0.00 in the Amex pot · £96.40 to move · £79.00 expecting back£175.40')
  expect(screen.getByRole('list', { name: 'Expecting back' })).toHaveTextContent('ASOS£79.00')
})

it('links a refund to its order from To sort: That’s everything back settles it, whatever came back', () => {
  let saved: BudgetDocument | undefined
  const document = household()
  document.card!.transactions.push(tx('refund', '2026-11-30', 'ASOS', -7505))
  render(<SpendingHarness step="to-sort" initial={document} onChange={next => { saved = next }}/>)
  fireEvent.click(within(screen.getByRole('list', { name: 'To sort' })).getByRole('button', { name: /^ASOS, −£75.05/ }))
  const dialog = screen.getByRole('dialog')
  expect(within(dialog).getByRole('heading', { name: 'Is this a return?' })).toBeInTheDocument()
  expect(within(dialog).queryByText(/^Matches/)).not.toBeInTheDocument()
  fireEvent.click(within(within(dialog).getByRole('list', { name: 'Orders with returns out' })).getByRole('button', { name: /^ASOS£79.00 expected back · bought Thu 26 Nov/ }))
  expect(within(dialog).getByText('£79.00 expected · £75.05 came back')).toBeInTheDocument()
  expect(within(dialog).getByText('£3.95 counts as spending in Spending · Ada, and the order is done.')).toBeInTheDocument()
  fireEvent.click(within(dialog).getByRole('button', { name: 'That’s everything back' }))
  const refund = saved!.card!.transactions.find(row => row.id === 'refund')!
  expect(refund.refundOf?.transactionId).toBe('asos')
  expect(refund.sort!.lines.every(line => line.expectingBack)).toBe(true)
  expect(screen.getByText('Linked to ASOS · 26 Nov. That’s everything back: £3.95 counts as spending.')).toBeInTheDocument()
  expect(screen.queryByRole('list', { name: 'Expecting back' })).not.toBeInTheDocument()
})

it('relinks a refund sorted before the Back ticks, from Transactions, and More to come keeps the rest out', () => {
  let saved: BudgetDocument | undefined
  const document = household()
  document.card!.transactions.push(tx('refund', '2026-11-30', 'ASOS', -4500, { refundOf: { transactionId: 'asos' }, sort: { lines: [{ amountPence: -4500, destination: pot('ada-spending') }], by: 'person', at: 'x' } }))
  render(<SpendingHarness initial={document} view="transactions" onChange={next => { saved = next }}/>)
  fireEvent.click(screen.getByRole('button', { name: /^ASOS, −£45.00/ }))
  const dialog = screen.getByRole('dialog')
  fireEvent.click(within(dialog).getByRole('button', { name: /^ASOS£79.00 expected back/ }))
  fireEvent.click(within(dialog).getByRole('button', { name: 'More to come' }))
  expect(saved!.card!.transactions.find(row => row.id === 'refund')!.sort!.lines).toEqual([{ amountPence: -4500, destination: pot('ada-spending'), item: 'Coat', expectingBack: true }])
  expect(screen.getByText('Linked to ASOS · 26 Nov. £34.00 still expecting back.')).toBeInTheDocument()
  // Opened again, it says which order it's the return for, with Change.
  fireEvent.click(screen.getByRole('button', { name: /^ASOS, −£45.00/ }))
  const again = screen.getByRole('dialog')
  expect(within(again).getByRole('region', { name: 'Return for an order' })).toHaveTextContent('The return for ASOS · 26 Nov: Coat.')
  expect(within(again).getByRole('button', { name: 'Change' })).toBeInTheDocument()
})

it('Mine · some is going back has no amount: the list says so, and linking the refund shows the net (sections F2)', () => {
  let saved: BudgetDocument | undefined
  const document = household()
  // Answered "Mine · some is going back": the whole order in Ada's Spending, held, no item named.
  document.card!.transactions[0]!.sort = { lines: [{ amountPence: 14800, destination: pot('ada-spending'), expectingBack: true }], by: 'person', at: '2026-11-27T12:00:00Z' }
  document.card!.transactions.push(tx('refund', '2026-11-30', 'ASOS', -4500))
  const { unmount } = render(<SpendingHarness view="transactions" initial={document}/>)
  expect(screen.getByRole('list', { name: 'Expecting back' })).toHaveTextContent('Some is going back · the net shows once the refund is linked')
  unmount()
  render(<SpendingHarness step="to-sort" initial={document} onChange={next => { saved = next }}/>)
  fireEvent.click(within(screen.getByRole('list', { name: 'To sort' })).getByRole('button', { name: /^ASOS, −£45.00/ }))
  const dialog = screen.getByRole('dialog')
  fireEvent.click(within(within(dialog).getByRole('list', { name: 'Orders with returns out' })).getByRole('button', { name: /^ASOSSome going back · bought Thu 26 Nov/ }))
  expect(within(dialog).getByText('£148.00 bought · £45.00 came back · £103.00 net')).toBeInTheDocument()
  fireEvent.click(within(dialog).getByRole('button', { name: 'That’s everything back' }))
  expect(saved!.card!.transactions.find(row => row.id === 'refund')!.refundOf?.transactionId).toBe('asos')
  expect(screen.getByText('Linked to ASOS · 26 Nov. £103.00 net in Spending · Ada.')).toBeInTheDocument()
})
