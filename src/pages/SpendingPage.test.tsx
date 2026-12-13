// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { decodeBudgetDocument } from '../domain/budgetDocument'
import { checkPotBalance } from '../domain/potBalances'
import { potLines, type PotLine } from '../domain/sectionsModel'
import { SpendingScreen } from './SpendingScreen'
import { potLineText } from './spendingPageRows'

afterEach(() => { cleanup(); window.localStorage.clear() })

const seed = () => decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
const TODAY = '2026-11-11'
const page = (props: { onOpenTarget?: (target: unknown) => void; onOpenPot?: (potId: string | null, month?: string) => void; onSort?: () => void } = {}) =>
  <SpendingScreen document={seed()} setDocument={() => {}} month="2026-11" onMonthChange={() => {}} onOpenPot={props.onOpenPot ?? (() => {})} onSort={props.onSort ?? (() => {})} onOpenTarget={props.onOpenTarget} today={TODAY}/>

describe('Spending’s page (sections plan §1.4, PR 9)', () => {
  it('shows the two loop lines only when there is something to do', () => {
    render(<SpendingScreen document={seed()} setDocument={() => {}} month="2026-12" onMonthChange={() => {}} onOpenPot={() => {}} onSort={() => {}} today="2026-12-09"/>)
    expect(screen.getByText('4 to sort')).toBeInTheDocument()
    expect(screen.getByText('£140.59 to move into the Amex pot')).toBeInTheDocument()
  })

  it('opens Sort from either card loop line', () => {
    const onSort = vi.fn()
    render(<SpendingScreen document={seed()} setDocument={() => {}} month="2026-12" onMonthChange={() => {}} onOpenPot={() => {}} onSort={onSort} today="2026-12-09"/>)
    fireEvent.click(screen.getByRole('button', { name: /4 to sortSort/ }))
    fireEvent.click(screen.getByRole('button', { name: /£140\.59 to move into the Amex potMove/ }))
    expect(onSort).toHaveBeenCalledTimes(2)
  })

  it('has no loop lines and no Upload with no card', () => {
    const document = seed()
    document.card = undefined
    const onOpenCardSettings = vi.fn()
    render(<SpendingScreen document={document} setDocument={() => {}} month="2026-12" onMonthChange={() => {}} onOpenPot={() => {}} onOpenCardSettings={onOpenCardSettings} onSort={() => {}} today="2026-12-09"/>)
    expect(screen.queryByText(/to sort/)).toBeNull()
    expect(screen.queryByRole('button', { name: 'Upload' })).toBeNull()
    expect(screen.getByText(/Add your card first/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Set up a card' }))
    expect(onOpenCardSettings).toHaveBeenCalledOnce()
    expect(screen.queryByRole('button', { name: 'Missing one? Add a transaction' })).toBeNull()
  })

  it('keeps loop lines and freshness when there are no Tracked pots', () => {
    const document = seed()
    document.card!.pots = Object.fromEntries(document.budget.pots.map(pot => [pot.id, { kind: 'funded-only' as const }]))
    render(<SpendingScreen document={document} setDocument={() => {}} month="2026-12" onMonthChange={() => {}} onOpenPot={() => {}} onSort={() => {}} today="2026-12-09"/>)
    expect(screen.getByText('4 to sort')).toBeInTheDocument()
    expect(screen.getByText('£140.59 to move into the Amex pot')).toBeInTheDocument()
    expect(screen.getByText(/Up to .*Nov/)).toBeInTheDocument()
  })

  it('shows neither loop line when there is nothing to sort or move', () => {
    const document = seed()
    document.card!.transactions = []
    document.card!.statements = {}
    document.card!.moves = []
    render(<SpendingScreen document={document} setDocument={() => {}} month="2026-11" onMonthChange={() => {}} onOpenPot={() => {}} onSort={() => {}} today={TODAY}/>)
    expect(window.document.querySelector('.spending-loop')).toBeNull()
    expect(screen.queryByText(/to sort/)).toBeNull()
    expect(screen.queryByText(/to move into the .* pot/)).toBeNull()
  })

  it('filters the transactions by a clicked pot and shows its chip', () => {
    render(page())
    fireEvent.click(screen.getByRole('button', { name: /^Groceries/ }))
    expect(screen.getByRole('button', { name: 'Remove filter: Groceries' })).toBeInTheDocument()
    const rows = [...window.document.querySelectorAll<HTMLElement>('[data-transaction]')]
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.every(row => row.textContent?.toLowerCase().includes('groceries'))).toBe(true)
  })

  it('preserves search and quick filters when a pot filter is added and removed', () => {
    render(page())
    const search = screen.getByLabelText('Search transactions')
    const toSort = screen.getByRole('button', { name: 'To sort' })
    fireEvent.change(search, { target: { value: 'tesco' } })
    fireEvent.click(toSort)
    fireEvent.click(screen.getByRole('button', { name: /^Groceries/ }))
    expect(screen.getByLabelText('Search transactions')).toHaveValue('tesco')
    expect(screen.getByRole('button', { name: 'To sort' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Remove filter: Groceries' }))
    expect(screen.getByLabelText('Search transactions')).toHaveValue('tesco')
    expect(screen.getByRole('button', { name: 'To sort' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('has quick filters To sort, Waiting and Expecting back', () => {
    render(page())
    const toSort = screen.getByRole('button', { name: 'To sort' })
    const waiting = screen.getByRole('button', { name: 'Waiting' })
    const expectingBack = screen.getByRole('button', { name: 'Expecting back' })
    fireEvent.click(toSort)
    expect(toSort).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(waiting)
    expect(waiting).toHaveAttribute('aria-pressed', 'true')
    expect(toSort).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(expectingBack)
    expect(expectingBack).toHaveAttribute('aria-pressed', 'true')
  })

  it('shows money counted as spent outside the Amex', () => {
    const document = seed()
    if (document.card?.pots.groceries) delete document.card.pots.groceries.checkedBalance
    const expected = potLines(document, '2026-12', '2026-12-09').find(pot => pot.potId === 'groceries')!.monzo!.expected
    const checked = checkPotBalance(document, 'groceries', expected - 1200, new Date('2026-12-09T09:00:00.000Z'), { reason: 'spent-outside' })
    render(<SpendingScreen document={checked} setDocument={() => {}} month="2026-12" onMonthChange={() => {}} onOpenPot={() => {}} onSort={() => {}} today="2026-12-09"/>)
    const potButton = screen.getByRole('button', { name: /^Groceries/ })
    fireEvent.click(potButton)
    expect(screen.getByRole('button', { name: /includes £12\.00 spent outside the Amex/ })).toBeInTheDocument()
  })

  it('has no Bills and savings, Your pots, Amex lead, or All accounts switch', () => {
    render(page())
    expect(screen.queryByRole('heading', { name: 'Bills and savings' })).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Your pots' })).toBeNull()
    expect(screen.queryByText(/In the Amex pot/)).toBeNull()
    expect(screen.queryByRole('tab', { name: 'All accounts' })).toBeNull()
  })

  it('opens the manual transaction sheet from the footer link', () => {
    render(page())
    fireEvent.click(screen.getByRole('button', { name: 'Missing one? Add a transaction' }))
    expect(screen.getByRole('dialog', { name: 'Add a transaction' })).toBeInTheDocument()
  })

  it('shows every tracked pot in the pots panel and uses the same page for an earlier month', () => {
    render(page())
    const pots = within(screen.getByRole('region', { name: 'Pots' }))
    expect(pots.getAllByRole('button').length).toBeGreaterThanOrEqual(2)
    expect(screen.getAllByText(/^Up to /)).toHaveLength(1)
    cleanup()
    render(<SpendingScreen document={seed()} setDocument={() => {}} month="2026-10" onMonthChange={() => {}} onOpenPot={() => {}} onSort={() => {}} today={TODAY}/>)
    expect(screen.getByRole('heading', { level: 1, name: 'Spending' })).toBeInTheDocument()
    expect(screen.getByRole('list', { name: 'Your pots' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Next month' })).toBeInTheDocument()
  })
})

describe('Spending’s pots by owner', () => {
  const december = (document = seed()) => render(<SpendingScreen document={document} setDocument={() => {}} month="2026-12" onMonthChange={() => {}} onOpenPot={() => {}} onSort={() => {}} today="2026-12-09"/>)
  const panel = () => within(screen.getByRole('region', { name: 'Pots' }))

  it('groups the pots under owner headings, each a labelled list; one group shows no heading', () => {
    december()
    const headings = panel().queryAllByRole('heading', { level: 3 }).map(node => node.textContent!)
    expect(headings.length).toBeGreaterThanOrEqual(2)
    for (const heading of headings) expect(panel().getByRole('list', { name: heading })).toBeInTheDocument()
    cleanup()
    const document = seed()
    for (const account of document.budget.accounts) account.ownerPersonIds = ['ada', 'ben']
    december(document)
    expect(panel().queryAllByRole('heading', { level: 3 })).toEqual([])
    expect(panel().getAllByRole('listitem')).toHaveLength(4)
  })

  it('shows each pot’s figure as trailing text and names the owner in the button', () => {
    december()
    const groceries = panel().getAllByRole('button').find(button => button.getAttribute('aria-label')?.startsWith('Groceries') === true)!
    expect(groceries.getAttribute('aria-label')).toMatch(/^Groceries, (You|Joint|Ada|Ben): £[\d,]+\.\d\d left/)
    expect(groceries).toHaveTextContent(/£[\d,]+\.\d\d left/)
    const spendings = panel().getAllByRole('button').map(button => button.getAttribute('aria-label') ?? '').filter(name => name.startsWith('Spending'))
    expect(new Set(spendings).size).toBe(spendings.length)
  })

  it('Needs owner: a heading, a Set owner link to the accounts, and no owner in the pot’s button name', () => {
    const document = seed()
    for (const account of document.budget.accounts) account.ownerPersonIds = account.id === 'ben' ? [] : account.ownerPersonIds
    const onOpenTarget = vi.fn()
    render(<SpendingScreen document={document} setDocument={() => {}} month="2026-12" onMonthChange={() => {}} onOpenPot={() => {}} onSort={() => {}} onOpenTarget={onOpenTarget} today="2026-12-09"/>)
    expect(panel().getByRole('heading', { level: 3, name: 'Needs owner' })).toBeInTheDocument()
    const names = within(panel().getByRole('list', { name: 'Needs owner' })).getAllByRole('button').map(button => button.getAttribute('aria-label') ?? '')
    expect(names.length).toBeGreaterThan(0)
    for (const name of names) expect(name).toMatch(/^[^,]+: /)
    fireEvent.click(panel().getByRole('button', { name: /^Set owner/ }))
    expect(onOpenTarget).toHaveBeenLastCalledWith({ view: 'settings', section: 'accounts' })
  })

  it('Needs owner: a lone Needs owner group still gets its heading', () => {
    const document = seed()
    for (const account of document.budget.accounts) account.ownerPersonIds = []
    december(document)
    expect(panel().getAllByRole('heading', { level: 3 }).map(node => node.textContent)).toEqual(['Needs owner'])
  })
})

describe('a pot’s line (§1.4)', () => {
  const line = (kind: PotLine['kind'], answer: PotLine['answer'], tone: PotLine['tone'] = 'on-track'): PotLine => ({ potId: 'p', kind, answer, tone, checkedSincePayday: false, owner: 'joint' })
  it('says spare after the bills due before payday, what a save-up pot holds and got, and a funded pot’s money in', () => {
    expect(potLineText(line('carry', { spare: 34840, billsDue: 41400 }), '2026-12')).toBe('£348.40 spare after £414.00 due before payday')
    expect(potLineText(line('tracked', { left: 6000 }, 'not-started'), '2026-12')).toBe('£60.00 left · nothing spent yet')
    expect(potLineText(line('tracked', { left: -2410 }, 'over'), '2026-12')).toBe('£24.10 over')
  })
})
