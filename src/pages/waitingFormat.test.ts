import { describe, expect, it } from 'vitest'
import type { StatementSummary } from '../domain/cardStatements'
import type { BillSum } from '../domain/billSum'
import { billParts, statementStatus } from './spendingFormat'

// Waiting (audit 6, W10, WP2): the statement chip says why it's held in one line. Close's reasons are the Close flow's (sections PR 12).
describe('Waiting in the status lines', () => {
  it('a statement with rows waiting says so instead of ready', () => {
    const summary = { settled: false, open: false, complete: true, toSort: 0, waiting: 2, done: 0, steps: 4, closeDate: '2026-11-24', dueDate: '2026-12-19' } as unknown as StatementSummary
    expect(statementStatus(summary)).toEqual({ text: '2 waiting', tone: 'todo' })
    expect(statementStatus({ ...summary, toSort: 1 })).toEqual({ text: '1 to sort', tone: 'todo' })
  })
})

// Close and Home (waiting/6, W12): "£X waiting" joins every bill line, between To sort and Expecting back.
describe('Waiting on the bill lines', () => {
  const bill = { inPotPence: 81206, toMovePence: 17220, toMove: 6, toSortPence: 5820, toSort: 3, waitingPence: 21240, waiting: 6, expectingBackPence: 0, billPence: 125486, covered: false } as unknown as BillSum

  it('names the waiting part, and its five parts add up to the bill', () => {
    expect(billParts(bill, 'the Amex pot')).toBe('£812.06 in the Amex pot · £172.20 to move · £58.20 to sort · £212.40 waiting')
    expect(bill.inPotPence + bill.toMovePence + bill.toSortPence + bill.waitingPence + bill.expectingBackPence).toBe(bill.billPence)
  })

  it('leaves it out when nothing is waiting', () => {
    expect(billParts({ ...bill, waiting: 0, waitingPence: 0 }, 'the Amex pot')).not.toMatch(/waiting/)
  })
})
