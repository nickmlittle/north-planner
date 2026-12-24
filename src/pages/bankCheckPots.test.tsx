// @vitest-environment jsdom
// Check pots once pots are linked: the bank has checked them, so only the rest are typed.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import type { AccountData } from '../domain/accountData'
import type { BudgetDocument } from '../domain/budgetDocument'
import { householdState } from '../domain/householdState'
import type { Bank } from '../state/bank'
import { bankMove, bankPair } from '../test/bank'
import { baselineDocument } from '../test/baseline'
import { bankData, JOINT_POTS, withBank } from '../test/linkedHousehold'
import { answerMove } from '../domain/bankMoveAnswers'
import { monthPaydayPlans } from '../domain/monthStages'
import { paydaySteps, setStepTick } from '../domain/transferTicks'
import { CheckPots } from './CheckPots'
import { renderLinked } from './linkedBank.testkit'

const TODAY = '2026-12-15', at = (hour: number, minute = 0, day = 15) => new Date(2026, 11, day, hour, minute).toISOString()
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(at(9, 41))) })
afterEach(() => { cleanup(); vi.useRealTimers(); window.localStorage.clear() })

const read = (moves: AccountData['moves'] = [], pots: readonly string[] = JOINT_POTS, time = at(9, 12)) => bankData(moves, { at: time, pots, pence: 400000 })
const open = (document: BudgetDocument, data = read(), bank: Partial<Bank> = {}, as = 'ada') =>
  renderLinked(document, data, TODAY, (current, setDocument) => <CheckPots document={current} setDocument={setDocument} today={TODAY} now={() => new Date(at(9, 41))} onMoves={() => {}} onDone={() => {}}/>, { bank, as })
const account = (name = 'Monzo Joint') => screen.getByRole('region', { name })
const row = (name: string, within_ = account()) => within(within_).getByText(name).closest<HTMLElement>('[role=row]')!

/** The Amex pot at the bank holds what it should, and this much more. */
const HOLDS = 31285
const withAmex = (pence: number, moves: AccountData['moves'] = []) => { const data = read(moves); return { ...data, readings: data.readings.map(row => row.sourceId === 'source-amex-pot' ? { ...row, pence } : row) } }

it('shows a linked pot’s balance and when the bank last gave it, with nothing to type', () => {
  open(baselineDocument())
  expect(row('Groceries')).toHaveTextContent('£4,000.00')
  expect(row('Groceries')).toHaveTextContent('From Made-up bank · 09:12')
  expect(within(account()).queryByRole('textbox')).not.toBeInTheDocument()
  expect(within(account()).queryByRole('button', { name: /matches|Save/ })).not.toBeInTheDocument()
  expect(within(account()).getAllByRole('columnheader').map(head => head.textContent)).toEqual(['Pot', 'In Monzo', '', 'Result'])
  expect(screen.getByText('Since payday, 30 November · 4 of 6 checked')).toBeInTheDocument()
  expect(screen.queryByText(/moves first/)).not.toBeInTheDocument()
})

it.each([['every pot is linked', JOINT_POTS], ['some are', ['bills', 'amex-pot']]])('has a cell for each heading when %s', (_, pots) => {
  open(baselineDocument(), read([], pots))
  const [head, ...rows] = within(account()).getAllByRole('row'), headings = within(head!).getAllByRole('columnheader')
  expect(rows.map(cells => within(cells).getAllByRole('cell').length)).toEqual(rows.map(() => headings.length))
})

it('says nothing of what’s to move out of a pot while its bank can’t be asked', () => {
  open(baselineDocument())
  expect(row('Groceries')).toHaveTextContent(/£[\d.,]+ to move/)
  cleanup()
  open(baselineDocument(), read(), { refresh: 'failed', lastGoodAt: () => at(8, 12) })
  expect(row('Groceries')).toHaveTextContent('£4,000.00')
  expect(row('Groceries')).not.toHaveTextContent('to move')
})

it('gives the day when that was earlier', () => {
  open(baselineDocument(), read([], JOINT_POTS, at(21, 5, 14)))
  expect(row('Bills')).toHaveTextContent('From Made-up bank · 14/12 21:05')
})

it('has a field for the one that isn’t linked, and saves a check for it alone', () => {
  const page = open(baselineDocument(), read([], ['bills', 'groceries', 'amex-pot'])), before = page.saved
  expect(within(account()).getAllByRole('columnheader').map(head => head.textContent)).toEqual(['Pot', 'North has', 'Monzo shows', 'Result'])
  expect(within(account()).getAllByRole('textbox')).toHaveLength(1)
  fireEvent.change(within(account()).getByLabelText('Holidays in Monzo'), { target: { value: '4759.08' } })
  fireEvent.click(within(account()).getByRole('button', { name: /matches · 1$/ }))
  expect(page.saved.card!.pots.holidays!.checkedBalance).toMatchObject({ pence: 475908, by: 'ada' })
  for (const potId of ['bills', 'groceries', 'amex-pot']) expect(page.saved.card!.pots[potId]).toEqual(before.card!.pots[potId])
  expect(JSON.stringify(page.saved)).not.toContain('bank:')
  // The linked rows stay in front of you, and so does the one just checked.
  expect(row('Holidays')).toHaveTextContent('Matched Monzo')
  expect(row('Bills')).toHaveTextContent('From Made-up bank')
})

