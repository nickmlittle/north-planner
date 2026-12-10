// @vitest-environment jsdom
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { newBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { emptyCardTracker, type CardTransaction } from '../domain/cardTracker'
import type { SpendingTab as SpendingSection } from './Spending'
import { FreshnessLine } from './Freshness'
import { freshness } from './spendingFormat'
import { SpendingScreen } from './SpendingScreen'
import type { SortSection } from '../domain/reviewFlow'
import { Spending } from './Spending'

/** Spending ↔ Month link, PR 1: links both ways (F1) and the freshness line (F2). */

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.history.replaceState(null, '', '/') })

const desktop = () => vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
const TODAY = '2026-11-14'

const tx = (id: string, date: string, description: string, amountPence: number, overrides: Partial<CardTransaction> = {}): CardTransaction => ({
  id, cardId: 'amex', date, description, merchant: description, amountPence, kind: amountPence < 0 ? 'refund' : 'purchase', cardSuffix: '41001', statementKey: 'amex:2026-11-24', personId: 'ada', importedAt: '2026-11-14T10:00:00Z', ...overrides,
})
const to = (destination: { kind: 'pot'; potId: string } | { kind: 'account'; accountId: string }, amountPence: number) => ({ lines: [{ amountPence, destination }], by: 'person' as const, at: 'x' })

function household(): BudgetDocument {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  document.workflow.setupComplete = true
  document.budget.accounts = [{ id: 'joint', name: 'Joint', provider: 'Monzo', ownerPersonIds: ['ada', 'ben'] }]
  document.budget.pots = [{ id: 'groceries', name: 'Groceries', accountId: 'joint' }]
  document.budget.categories = [{ id: 'c', name: 'Food' }]
  document.budget.snapshots['2026-11'] = { items: [{ id: 'g', name: 'Groceries', categoryId: 'c', entryAmountPence: 45000, amountPence: 45000, frequency: 'monthly', destination: { kind: 'pot', potId: 'groceries' }, funding: 'equal' }] }
  document.card = { ...emptyCardTracker(), cards: [{ id: 'amex', name: 'Amex', closeDay: 24, dueDaysAfterClose: 25, payFromAccountId: 'joint', cardholders: [{ suffix: '41001', personId: 'ada' }] }] }
  document.card.transactions = [
    tx('tesco-1', '2026-11-06', 'TESCO STORES', 13581, { sort: to({ kind: 'pot', potId: 'groceries' }, 13581) }),
    tx('tesco-2', '2026-11-13', 'TESCO STORES', 7276, { sort: to({ kind: 'pot', potId: 'groceries' }, 7276) }),
    tx('amazon', '2026-11-04', 'AMAZON MARKETPLACE', 1889, { sort: to({ kind: 'account', accountId: 'joint' }, 1889) }),
    tx('waiting', '2026-11-12', 'CORNER SHOP', 900),
    tx('paid', '2026-11-14', 'PAYMENT RECEIVED', -50000, { kind: 'payment' }),
  ]
  return document
}

function SpendingHarness({ initial = household(), view = 'transactions', onOpenMonth = () => {}, transactionId = null, step = 'to-sort' }: { initial?: BudgetDocument; view?: SpendingSection; step?: SortSection; onOpenMonth?: (potId: string | null, month: string) => void; transactionId?: string | null }) {
  const [document, setDocument] = useState(initial)
  const [section, setSection] = useState<SpendingSection>(view)
  return <Spending sortSection={step} document={document} setDocument={setDocument} view={section} onSelectView={setSection} onOpenCardSettings={() => {}} onOpenMonth={onOpenMonth} transactionId={transactionId} today={TODAY}/>
}

