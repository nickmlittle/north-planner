// @vitest-environment jsdom
// The bank can't be reached: Home and a pot say so and since when, and nothing gives an amount to move. Then what a short pot's Find does once the bank makes the move.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen } from '@testing-library/react'
import type { BudgetDocument } from '../domain/budgetDocument'
import type { AccountData } from '../domain/accountData'
import type { Bank } from '../state/bank'
import { bankPair } from '../test/bank'
import { baselineDocument } from '../test/baseline'
import { bankData, JOINT_POTS } from '../test/linkedHousehold'
import { Home } from './Home'
import { renderLinked } from './linkedBank.testkit'
import { PotSheet } from './PotSheet'
import { SortPage } from './SortPage'

const TODAY = '2026-12-09', local = (time: string, day = TODAY) => new Date(`${day}T${time}:00`).toISOString()
const NOW = local('10:30'), GOOD = local('10:12')
const LOST: Partial<Bank> = { refresh: 'failed', lastGoodAt: () => local('08:12') }, FOUND: Partial<Bank> = { refresh: 'idle', lastGoodAt: () => GOOD }
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date', 'performance'] }); vi.setSystemTime(new Date(NOW)) })
afterEach(() => { cleanup(); vi.useRealTimers(); window.localStorage.clear() })
const read = (moves: AccountData['moves'] = [], pence = 400000, pots = JOINT_POTS) => bankData(moves, { at: GOOD, pence, pots })
const noop = () => {}
function sorted(): BudgetDocument {
  const document = baselineDocument()
  document.card!.transactions = document.card!.transactions.filter(row => row.sort)
  return document
}
const pot = (potId: string, data: AccountData, bank: Partial<Bank>, find = false) => renderLinked(baselineDocument(), data, TODAY, (document, setDocument) =>
  <PotSheet document={document} setDocument={setDocument} potId={potId} month="2026-12" today={TODAY} onClose={noop} onTransactions={noop} onToast={noop} onCheck={noop} find={find}/>, { bank })

it('says so under Home’s date, and with the day once it’s an earlier one', () => {
  const page = renderLinked(sorted(), read(), TODAY, (document, setDocument) => <Home document={document} setDocument={setDocument} today={TODAY} onOpen={noop}/>, { bank: FOUND })
  expect(screen.queryByText(/Can’t reach/)).not.toBeInTheDocument()
  page.set({ bank: LOST })
  expect(screen.getByText('Can’t reach Made-up bank, last checked 08:12')).toBeInTheDocument()
  page.set({ bank: { lastGoodAt: () => local('21:40', '2026-12-08') } })
  expect(screen.getByText('Can’t reach Made-up bank, last checked 08/12 21:40')).toBeInTheDocument()
})

it('says so in a spending pot, which may have less', () => {
  const page = pot('groceries', read(), LOST)
  expect(screen.getByText('Can’t reach Made-up bank, last checked 08:12, so Groceries may have less.')).toBeInTheDocument()
  page.set({ bank: FOUND })
  expect(screen.queryByText(/Can’t reach|may have less/)).not.toBeInTheDocument()
})

it('says when a linked bills pot was checked, or since when it can’t be', () => {
  const page = pot('bills', read(), FOUND)
  expect(screen.getByRole('list', { name: 'How this adds up' })).toHaveTextContent('In BillsChecked 10:12£4,000.00')
  page.set({ bank: LOST })
  expect(screen.getByRole('list', { name: 'How this adds up' })).toHaveTextContent('In BillsCan’t reach Made-up bank, last checked 08:12£4,000.00')
})

it('says nothing of it in a pot that isn’t linked', () => {
  pot('groceries', read([], 400000, ['holidays']), LOST)
  expect(screen.queryByText(/Can’t reach/)).not.toBeInTheDocument()
})

it('has no amount to find for a short pot while the bank can’t be reached', () => {
  const page = pot('bills', read([], 100), LOST)
  expect(screen.getByText(/ short$/)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /^Find/ })).not.toBeInTheDocument()
  page.set({ bank: FOUND })
  expect(screen.getByRole('button', { name: /^Find £/ })).toBeInTheDocument()
})

it('has only the amount to copy for money between linked pots, and shows the pot covered once the bank does', () => {
  const all = read(), data = { ...all, readings: all.readings.map(row => row.sourceId === 'source-bills' ? { ...row, pence: 100 } : row) }
  const page = pot('bills', data, FOUND, true), before = page.saved
  const source = screen.getByRole('combobox', { name: 'Take it from' })
  fireEvent.change(source, { target: { value: 'pot:emergency' } })
  expect(screen.getByRole('button', { name: /^I’ve moved £/ })).toBeInTheDocument()
  fireEvent.change(source, { target: { value: 'pot:groceries' } })
  expect(screen.queryByRole('button', { name: /^I’ve moved/ })).not.toBeInTheDocument()
  // Copied, so the amount is held as it was shown.
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: async () => {} } })
  for (const copy of screen.getAllByRole('button', { name: /^Copy £/ })) fireEvent.click(copy)
  page.set({ data: read(bankPair('found', 'groceries', 'bills', 50000, GOOD), 400000) })
  expect(screen.queryByRole('button', { name: /^Copy £/ })).not.toBeInTheDocument()
  expect(screen.getByText(/^Covered/)).toBeInTheDocument()
  expect(page.saved).toBe(before)
  vi.unstubAllGlobals()
})

it('gives no amount to move on Sort, and says why', () => {
  const sort = (document: BudgetDocument) => renderLinked(document, read(), TODAY, (shown, setDocument) => <SortPage document={shown} setDocument={setDocument} onOpenCardSettings={noop} today={TODAY} onMoves={noop}/>, { bank: FOUND })
  const done = sort(sorted())
  expect(screen.getByText(/^Move £140.59/)).toBeInTheDocument()
  done.set({ bank: LOST })
  expect(screen.queryByText(/Move £|to move into|up to date/)).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Make the moves' })).not.toBeInTheDocument()
  expect(screen.getByText('Can’t reach Made-up bank, last checked 08:12.')).toBeInTheDocument()
  cleanup()
  const open = sort(baselineDocument())
  expect(screen.getByText(/to move into the Amex pot$/)).toBeInTheDocument()
  open.set({ bank: LOST })
  expect(screen.queryByText(/to move into|once .* placed/)).not.toBeInTheDocument()
  expect(screen.getByText('Can’t reach Made-up bank, last checked 08:12.')).toBeInTheDocument()
})