it('keeps a figure typed before the bank’s next reading', () => {
  const page = open(baselineDocument(), read([], ['bills', 'groceries', 'amex-pot']))
  fireEvent.change(within(account()).getByLabelText('Holidays in Monzo'), { target: { value: '4759.08' } })
  page.set({ data: read([], ['bills', 'groceries', 'amex-pot'], at(9, 30)) })
  fireEvent.click(within(account()).getByRole('button', { name: /matches · 1$/ }))
  expect(page.saved.card!.pots.holidays!.checkedBalance).toMatchObject({ pence: 475908 })
})

it('says what was counted as spent outside the Amex, and can say it was something else', () => {
  const moves = [bankMove('a', 'groceries', -3000, at(8))]
  const page = open(answerMove(baselineDocument(), { provider: 'made-up', key: 'a' }, { kind: 'spent' }), read(moves))
  expect(row('Groceries')).toHaveTextContent('£30.00 counted as spent outside the Amex')
  fireEvent.click(within(row('Groceries')).getByRole('button', { name: 'It’s something else' }))
  expect(page.saved.bankMoveAnswers).toEqual({ 'made-up:a': { kind: 'other' } })
  expect(row('Groceries')).not.toHaveTextContent('counted')
  expect(row('Groceries')).toHaveTextContent('£4,000.00')
})

it('says what the Amex pot holds ahead of purchases to be sorted', () => {
  // Groceries has £62.40 to move for what's sorted on this bill.
  open(baselineDocument(), withAmex(60104, bankPair('p', 'groceries', 'amex-pot', 9240, at(8))))
  expect(row('Amex')).toHaveTextContent('£30.00 waiting for purchases to be sorted')
})

it('offers to top up an Amex pot that’s short, and closes once the bank shows the money', () => {
  const page = open(baselineDocument(), withAmex(HOLDS - 4200)), before = page.saved
  expect(row('Amex')).toHaveTextContent('£270.85From Made-up bank · 09:12£42.00 short')
  fireEvent.click(within(row('Amex')).getByRole('button', { name: 'Top up' }))
  fireEvent.click(within(row('Amex')).getByRole('radio', { name: /Groceries/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Take it from here' }))
  // The bank records it, so there's nothing to say was sent.
  expect(within(row('Amex')).queryByRole('button', { name: 'Sent it' })).not.toBeInTheDocument()
  expect(within(row('Amex')).getByRole('button', { name: /Copy £42/ })).toBeInTheDocument()
  page.set({ data: withAmex(HOLDS) })
  expect(row('Amex')).not.toHaveTextContent('short')
  expect(within(row('Amex')).queryByRole('list')).not.toBeInTheDocument()
  expect(page.saved).toEqual(before)
})

it('offers back what the Amex pot has over, with only its amount to copy, and neither while the bank can’t be reached', () => {
  const page = open(baselineDocument(), withAmex(400000))
  expect(row('Amex')).toHaveTextContent('£3,491.36 more than its bills need')
  fireEvent.click(within(row('Amex')).getByRole('button', { name: 'Move £3,491.36 back to Monzo Joint' }))
  expect(within(row('Amex')).getByRole('button', { name: /Copy £3,491.36/ })).toBeInTheDocument()
  expect(within(row('Amex')).queryByRole('button', { name: 'Sent it' })).not.toBeInTheDocument()
  page.set({ bank: { lastGoodAt: () => at(7), refresh: 'failed' } })
  expect(row('Amex')).toHaveTextContent('From Made-up bank · 09:12')
  expect(row('Amex')).not.toHaveTextContent('more than')
  expect(within(row('Amex')).queryByRole('button')).not.toBeInTheDocument()
})

/** December's payday is all ticked, so checking pots is up. */
const funded = (from = baselineDocument()) => paydaySteps(monthPaydayPlans(from, '2026-12').plans).reduce((next, step) => setStepTick(next, '2026-12', step.key, step.amountPence, new Date('2026-11-28T09:00:00.000Z'), 'ada'), from)
const START = '2026-12-02'
it('counts on Home only the pots that aren’t linked', () => {
  const task = (data: AccountData | null) => { const document = funded(); return householdState(data ? withBank(document, data, START) : document, START, 'ada').tasks.find(row => row.key.startsWith('check-pots:') && row.key.endsWith(':ada')) }
  const early = (pots: readonly string[]) => bankData([], { at: '2026-12-02T09:12:00.000Z', pots })
  expect(task(null)?.meta).toBe('6 left to check since payday')
  expect(task(early(JOINT_POTS))?.meta).toBe('2 left to check since payday')
  expect(task(early([...JOINT_POTS, 'ada-spend', 'emergency']))).toBeUndefined()
  // One the bank hasn't been read for since payday still isn't yours to check.
  expect(task(bankData([], { at: '2026-11-20T09:12:00.000Z', pots: JOINT_POTS }))?.meta).toBe('2 left to check since payday')
})
