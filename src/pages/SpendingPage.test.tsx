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
type Props = Partial<Parameters<typeof SpendingScreen>[0]>
const page = (props: Props = {}) => <SpendingScreen document={seed()} setDocument={() => {}} month={(props.today ?? TODAY).slice(0, 7)} onMonthChange={() => {}} onOpenPot={() => {}} onSort={() => {}} today={TODAY} {...props}/>
const DECEMBER = { month: '2026-12', today: '2026-12-09' }
const todo = () => screen.queryByRole('region', { name: 'Things to do' })

describe('Spending’s page', () => {
  it('has the card’s one task, which opens Sort', () => {
    const onSort = vi.fn()
    render(page({ ...DECEMBER, onSort }))
    const task = within(todo()!).getAllByRole('button')
    expect(task.map(button => button.textContent)).toEqual(['Sort 4 new transactionsThen move them into the Amex pot: £140.59 so far'])
    fireEvent.click(task[0]!)
    expect(onSort).toHaveBeenCalledOnce()
  })

  it('has the move as its task once everything is sorted', () => {
    const document = seed()
    for (const row of document.card!.transactions) if (!row.sort && row.kind !== 'payment') row.sort = { lines: [{ amountPence: row.amountPence, destination: { kind: 'pot', potId: 'groceries' } }], by: 'person', at: '2026-12-09T08:00:00Z' }
    render(page({ ...DECEMBER, document }))
    expect(within(todo()!).getByRole('button')).toHaveTextContent(/^Move £[\d,.]+ into the Amex pot/)
  })

  it('has no task, Upload or menu with no card, and keeps the pots', () => {
    const document = seed()
    document.card = undefined
    const onOpenCardSettings = vi.fn()
    render(page({ ...DECEMBER, document, onOpenCardSettings }))
    expect(todo()).toBeNull()
    expect(screen.queryByRole('button', { name: 'Upload' })).toBeNull()
    expect(screen.getByText(/Add your card first/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Set up a card' }))
    expect(onOpenCardSettings).toHaveBeenCalledOnce()
    expect(screen.queryByRole('button', { name: 'More Spending options' })).toBeNull()
    expect(screen.getByRole('button', { name: /^Groceries/ })).toBeInTheDocument()
  })

  it('keeps the task and freshness when there are no tracked pots', () => {
    const document = seed()
    document.card!.pots = Object.fromEntries(document.budget.pots.map(pot => [pot.id, { kind: 'funded-only' as const }]))
    render(page({ ...DECEMBER, document }))
    expect(todo()).toHaveTextContent('Sort 4 new transactions')
    expect(window.document.querySelector('.page-header')).toHaveTextContent(/Spending recorded to \d+ \w+/)
  })

  it('asks for a file when nothing has been uploaded', () => {
    const document = seed()
    Object.assign(document.card!, { transactions: [], statements: {}, moves: [], imports: [] })
    render(page({ document }))
    expect(screen.getByText('Nothing uploaded yet')).toBeInTheDocument()
    expect(screen.queryByText(/to move into the .* pot/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Upload a file' }))
    expect(screen.getByRole('dialog', { name: 'Upload' })).toBeInTheDocument()
  })

  it('shows only the chosen pot’s transactions, and keeps the search when the pot changes', () => {
    const { rerender } = render(page())
    fireEvent.change(screen.getByLabelText('Search transactions'), { target: { value: 'grocer' } })
    rerender(page({ potId: 'groceries' }))
    expect(screen.getByLabelText('Search transactions')).toHaveValue('grocer')
    const rows = [...window.document.querySelectorAll<HTMLElement>('.record .txn')]
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.every(row => row.textContent?.includes('Groceries'))).toBe(true)
    rerender(page())
    expect(screen.getByLabelText('Search transactions')).toHaveValue('grocer')
  })

  it('folds the pots away once one is chosen on a phone, and goes to its filter', () => {
    const { rerender } = render(page({ onOpenPot: () => rerender(page({ potId: 'groceries' })) }))
    const fold = screen.getByRole('button', { name: 'Pots' })
    fireEvent.click(fold)
    expect(fold).toHaveAttribute('aria-expanded', 'true')
    fireEvent.click(screen.getByRole('button', { name: /^Groceries/ }))
    expect(fold).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByRole('button', { name: 'Remove filter: Groceries' })).toHaveFocus()
  })

  it('shows money counted as spent outside the Amex', () => {
    const document = seed()
    if (document.card?.pots.groceries) delete document.card.pots.groceries.checkedBalance
    const expected = potLines(document, '2026-12', '2026-12-09').find(pot => pot.potId === 'groceries')!.monzo!.expected
    const checked = checkPotBalance(document, 'groceries', expected - 1200, new Date('2026-12-09T09:00:00.000Z'), { reason: 'spent-outside' })
    render(page({ ...DECEMBER, document: checked, potId: 'groceries' }))
    expect(screen.getByRole('button', { name: /^Groceries.*includes £12\.00 spent outside the Amex/i })).toBeInTheDocument()
  })

  it('adds a transaction from the ⋯ menu', () => {
    render(page())
    fireEvent.click(screen.getByRole('button', { name: 'More Spending options' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Add a transaction' }))
    expect(screen.getByRole('dialog', { name: 'Add a transaction' })).toBeInTheDocument()
  })

  it('says how each pot ended an earlier month, and picks the month from its heading', () => {
    const onMonthChange = vi.fn()
    render(page({ month: '2026-11', today: '2026-12-09', onMonthChange }))
    expect(screen.getByRole('button', { name: /^Groceries/ })).toHaveTextContent(/£[\d,.]+ (left|over)£[\d,.]+ of £[\d,.]+ spent/)
    fireEvent.click(screen.getByRole('button', { name: 'November' }))
    expect(screen.getByRole('menuitem', { name: 'November 2026' })).toHaveAttribute('aria-current', 'true')
    fireEvent.click(screen.getByRole('menuitem', { name: 'December 2026' }))
    expect(onMonthChange).toHaveBeenCalledWith('2026-12')
  })
})

describe('Spending’s pots by owner', () => {
  const december = (document = seed()) => render(page({ ...DECEMBER, document }))
  const panel = () => within(window.document.querySelector<HTMLElement>('.pots-panel')!)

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
    expect(groceries.getAttribute('aria-label')).toMatch(/^Groceries, (Yours|Joint|Ada’s|Ben’s), (Up to )?£[\d,]+\.\d\d left/)
    expect(groceries).toHaveTextContent(/£[\d,]+\.\d\d left/)
    const spendings = panel().getAllByRole('button').map(button => button.getAttribute('aria-label') ?? '').filter(name => name.startsWith('Spending'))
    expect(new Set(spendings).size).toBe(spendings.length)
  })

  it('Needs owner: a heading, a Set owner link to the accounts, and no owner in the pot’s button name', () => {
    const document = seed()
    for (const account of document.budget.accounts) account.ownerPersonIds = account.id === 'ben' ? [] : account.ownerPersonIds
    const onOpenTarget = vi.fn()
    render(page({ ...DECEMBER, document, onOpenTarget }))
    expect(panel().getByRole('heading', { level: 3, name: 'Needs owner' })).toBeInTheDocument()
    const names = within(panel().getByRole('list', { name: 'Needs owner' })).getAllByRole('button').map(button => button.getAttribute('aria-label') ?? '')
    expect(names.length).toBeGreaterThan(0)
    for (const name of names) expect(name).toMatch(/^[^,]+, (Up to )?£/)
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

describe('a pot’s line', () => {
  const line = (kind: PotLine['kind'], answer: PotLine['answer'], tone: PotLine['tone'] = 'on-track'): PotLine => ({ potId: 'p', kind, answer, tone, checkedSincePayday: false, owner: 'joint' })
  it('says spare after the bills due before payday, what a save-up pot holds and got, and a funded pot’s money in', () => {
    expect(potLineText(line('carry', { spare: 34840, billsDue: 41400 }), '2026-12')).toBe('£348.40 spare after £414.00 due before payday')
    expect(potLineText(line('tracked', { left: 6000 }, 'not-started'), '2026-12')).toBe('£60.00 left · nothing spent yet')
    expect(potLineText(line('tracked', { left: -2410 }, 'over'), '2026-12')).toBe('£24.10 over')
  })
})
