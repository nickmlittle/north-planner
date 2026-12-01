// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useEffect, useState } from 'react'
import { decodeBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { planCheckState } from '../domain/planChanges'
import { resolveBudget, type BudgetItem } from '../domain/monthlyBudget'
import { shortAccountLabels } from './budgetLabels'
import { MonthlyBudget } from './MonthlyBudget'
import { planItemLabels } from './planRows'
import { WhatsChanged } from './WhatsChanged'

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.history.replaceState(null, '') })

/** Ada and Ben's plan; December changes one amount, drops one item and adds one. */
function seed(): BudgetDocument {
  const document = decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
  const items = structuredClone(document.budget.snapshots['2026-10']!.items) as BudgetItem[]
  const broadband = items.find(item => item.name === 'Broadband')!
  broadband.amountPence += 500; broadband.entryAmountPence += 500
  items.splice(items.findIndex(item => item.name === 'Water'), 1)
  items.push({ ...items[0]!, id: 'music', name: 'Music streaming', entryAmountPence: 1199, amountPence: 1199, frequency: 'monthly', bill: undefined })
  delete items.at(-1)!.bill
  document.budget.snapshots['2026-12'] = { items }
  return document
}

const store: { latest?: BudgetDocument } = {}
function Live({ initial, fromHome = false, onBack = vi.fn(), onEdit = vi.fn() }: { initial: BudgetDocument; fromHome?: boolean; onBack?: () => void; onEdit?: (item: BudgetItem) => void }) {
  const [document, setDocument] = useState(initial)
  useEffect(() => { store.latest = document }, [document])
  return <WhatsChanged document={document} setDocument={setDocument} month="2026-12" labels={planItemLabels(document, shortAccountLabels(document.budget.accounts, document.household.adults))} today="2026-11-30" fromHome={fromHome} onEdit={onEdit} onAdd={vi.fn()} onEditIncome={vi.fn()} onBack={onBack}/>
}

it('lists what’s new, changed and gone since November, with Edit and Undo (MP2)', () => {
  const onEdit = vi.fn()
  render(<Live initial={seed()} onEdit={onEdit}/>)
  const card = screen.getByRole('region', { name: 'What’s changed since November' })
  const rows = within(card).getAllByRole('listitem').map(row => row.textContent)
  expect(rows).toEqual([expect.stringMatching(/^NewMusic streaming.*£11\.99 a month/), expect.stringMatching(/^ChangedBroadband.*£87\.78 → £92\.78/), expect.stringMatching(/^GoneWater.*£80\.65 → —/)])
  fireEvent.click(within(card).getByRole('button', { name: 'Edit Broadband' }))
  expect(onEdit).toHaveBeenCalledWith(expect.objectContaining({ name: 'Broadband' }))
  fireEvent.click(within(card).getByRole('button', { name: 'Undo: put Water back' }))
  expect(resolveBudget(store.latest!.budget, '2026-12').items.some(item => item.name === 'Water')).toBe(true)
  expect(within(screen.getByRole('region', { name: 'What’s changed since November' })).queryByText('Water')).not.toBeInTheDocument()
  expect(screen.getByRole('region', { name: 'Before and after' })).toHaveTextContent(/November£1,141\.87 over→December£1,\d{3}\.\d{2} over/)
})

it('asks about the month’s renewals and lists the first week’s bills', () => {
  render(<Live initial={seed()}/>)
  const coming = screen.getByRole('region', { name: 'Coming up in December' })
  expect(coming).toHaveTextContent('Renews 6 DecBreakdown coverHas the price changed?')
  expect(coming).toHaveTextContent('Bills due in the first week')
  fireEvent.click(within(coming).getByRole('button', { name: 'Same price' }))
  expect(store.latest!.bills?.renewals['item-11']).toBe('2026-12-06')
  expect(screen.getByRole('region', { name: 'Coming up in December' })).toHaveTextContent('Price checked')
})