describe('the freshness line (F2)', () => {
  it('says how far the card is sorted and what is waiting, leaving payments out', () => {
    expect(freshness(household())).toEqual({ lead: 'Amex sorted to Fri 13 Nov', toSort: 1, waiting: 0, broughtIn: true })
    const sorted = household()
    sorted.card!.transactions = sorted.card!.transactions.filter(row => row.id !== 'waiting')
    expect(freshness(sorted)).toEqual({ lead: 'Amex sorted to Fri 13 Nov', toSort: 0, waiting: 0, broughtIn: true })
    const parked = household()
    parked.card!.transactions = parked.card!.transactions.map(row => row.id === 'waiting' ? { ...row, waiting: { on: { kind: 'discuss' }, at: 'x' } } : row)
    expect(freshness(parked)).toEqual({ lead: 'Amex sorted to Fri 13 Nov', toSort: 0, waiting: 1, broughtIn: true })
    const empty = household()
    empty.card!.transactions = []
    expect(freshness(empty)).toEqual({ lead: 'Amex not brought in yet', toSort: 0, waiting: 0, broughtIn: false })
    const noCard = household()
    delete noCard.card
    expect(freshness(noCard)).toBeNull()
  })

  it('links what is waiting to To sort, and says all sorted otherwise', () => {
    const onSort = vi.fn()
    const { container, rerender } = render(<FreshnessLine document={household()} onSort={onSort}/>)
    expect(container).toHaveTextContent('Amex sorted to Fri 13 Nov · 1 to sort')
    fireEvent.click(screen.getByRole('button', { name: '1 to sort' }))
    expect(onSort).toHaveBeenCalled()
    const sorted = household()
    sorted.card!.transactions = sorted.card!.transactions.filter(row => row.id !== 'waiting')
    // Waiting rows join it (W12), and keep it from reading all sorted.
    const parked = household()
    parked.card!.transactions.push(tx('lewis', '2026-11-10', 'JOHN LEWIS', 3800, { waiting: { on: { kind: 'discuss' }, at: '2026-11-12T09:00:00Z' } }))
    rerender(<FreshnessLine document={parked} onSort={onSort}/>)
    expect(container).toHaveTextContent('Amex sorted to Fri 13 Nov · 1 to sort · 1 waiting')
    fireEvent.click(screen.getByRole('button', { name: '1 to sort · 1 waiting' }))
    parked.card!.transactions = parked.card!.transactions.filter(row => row.id !== 'waiting')
    rerender(<FreshnessLine document={parked} onSort={onSort}/>)
    expect(container).toHaveTextContent('Amex sorted to Fri 13 Nov · 1 waiting')
    rerender(<FreshnessLine document={sorted} onSort={onSort}/>)
    expect(container).toHaveTextContent('Amex sorted to Fri 13 Nov · all sorted')
    const empty = household()
    empty.card!.transactions = []
    rerender(<FreshnessLine document={empty} onSort={onSort}/>)
    expect(container.textContent).toBe('Amex not brought in yet')
  })

  it('leads Spending’s page as Home’s freshness line (K7), and not on an earlier month', () => {
    const month = (value: string) => <SpendingScreen document={household()} setDocument={() => {}} month={value} onMonthChange={() => {}} onOpenPot={() => {}} onSort={() => {}} today={TODAY}/>
    const { rerender } = render(month('2026-11'))
    expect(window.document.querySelector('.home-fresh')).toHaveTextContent(/\bSat 14 Nov\b/)
    rerender(month('2026-10'))
    expect(window.document.querySelector('.home-fresh')).toBeNull()
  })
})

describe('Month → Spending (F1)', () => {
  it('opens a row of Spending’s ledger on Spending › Amex', () => {
    const onOpenTransactions = vi.fn()
    render(<SpendingScreen document={household()} setDocument={() => {}} month="2026-11" onMonthChange={() => {}} onOpenPot={() => {}} onSort={() => {}} onOpenTransactions={onOpenTransactions} today={TODAY}/>)
    fireEvent.click(screen.getAllByRole('button', { name: /^TESCO STORES, £72\.76/ })[0]!)
    expect(onOpenTransactions).toHaveBeenLastCalledWith({ transactionId: 'tesco-2' })
  })
})

