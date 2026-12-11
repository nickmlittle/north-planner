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
  render(<Spending document={document} setDocument={() => {}} view="transactions" onSelectView={handlers.onSelectView ?? (() => {})} onSort={() => {}} onOpenCardSettings={() => {}} onOpenStatement={handlers.onOpenStatement} onOpenMonth={handlers.onOpenMonth} today={today}/>)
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

it('the ledger keeps card rows and omits the retired account and bill rows', () => {
  desktop()
  open(baseline(), '2026-12-10')
  const table = screen.getByRole('table', { name: 'Transactions' })
  expect(table.querySelectorAll('.ledger-bill')).toHaveLength(0)
  expect(screen.queryByRole('group', { name: 'Which spending' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'All accounts' })).not.toBeInTheDocument()
  expect(table.querySelectorAll('.transactions-row').length).toBeGreaterThan(0)
  // Each card row: an avatar tinted in its pot's colour, and moved or to move.
  const avatar = table.querySelector<HTMLElement>('.transactions-row .ledger-avatar')!
  expect(avatar.style.background).not.toBe('')
  expect([...table.querySelectorAll('.ledger-moved')].map(cell => cell.textContent)).toEqual(expect.arrayContaining([expect.stringMatching(/^(moved|to move)$/)]))
})
