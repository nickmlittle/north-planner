// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { decodeBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { householdState } from '../domain/householdState'
import { Spending } from './Spending'

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear() })

/** The baseline household (Ada and Ben, example figures), with the Amex pot. */
const baseline = (): BudgetDocument => decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
const desktop = () => vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))

function open(document: BudgetDocument, today: string, handlers: { onSelectView?: (view: string) => void; onOpenStatement?: (key: string | null) => void; onOpenMonth?: (pot: string | null, month: string) => void } = {}) {
  render(<Spending document={document} setDocument={() => {}} view="transactions" onSelectView={handlers.onSelectView ?? (() => {})} onOpenCardSettings={() => {}} onOpenStatement={handlers.onOpenStatement} onOpenMonth={handlers.onOpenMonth} today={today}/>)
}

it('opens with Home’s Amex row word for word: the status line, then one row per bill in play (K1, C5)', () => {
  const document = baseline()
  const onOpenStatement = vi.fn(), onSelectView = vi.fn(), onOpenMonth = vi.fn()
  open(document, '2026-12-10', { onOpenStatement, onSelectView, onOpenMonth })
  const lead = screen.getByRole('region', { name: 'Amex now' })
  const home = householdState(document, '2026-12-10').rows.amex!
  expect(within(lead).getByText(home.lines[0]!)).toHaveClass('amex-lead-status')
  const bills = within(lead).getAllByRole('listitem').map(row => row.textContent)
  expect(bills).toEqual(home.lines.slice(1))
  expect(bills).toEqual(['October · £646.88 to pay · due Wed 18 Nov', expect.stringMatching(/^November · £[\d,.]+ in the pot/), expect.stringMatching(/^December · £[\d,.]+ in the pot/)])
  // A bill row opens its page; Paid bills and the Amex pot are links.
  fireEvent.click(within(lead).getByRole('button', { name: /^November · / }))
  expect(onOpenStatement).toHaveBeenCalledWith('amex:2026-11-24')
  fireEvent.click(within(lead).getByRole('button', { name: 'Paid bills' }))
  expect(onSelectView).toHaveBeenCalledWith('statements')
  fireEvent.click(within(lead).getByRole('button', { name: 'The Amex pot' }))
  expect(onOpenMonth).toHaveBeenCalledWith('amex-pot', '2026-12')
  // No tabs, and no statement wording in the header.
  expect(screen.queryAllByRole('tab')).toEqual([])
  expect(window.document.querySelector('.page-header')).not.toHaveTextContent(/statement/i)
})

it('the ledger: All accounts adds the bills that went out on their day; Amex only is the card’s rows', () => {
  desktop()
  open(baseline(), '2026-12-10')
  const table = screen.getByRole('table', { name: 'Transactions' })
  const bills = () => table.querySelectorAll('.ledger-bill').length
  const cardRows = table.querySelectorAll('.transactions-row').length
  expect(bills()).toBeGreaterThan(0)
  // Each bill names its pot and says it's a bill.
  expect([...table.querySelectorAll('.ledger-bill td:nth-child(2)')].every(cell => / · bill$/.test(cell.textContent!))).toBe(true)
  fireEvent.click(within(screen.getByRole('group', { name: 'Which spending' })).getByRole('button', { name: 'Amex only' }))
  expect(bills()).toBe(0)
  expect(table.querySelectorAll('.transactions-row')).toHaveLength(cardRows)
  // Each card row: an avatar tinted in its pot's colour, and moved or to move.
  const avatar = table.querySelector<HTMLElement>('.transactions-row .ledger-avatar')!
  expect(avatar.style.background).not.toBe('')
  expect([...table.querySelectorAll('.ledger-moved')].map(cell => cell.textContent)).toEqual(expect.arrayContaining([expect.stringMatching(/^(moved|to move)$/)]))
})
