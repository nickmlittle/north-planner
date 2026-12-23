// @vitest-environment jsdom
// Home's tasks once the pots are linked, with the page left open past the hour a check is good for.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import { applyBank } from '../domain/bankRecords'
import type { BudgetDocument } from '../domain/budgetDocument'
import { householdState } from '../domain/householdState'
import { setAsideCheck } from '../domain/setAsideCheck'
import { bankPair } from '../test/bank'
import { baselineDocument } from '../test/baseline'
import { bankData } from '../test/linkedHousehold'
import type { Bank } from '../state/bank'
import { useCardLoop } from '../state/navCounts'
import { Home } from './Home'
import { renderLinked } from './linkedBank.testkit'

/** Everything on the card sorted, so what's left is to move it. */
function sorted(): BudgetDocument {
  const document = baselineDocument()
  document.card!.transactions = document.card!.transactions.filter(row => row.sort)
  return document
}
const READ = (today: string) => new Date(`${today}T09:12:00`)
beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); window.localStorage.clear() })
function open(today: string, bank: Partial<Bank> = {}) {
  vi.setSystemTime(READ(today))
  const at = READ(today).toISOString()
  return renderLinked(sorted(), bankData([], { at }), today, (document, setDocument) => <Home document={document} setDocument={setDocument} today={today} onOpen={() => {}}/>, { bank: { lastGoodAt: () => at, ...bank } })
}
const pass = (minutes: number) => act(async () => { await vi.advanceTimersByTimeAsync(minutes * 60_000) })

it('drops the amounts after an hour, keeps the bill, and has them back once the bank is read', async () => {
  const update = vi.fn(async () => 'good' as const), page = open('2026-12-15', { update })
  expect(screen.getByText('Move £140.59 into the Amex pot')).toBeInTheDocument()
  expect(update).not.toHaveBeenCalled()
  await pass(61)
  expect(update).toHaveBeenCalledTimes(1)
  expect(screen.queryByText(/^Move £/)).not.toBeInTheDocument()
  expect(screen.getByText('Pay the November Amex bill')).toBeInTheDocument()
  page.set({ bank: { refresh: 'failed' } })
  expect(document.body).toHaveTextContent('Can’t check Made-up bank. Check the bill isn’t already paid.')
  const again = new Date().toISOString()
  page.set({ bank: { refresh: 'idle', lastGoodAt: () => again } })
  expect(screen.getByText('Move £140.59 into the Amex pot')).toBeInTheDocument()
  expect(document.body).not.toHaveTextContent('Can’t check')
})

it('says when the bank doesn’t show an overdue bill paid', () => {
  open('2026-12-21')
  fireEvent.click(screen.getByRole('button', { name: /^Show \d+ more$/ }))
  expect(document.body).toHaveTextContent(/was due 19 DecemberMade-up bank doesn’t show this payment\./)
  expect(document.body).not.toHaveTextContent('overdue')
})

it('leaves the amount to move out of the sidebar’s line while the bank can’t be reached', () => {
  vi.setSystemTime(READ('2026-12-15'))
  const Line = ({ document }: { document: BudgetDocument }) => <p>{useCardLoop(document)?.toMovePence}</p>
  const page = renderLinked(sorted(), bankData([], { at: READ('2026-12-15').toISOString() }), '2026-12-15', document => <Line document={document}/>)
  expect(screen.getByText('14059')).toBeInTheDocument()
  page.set({ bank: { refresh: 'failed', lastGoodAt: () => '2026-12-14T08:00:00.000Z' } })
  expect(screen.getByText('0')).toBeInTheDocument()
})

it('has no task for money the Amex pot holds ahead of purchases to be sorted, and one for money nothing explains', () => {
  vi.setSystemTime(READ('2026-12-15'))
  const at = READ('2026-12-15').toISOString(), document = baselineDocument()
  const holds = (pence: number, moves: ReturnType<typeof bankPair> = []) => {
    const data = bankData(moves, { at })
    return applyBank(document, { ...data, readings: data.readings.map(row => row.sourceId === 'source-amex-pot' ? { ...row, pence } : row) }, '2026-12-15')
  }
  const kinds = (shown: BudgetDocument) => householdState(shown, '2026-12-15', 'ada').tasks.map(task => task.kind)
  const ahead = holds(60104, bankPair('ahead', 'groceries', 'amex-pot', 9240, '2026-12-15T08:00:00.000Z'))
  expect(setAsideCheck(ahead, 'amex', '2026-12-15')!.movedAheadPence).toBeGreaterThan(0)
  expect(kinds(ahead)).not.toContain('amex-gap')
  expect(kinds(holds(400000))).toContain('amex-gap')
})
