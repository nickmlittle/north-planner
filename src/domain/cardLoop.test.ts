import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { decodeBudgetDocument, type BudgetDocument } from './budgetDocument'
import { transactionsToSort } from './cardSorting'
import { cardLoop, loopText } from './cardLoop'
import { cardTracker } from './cardTracker'
import { householdState } from './householdState'
import { sortFlow } from './reviewFlow'

const TODAY = '2026-12-09'
function baseline(): BudgetDocument {
  const raw = JSON.parse(readFileSync(new URL('../../docs/fixtures/plan-transfers-baseline.json', import.meta.url), 'utf8'))
  const document = decodeBudgetDocument(raw)
  if (!document) throw new Error('Invalid baseline household fixture')
  return document
}

it('counts to sort and to move on the baseline', () => {
  const document = baseline()
  const loop = cardLoop(document, TODAY)
  expect(loop).toEqual({ toSort: 4, toMovePence: 14059 })
  // The same figures the rest of the app shows: Spending's count in the nav, and the unpaid bills' To move.
  const state = householdState(document, TODAY)
  expect(loop!.toSort).toBe(transactionsToSort(cardTracker(document)).length)
  expect(loop!.toMovePence).toBe(state.amex!.bills.filter(bill => !bill.paid).reduce((sum, bill) => sum + bill.toMove, 0))
  expect(state.loop).toEqual(loop)
  expect(loopText(loop!)).toBe('4 to sort · £140.59 to move')
  expect(loopText({ toSort: 0, toMovePence: 14059 })).toBe('£140.59 to move')
  expect(loopText({ toSort: 1, toMovePence: 0 })).toBe('1 to sort')
})

it('counts To sort as Sort does: a refund that cancels its purchase out is placed for you, not to sort', () => {
  const document = baseline()
  const card = cardTracker(document).cards.find(row => row.setAside) ?? cardTracker(document).cards[0]!
  const base = { cardId: card.id, cardSuffix: '41001', statementKey: cardTracker(document).transactions.find(row => row.cardId === card.id)!.statementKey, personId: document.household.adults[0]!.id, importedAt: '2026-12-08T10:00:00Z' }
  document.card!.transactions.push(
    { ...base, id: 'shoes', date: '2026-12-02', description: 'SHOE SHOP', merchant: 'SHOE SHOP', amountPence: 4999, kind: 'purchase', waiting: { on: { kind: 'discuss' }, at: '2026-12-03T10:00:00Z' } },
    { ...base, id: 'shoes-back', date: '2026-12-06', description: 'SHOE SHOP', merchant: 'SHOE SHOP', amountPence: -4999, kind: 'refund' },
  )
  const flow = sortFlow(document, TODAY)!
  expect(cardLoop(document, TODAY)!.toSort).toBe(flow.toSort.length)
})

it('is undefined with no card', () => {
  const document = baseline()
  expect(cardLoop({ ...document, card: undefined }, TODAY)).toBeUndefined()
  expect(cardLoop({ ...document, card: { ...document.card!, cards: [], transactions: [] } }, TODAY)).toBeUndefined()
  expect(householdState({ ...document, card: undefined }, TODAY).loop).toBeUndefined()
})