describe('Spending › Transactions, arriving from Month (F1)', () => {
  it('arrives filtered to the pot, with a chip to remove', () => {
    window.history.replaceState({ northTransactionFilter: ['pot:groceries'] }, '')
    render(<SpendingHarness/>)
    expect(screen.getAllByRole('button', { name: /^TESCO STORES|^AMAZON|^CORNER SHOP/ }).map(row => row.getAttribute('aria-label')!.split(', ')[0])).toEqual(['TESCO STORES', 'TESCO STORES'])
    fireEvent.click(screen.getByRole('button', { name: 'Remove filter: Groceries · Joint' }))
    expect(screen.getAllByRole('button', { name: /^TESCO STORES|^AMAZON|^CORNER SHOP/ })).toHaveLength(4)
  })

  it('brings the transaction into view, focused and marked', () => {
    render(<SpendingHarness transactionId="tesco-1"/>)
    const row = screen.getByRole('button', { name: /^TESCO STORES, £135.81/ })
    expect(row).toHaveFocus()
    expect(row.closest('li')).toHaveClass('is-arrived')
    expect(window.document.querySelectorAll('.is-arrived')).toHaveLength(1)
  })

  it('marks the row on desktop too', () => {
    desktop()
    render(<SpendingHarness transactionId="tesco-1"/>)
    const row = window.document.querySelector('tr[data-transaction="tesco-1"]')!
    expect(row.querySelector('button.transactions-merchant')).toHaveFocus()
    expect(row).toHaveClass('is-arrived')
  })
})

describe('Spending → Month (F1)', () => {
  it('links a pot in the desktop table to its transactions, without opening the sort sheet', () => {
    desktop()
    const onOpenMonth = vi.fn()
    render(<SpendingHarness onOpenMonth={onOpenMonth}/>)
    const links = screen.getAllByRole('button', { name: 'Groceries transactions' })
    expect(links.map(link => link.textContent)).toEqual(['Groceries · Joint', 'Groceries · Joint'])
    fireEvent.click(links[0]!)
    expect(onOpenMonth).toHaveBeenCalledWith('groceries', '2026-11')
    expect(screen.queryByRole('dialog')).toBeNull()
    // An account has no pot link: it stays plain text.
    expect(window.document.querySelector('tr[data-transaction="amazon"]')!.querySelectorAll('.transactions-pot-link')).toHaveLength(0)
  })

  it('offers the pot’s transactions in the sort sheet once a transaction is placed in a pot', () => {
    const onOpenMonth = vi.fn()
    render(<SpendingHarness onOpenMonth={onOpenMonth}/>)
    fireEvent.click(screen.getByRole('button', { name: /^TESCO STORES, £72.76/ }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Groceries transactions' }))
    expect(onOpenMonth).toHaveBeenCalledWith('groceries', '2026-11')
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /close/i }))
    fireEvent.click(screen.getByRole('button', { name: /^CORNER SHOP/ }))
    expect(within(screen.getByRole('dialog')).queryByRole('button', { name: / transactions$/ })).toBeNull()
  })
})

