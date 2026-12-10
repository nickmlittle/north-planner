// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { useState } from 'react'
import { afterEach, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { decodeBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { savePotKind } from '../domain/potKinds'
import { potLines } from '../domain/sectionsModel'
import { cardTracker } from '../domain/cardTracker'
import { CheckPots } from './CheckPots'

afterEach(cleanup)

// jsdom has no matchMedia, so this is the phone layout. Wed 11 Nov; the last pay landed Wed 28 Oct.
const seed = () => decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
const TODAY = '2026-11-11'

function Harness({ initial, person, potId, onChange = () => {} }: { initial: BudgetDocument; person: string; potId?: string; onChange?: (document: BudgetDocument) => void }) {
  const [document, setDocument] = useState(initial)
  return <CheckPots document={document} person={person} {...potId ? { potId } : {}} today={TODAY} now={() => new Date('2026-11-11T09:00:00.000Z')}
    setDocument={update => setDocument(current => { const next = typeof update === 'function' ? update(current) : update; onChange(next); return next })}/>
}

it('shows your own accounts, the other person’s as one line, and Everything matches closes an account (C8)', () => {
  let saved: BudgetDocument | undefined
  render(<Harness initial={savePotKind(seed(), 'ben-spend', 'carries-over')} person="ben" onChange={next => { saved = next }}/>)
  expect(screen.getByRole('heading', { level: 2, name: 'Nationwide Ben' })).toBeInTheDocument()
  expect(screen.queryByRole('heading', { level: 2, name: 'Monzo Joint' })).not.toBeInTheDocument()
  expect(screen.getByText(/^Ada’s pots · \d+ of \d+ checked · Ada’s to check$/)).toBeInTheDocument()
  // A pot North has no figure for is typed first.
  const account = screen.getByRole('region', { name: 'Nationwide Ben' })
  expect(within(account).queryByRole('button', { name: /matches/ })).not.toBeInTheDocument()
  fireEvent.change(within(account).getByLabelText('Spending in Nationwide'), { target: { value: '42.50' } })
  expect(within(account).getByText('First check')).toBeInTheDocument()
  fireEvent.click(within(account).getByRole('button', { name: 'Everything matches · 1' }))
  expect(cardTracker(saved!).pots['ben-spend']!.checkedBalance).toEqual({ pence: 4250, at: '2026-11-11T09:00:00.000Z', by: 'ben' })
  // Ben's pots are all checked since payday: the page is the record.
  expect(screen.getByRole('region', { name: 'Checked' })).toHaveTextContent(/^Checked Wed 11 Nov · Monzo Joint \d of 4 · Starling Ada 0 of 1 · Nationwide Ben 1 ✓ · .+/)
  fireEvent.click(screen.getByRole('button', { name: 'Check again' }))
  expect(screen.getByRole('region', { name: 'Nationwide Ben' })).toHaveTextContent(/1 pot matches Nationwide · Wed 11 Nov/)
})

it('asks for a first balance when a migrated plan has no reliable start', () => {
  const document = seed()
  document.budget.importedBaseline = document.budget.snapshots['2026-10']!.items
  document.budget.snapshots = {}
  document.card!.pots['ben-spend'] = {}
  let saved: BudgetDocument | undefined
  render(<Harness initial={document} person="ben" onChange={next => { saved = next }}/>)
  const account = screen.getByRole('region', { name: 'Nationwide Ben' })
  expect(within(account).queryByRole('button', { name: /matches/ })).not.toBeInTheDocument()
  fireEvent.change(within(account).getByLabelText('Spending in Nationwide'), { target: { value: '42.50' } })
  expect(within(account).getByText('First check')).toBeInTheDocument()
  fireEvent.click(within(account).getByRole('button', { name: 'Everything matches · 1' }))
  expect(cardTracker(saved!).pots['ben-spend']!.checkedBalance?.pence).toBe(4250)
})

it('checks a newly tracked spending pot against North’s expected balance', () => {
  const document = seed()
  const expected = potLines(document, '2026-11', TODAY).find(line => line.potId === 'ben-spend')!.monzo!.expected
  let saved: BudgetDocument | undefined
  render(<Harness initial={document} person="ben" onChange={next => { saved = next }}/>)
  const account = screen.getByRole('region', { name: 'Nationwide Ben' })
  fireEvent.click(within(account).getByRole('button', { name: 'Everything matches · 1' }))
  expect(cardTracker(saved!).pots['ben-spend']!.checkedBalance).toEqual({ pence: expected, at: '2026-11-11T09:00:00.000Z', by: 'ben' })
})

it('North has includes the Amex’s share to move; a gap offers Top up, Explain and Leave it, and Explain is kept', () => {
  let saved: BudgetDocument | undefined
  render(<Harness initial={seed()} person="ada" onChange={next => { saved = next }}/>)
  const joint = screen.getByRole('region', { name: 'Monzo Joint' })
  const groceries = within(joint).getByLabelText('Groceries in Monzo').closest<HTMLElement>('[role=row]')!
  expect(groceries.querySelector('.check-north')).toHaveTextContent(/^£[\d,.]+(£[\d,.]+ left \+ |with )£[\d,.]+ to move$/)
  fireEvent.change(within(groceries).getByLabelText('Groceries in Monzo'), { target: { value: '1' } })
  expect(within(groceries).getByText(/^£[\d,.]+ less in Monzo$/)).toBeInTheDocument()
  expect(within(groceries).getByRole('button', { name: 'Top up' })).toBeInTheDocument()
  expect(within(groceries).getByRole('button', { name: 'Leave it' })).toBeInTheDocument()
  // Everything else matches leaves the gap and the main balance (no figure yet).
  expect(within(joint).getByRole('button', { name: 'Everything else matches · 1' })).toBeInTheDocument()
  fireEvent.click(within(groceries).getByRole('button', { name: 'Explain' }))
  fireEvent.click(within(groceries).getByRole('button', { name: 'Spent from it outside the Amex' }))
  fireEvent.click(within(groceries).getByRole('button', { name: 'Save the reason' }))
  expect(cardTracker(saved!).pots.groceries!.checkedBalance).toEqual({ pence: 100, at: '2026-11-11T09:00:00.000Z', reason: 'spent-outside', by: 'ada' })
  expect(within(screen.getByRole('region', { name: 'Monzo Joint' })).getByText(/Explained · Spent from it outside the Amex/)).toBeInTheDocument()
})

it('a pot page’s Check › opens just that pot', () => {
  render(<Harness initial={seed()} person="ada" potId="holidays"/>)
  expect(screen.getByText(/^Just Holidays ·/)).toBeInTheDocument()
  expect(screen.getAllByRole('row').filter(row => row.querySelector('input'))).toHaveLength(1)
  fireEvent.click(screen.getByRole('button', { name: 'All your pots' }))
  expect(screen.getByRole('heading', { level: 2, name: 'Starling Ada' })).toBeInTheDocument()
})
