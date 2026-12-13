import { describe, expect, it } from 'vitest'
import type { BillSum } from '../domain/billSum'
import { billParts } from './spendingFormat'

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