it('stores Looks right and, opened from Home, goes back to Home (audit 9) (MP1)', () => {
  const onBack = vi.fn()
  render(<Live initial={seed()} fromHome onBack={onBack}/>)
  expect(screen.getByRole('button', { name: 'Not now' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Looks right' }))
  expect(planCheckState(store.latest!, '2026-12').state).toBe('checked')
  expect(onBack).toHaveBeenCalled()
  // It answered December's renewal too (audit 9, D4), so Breakdown cover isn't asked again.
  expect(store.latest!.bills?.renewals['item-11']).toBe('2026-12-06')
  expect(screen.getByText('December’s plan checked · Breakdown cover: same price')).toBeInTheDocument()
  // Undo takes the check and the answer back.
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
  expect(store.latest!.planChecks).toBeUndefined()
  expect(store.latest!.bills?.renewals['item-11']).toBeUndefined()
})

it('shows the What’s changed switch on Plan for a month that differs, opened on it from Home (audit 9)', () => {
  vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
  window.history.replaceState({ northFromHome: true, northWhatsChanged: true }, '')
  function Plan() { const [document, setDocument] = useState(seed()); return <MonthlyBudget document={document} setDocument={setDocument} view="plan" month="2026-12" today="2026-11-30"/> }
  render(<Plan/>)
  const switcher = screen.getByRole('group', { name: 'Plan view' })
  expect(within(switcher).getByRole('button', { name: 'What’s changed · 3' })).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByRole('button', { name: 'Looks right' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Not now' })).toBeInTheDocument()
  fireEvent.click(within(switcher).getByRole('button', { name: /^All \d+ items$/ }))
  expect(screen.queryByRole('region', { name: 'What’s changed since November' })).not.toBeInTheDocument()
})

it('folds tidy-ups under the changes, and Undo puts a replaced item back as it was', () => {
  const document = seed()
  const items = document.budget.snapshots['2026-12']!.items
  // Rent renamed and re-added (a new id), same account, amount and funding: a tidy-up, not New and Gone.
  const at = items.findIndex(item => item.name === 'Rent')
  items[at] = { ...items[at]!, id: 'rent-2', name: 'Mortgage' }
  render(<Live initial={document}/>)
  const card = screen.getByRole('region', { name: 'What’s changed since November' })
  expect(within(card).getAllByRole('listitem').map(row => row.querySelector('strong')!.textContent)).toEqual(['Music streaming', 'Broadband', 'Water', 'Mortgage'])
  expect(within(card).getByText('1 tidy-up · no change to amounts')).toBeInTheDocument()
  const tidy = within(card).getByRole('list', { name: 'Tidy-ups' })
  expect(tidy).toHaveTextContent('RenamedMortgage')
  expect(tidy).toHaveTextContent('Was Rent')
  fireEvent.click(within(tidy).getByRole('button', { name: 'Undo: put Rent back' }))
  const december = resolveBudget(store.latest!.budget, '2026-12').items
  expect(december.some(item => item.name === 'Mortgage')).toBe(false)
  expect(december.find(item => item.name === 'Rent')?.id).toBe(document.budget.snapshots['2026-10']!.items.find(item => item.name === 'Rent')!.id)
})

it('says “Was” once for a tidy-up that renamed and moved an item (audit 9, §2.7)', () => {
  const document = seed()
  const items = document.budget.snapshots['2026-12']!.items
  // Groceries renamed Food and moved from the Groceries pot to Bills: one "Was", not "Was Groceries · Was Groceries · …".
  const groceries = items.findIndex(item => item.name === 'Groceries')
  items[groceries] = { ...items[groceries]!, name: 'Food', destination: { kind: 'pot', potId: 'bills' } }
  // Subscriptions renamed Apps and moved from Ada's Spending to Bills: both the old name and the old pot.
  const subscriptions = items.findIndex(item => item.name === 'Subscriptions')
  items[subscriptions] = { ...items[subscriptions]!, name: 'Apps', destination: { kind: 'pot', potId: 'bills' } }
  render(<Live initial={document}/>)
  const tidy = within(screen.getByRole('region', { name: 'What’s changed since November' })).getByRole('list', { name: 'Tidy-ups' })
  const was = within(tidy).getAllByRole('listitem').map(row => [row.querySelector('strong')!.textContent, row.querySelector('.changed-amount')!.textContent])
  expect(was).toEqual([['Food', expect.stringMatching(/^Was Groceries · [^·]+$/)], ['Apps', expect.stringMatching(/^Was Subscriptions · Spending · [^·]+$/)]])
})
