// @vitest-environment jsdom
// Moves once the Amex pot is linked: the bank shows what has moved, and only a pot North can't see is ticked by hand.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { bankPair } from '../test/bank'
import { baselineDocument } from '../test/baseline'
import { bankData, JOINT_POTS } from '../test/linkedHousehold'
import type { Bank } from '../state/bank'
import { MovesPage } from './MovesPage'
import { renderLinked } from './linkedBank.testkit'

const TODAY = '2026-12-09', at = (hour: number, minute: number) => new Date(2026, 11, 9, hour, minute).toISOString(), NOW = new Date(at(9, 50))
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW) })
afterEach(() => { cleanup(); vi.useRealTimers(); window.localStorage.clear() })

const moved = (id: string, from: string, pence: number, minute = 41) => bankPair(id, from, 'amex-pot', pence, at(9, minute))
const read = (moves = [] as ReturnType<typeof bankPair>, pots = JOINT_POTS) => bankData(moves, { at: at(9, 45), pots })
const onDone = vi.fn()
const open = (data = read(), bank: Partial<Bank> = {}, saved = baselineDocument()) =>
  renderLinked(saved, data, TODAY, (document, setDocument) => <MovesPage document={document} setDocument={setDocument} onDone={onDone} today={TODAY} now={() => NOW}/>, { bank })
const row = (text: string) => screen.getByText(text).closest('li')!
const buttons = (text: string) => within(row(text)).queryAllByRole('button').map(button => button.textContent)
const group = (name: string) => screen.getByRole('group', { name })

it('has nothing to tick for a linked pot, and says who does', () => {
  open()
  expect(screen.getByText('Move £140.59 into the Amex pot')).toBeInTheDocument()
  expect(buttons('£62.40 from Groceries')).toEqual(['Copy £62.40'])
  expect(group('Monzo Joint')).toHaveTextContent('Same account as the Amex pot. North ticks these when Made-up bank shows them.')
  expect(group('Nationwide Ben')).toHaveTextContent('By bank transfer, straight into the Amex pot')
  expect(group('Nationwide Ben')).not.toHaveTextContent('North ticks')
  expect(buttons('£58.20 from Spending')).toContain('Sent it')
  expect(screen.queryByRole('button', { name: /^Sent (all|both|the)/ })).not.toBeInTheDocument()
})

it('ticks what the bank shows, with what’s left in the lead, and what was moved early beside it', () => {
  const page = open()
  page.set({ data: read([...moved('g', 'groceries', 2000), ...moved('b', 'bills', 1999), ...moved('h', 'holidays', 3000, 42)]) })
  expect(screen.getByText('Move £100.60 into the Amex pot')).toBeInTheDocument()
  expect(screen.getByText('What 2 Amex rows took from your pots')).toBeInTheDocument()
  expect(row('£42.40 more from Groceries')).toHaveTextContent('£20.00 moved 09:41')
  expect(row('£19.99 from Bills')).toHaveTextContent('Moved 09:41')
  expect(buttons('£19.99 from Bills')).toEqual([])
  expect(row('£30.00 from Holidays')).toHaveTextContent('Moved 09:42 · waiting for purchases to be sorted')
  expect(group('Monzo Joint')).toHaveTextContent('North ticks this when Made-up bank shows it.')
  expect(page.saved).toEqual(baselineDocument())
})

it('ticks the unlinked one by hand, and is done when the bank has the rest', () => {
  const page = open()
  fireEvent.click(within(row('£58.20 from Spending')).getByRole('button', { name: 'Sent it' }))
  expect(JSON.stringify(page.saved)).not.toContain('bank:')
  page.set({ data: read([...moved('g', 'groceries', 6240), ...moved('b', 'bills', 1999)]) })
  expect(screen.getByText('£140.59 moved into the Amex pot')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Done' }))
  expect(onDone).toHaveBeenCalledWith({ text: 'Moved £140.59' })
})

it('gives no amount from a linked pot while the bank can’t be reached', () => {
  open(read(), { refresh: 'failed', lastGoodAt: () => at(8, 12) })
  expect(screen.getByText('Can’t reach Made-up bank, last checked 08:12.')).toBeInTheDocument()
  expect(screen.getByText('Move £58.20 into the Amex pot')).toBeInTheDocument()
  expect(screen.queryByText(/from Groceries/)).not.toBeInTheDocument()
})

it('says so when that leaves nothing to show', () => {
  open(read([], [...JOINT_POTS, 'ben-spend']), { refresh: 'failed', lastGoodAt: (id?: string) => id === 'ben-spend' ? at(9, 45) : at(8, 12) })
  expect(screen.getByText('Can’t reach Made-up bank, last checked 08:12')).toBeInTheDocument()
  expect(screen.queryByText('Nothing to move')).not.toBeInTheDocument()
})

it('asks the bank as it opens', () => {
  const update = vi.fn(async () => 'good' as const)
  open(read(), { update })
  expect(update).toHaveBeenCalledTimes(1)
})

it('says a pot that holds less than it owes the Amex pot is short, as Home does', () => {
  // The grocer's £62.40 was spent this month, so its pot is shown.
  const saved = baselineDocument()
  for (const bought of saved.card!.transactions) if (bought.amountPence === 6240) Object.assign(bought, { date: '2026-12-08', statementKey: 'amex:2026-12-24' })
  open(bankData([], { at: at(9, 45), pots: JOINT_POTS, pence: 2000 }), {}, saved)
  const pots = within(screen.getByRole('complementary'))
  expect(pots.getByRole('button', { name: /^Open Groceries, .*£[\d.]+ short, More has been spent than it holds$/ })).toBeInTheDocument()
  expect(pots.queryByText(/£0\.00 left/)).not.toBeInTheDocument()
})