/** Needs a look (F3) went with Month's pots table (sections plan PR 9). */
describe('Needs a look (F3)', () => {
  /** Groceries ahead and mostly Tesco; Holidays ahead with no brand at half; two Treats pots over. */
  function lookHousehold(): BudgetDocument {
    const document = household()
    document.budget.accounts.push({ id: 'ada-own', name: 'Ada', provider: 'Starling', ownerPersonIds: ['ada'] }, { id: 'ben-own', name: 'Ben', provider: 'Starling', ownerPersonIds: ['ben'] })
    document.budget.pots.push({ id: 'holidays', name: 'Holidays', accountId: 'joint' }, { id: 'treats-ada', name: 'Treats', accountId: 'ada-own' }, { id: 'treats-ben', name: 'Treats', accountId: 'ben-own' })
    const item = (id: string, potId: string, pence: number) => ({ id, name: id, categoryId: 'c', entryAmountPence: pence, amountPence: pence, frequency: 'monthly' as const, destination: { kind: 'pot' as const, potId }, funding: 'equal' as const })
    document.budget.snapshots['2026-11']!.items.push(item('h', 'holidays', 60000), item('ta', 'treats-ada', 10000), item('tb', 'treats-ben', 10000))
    // A pot in one person's account would default to Funded only; these two are Tracked.
    document.card!.pots = { ...document.card!.pots, 'treats-ada': { kind: 'tracked' }, 'treats-ben': { kind: 'tracked' } }
    const pot = (potId: string, pence: number) => to({ kind: 'pot', potId }, pence)
    document.card!.transactions.push(
      tx('tesco-3', '2026-11-10', 'TESCO STORE 3180 SIDCUP', 9481, { merchant: 'TESCO STORE SIDCUP', sort: pot('groceries', 9481) }),
      tx('lidl', '2026-11-07', 'LIDL FOOTS CRAY', 903, { sort: pot('groceries', 903) }),
      tx('airbnb', '2026-11-02', 'AIRBNB', 18000, { sort: pot('holidays', 18000) }),
      tx('train', '2026-11-03', 'TRAINLINE', 12000, { sort: pot('holidays', 12000) }),
      tx('hotel', '2026-11-04', 'HOTEL CHOCOLAT', 10000, { sort: pot('holidays', 10000) }),
      tx('book-a', '2026-11-05', 'BOOK NOOK', 15000, { sort: pot('treats-ada', 15000) }),
      tx('book-b', '2026-11-05', 'GAME SHOP', 15000, { personId: 'ben', sort: pot('treats-ben', 15000) }),
    )
    return document
  }
  const month = (props: { onOpenPot?: (potId: string | null) => void } = {}) => <SpendingScreen document={lookHousehold()} setDocument={() => {}} month="2026-11" onMonthChange={() => {}} onOpenPot={props.onOpenPot ?? (() => {})} onSort={() => {}} today={TODAY}/>

  it('has no Needs a look, stage chip or pots table on Spending’s page (sections plan PR 9)', () => {
    render(month())
    expect(screen.queryByRole('region', { name: 'Needs a look' })).toBeNull()
    expect(screen.queryByRole('table', { name: /^Pots in/ })).toBeNull()
    expect(screen.queryByText(/^In progress · /)).toBeNull()
    expect(screen.queryByText(/more pots? with nothing spent/)).toBeNull()
  })

  it('has no "so far" chips on Spending: Sort and Spending › Amex leave pace to the pots (sections plan §1.3)', () => {
    render(<SpendingHarness initial={lookHousehold()} view="sort"/>)
    expect(screen.queryByRole('list', { name: 'November so far' })).toBeNull()
    cleanup()
    render(<SpendingHarness initial={lookHousehold()} view="transactions"/>)
    expect(screen.queryByRole('list', { name: 'November so far' })).toBeNull()
  })
})

/** PR 4: pace in the pot picker, the impact line and the toast (F5). */
describe('Pace where you sort (F5)', () => {
  // Groceries is on track on the 14th (£208.57 of £450.00, £210.00 expected). This £60.00 shop tips it £59 ahead.
  const tipping = () => {
    const document = household()
    document.card!.transactions.push(tx('big', '2026-11-14', 'TESCO STORES', 6000))
    return document
  }

  it('shows Left and pace on each pot, and what placing the suggestion would change, on phones', () => {
    render(<SpendingHarness initial={tipping()} view="sort"/>)
    fireEvent.click(screen.getByRole('button', { name: /^TESCO STORES, £60\.00/ }))
    const dialog = screen.getByRole('dialog')
    const suggested = within(within(dialog).getByRole('list', { name: 'Suggested pots and accounts' })).getAllByRole('button')
    expect(suggested[0]).toHaveTextContent(/^Groceries · JointSuggested.*£241\.43 left$/)
    expect(within(dialog).getByText('Groceries: On track → £59 ahead · runs out ~Tue 24 Nov')).toHaveClass('sort-impact', 'is-warning')
  })

  it('says when a placing tips a pot, with Open and Undo', () => {
    const onOpenMonth = vi.fn()
    render(<SpendingHarness initial={tipping()} view="sort" onOpenMonth={onOpenMonth}/>)
    fireEvent.click(screen.getByRole('button', { name: /^TESCO STORES, £60\.00/ }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Place in Groceries · Joint' }))
    expect(screen.getByText('Groceries is now £59 ahead of pace')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Open Groceries' }))
    expect(onOpenMonth).toHaveBeenCalledWith('groceries', '2026-11')
    expect(screen.queryByText(/ahead of pace/)).toBeNull()
  })

  it('puts a tipping placing back in To sort with Undo', () => {
    render(<SpendingHarness initial={tipping()} view="sort"/>)
    fireEvent.click(screen.getByRole('button', { name: /^TESCO STORES, £60\.00/ }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Place in Groceries · Joint' }))
    expect(screen.queryByRole('button', { name: /^TESCO STORES, £60\.00/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(screen.getByRole('button', { name: /^TESCO STORES, £60\.00/ })).toBeInTheDocument()
    expect(screen.getByText('TESCO STORES is back in To sort.')).toBeInTheDocument()
  })

  it('puts a waiting row placed from its sheet back in Waiting with Undo (audit 6, waiting/3)', () => {
    const document = tipping()
    const mark = { on: { kind: 'discuss' as const }, note: 'Ours?', at: '2026-11-14T09:00:00Z' }
    document.card!.transactions.find(row => row.id === 'big')!.waiting = mark
    render(<SpendingHarness initial={document} view="transactions"/>)
    fireEvent.click(screen.getByRole('button', { name: /^TESCO STORES, £60\.00/ }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Place in Groceries · Joint' }))
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(screen.getByText('TESCO STORES is back in Waiting.')).toBeInTheDocument()
  })

  it('has no toast when the pot stays on track', () => {
    render(<SpendingHarness view="sort"/>)
    fireEvent.click(screen.getByRole('button', { name: /^CORNER SHOP/ }))
    const dialog = screen.getByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: /^Groceries · Joint/ }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Place in Groceries · Joint' }))
    expect(screen.queryByText(/of pace/)).toBeNull()
    expect(screen.getAllByRole('status')).toHaveLength(1)
  })

  it('puts Left and pace in the desktop select, and the impact under the focused row', () => {
    desktop()
    render(<SpendingHarness initial={tipping()} view="sort"/>)
    const select = screen.getByLabelText('Pot for TESCO STORES')
    expect(within(select).getByRole('option', { name: 'Groceries · Joint · £241.43 left' })).toBeInTheDocument()
    expect(screen.queryByText(/→/)).toBeNull()
    act(() => select.focus())
    const impact = screen.getByText('Groceries: On track → £59 ahead · runs out ~Tue 24 Nov')
    expect(select).toHaveAttribute('aria-describedby', impact.id)
    fireEvent.click(screen.getByRole('button', { name: 'Place TESCO STORES in Groceries · Joint' }))
    expect(screen.getByText('Groceries is now £59 ahead of pace')).toBeInTheDocument()
  })
})

/** Follow-up: choose, then Place, in the sort sheet (board M2). */
describe('Choose, then Place', () => {
  it('starts on the suggestion, and the impact line and Place follow the pot you choose', () => {
    const document = household()
    document.budget.pots.push({ id: 'treats', name: 'Treats', accountId: 'joint' })
    document.card!.transactions.push(tx('big', '2026-11-14', 'TESCO STORES', 6000))
    render(<SpendingHarness initial={document} view="sort"/>)
    fireEvent.click(screen.getByRole('button', { name: /^TESCO STORES, £60\.00/ }))
    const dialog = screen.getByRole('dialog')
    const place = () => within(dialog).getAllByRole('button').find(button => button.classList.contains('sort-place'))!
    expect(place()).toHaveTextContent('Place in Groceries · Joint')
    expect(place()).toHaveAccessibleDescription('Groceries: On track → £59 ahead · runs out ~Tue 24 Nov')
    fireEvent.click(within(dialog).getAllByRole('button', { name: /^Treats · Joint/ })[0]!)
    expect(place()).toHaveTextContent('Place in Treats · Joint')
    expect(within(dialog).getByText('Treats has nothing planned in November')).toBeInTheDocument()
    expect(within(dialog).queryByText(/^Groceries:/)).toBeNull()
  })

  it('says it’s already there, with Place off, until something would change', () => {
    render(<SpendingHarness/>)
    fireEvent.click(screen.getByRole('button', { name: /^TESCO STORES, £72\.76/ }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByRole('button', { name: 'Already in Groceries · Joint' })).toBeDisabled()
    fireEvent.click(within(dialog).getByRole('button', { name: /^Joint/ }))
    expect(within(dialog).getByRole('button', { name: 'Place in Joint' })).toBeEnabled()
  })
})
