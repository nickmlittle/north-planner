import { describe, expect, it } from 'vitest'
import { newBudgetDocument, type BudgetDocument } from './budgetDocument'
import { emptyCardTracker, type CardTransaction, type SplitLine } from './cardTracker'
import { paidFromAmexPot, recordMonths, recordPence } from './spendingRecord'

const TODAY = '2026-12-20'
const pot = (potId: string) => ({ kind: 'pot' as const, potId })
const tx = (id: string, date: string, amountPence: number, lines?: SplitLine[], overrides: Partial<CardTransaction> = {}): CardTransaction => ({
  id, cardId: 'amex', date, description: id, merchant: id, amountPence, kind: amountPence < 0 ? 'refund' : 'purchase', cardSuffix: '41001', statementKey: 'amex:2026-12-24', personId: 'ada', importedAt: 'x',
  ...lines ? { sort: { lines, by: 'person', at: '2026-12-19T10:00:00Z' } } : {}, ...overrides,
})
const budget = (transactions: CardTransaction[]): BudgetDocument => ({ ...newBudgetDocument(), card: { ...emptyCardTracker(), transactions } })

describe('recordPence', () => {
  const split = tx('costco', '2026-12-10', 18640, [{ amountPence: 12179, destination: pot('groceries') }, { amountPence: 6461, destination: pot('household') }])
  const rows = [tx('tesco', '2026-12-12', 4460, [{ amountPence: 4460, destination: pot('groceries') }]), split, tx('back', '2026-12-14', -1000, [{ amountPence: -1000, destination: pot('groceries') }]), tx('new', '2026-12-15', 900)]

  it('adds up every transaction, refunds off and rows still to sort included', () => {
    expect(recordPence(budget(rows), rows, TODAY)).toBe(4460 + 18640 - 1000 + 900)
  })

  it('counts only a split’s share for the pots asked for', () => {
    expect(recordPence(budget(rows), rows, TODAY, ['pot:groceries'])).toBe(4460 + 12179 - 1000)
    expect(recordPence(budget(rows), [split], TODAY, ['pot:household'])).toBe(6461)
    expect(recordPence(budget(rows), [split], TODAY, ['pot:household', 'pot:groceries'])).toBe(18640)
  })

  it('leaves out what’s expected back, as the pots do', () => {
    const asos = tx('asos', '2026-12-01', 14800, [{ amountPence: 6900, destination: pot('treats'), item: 'Jeans' }, { amountPence: 7900, destination: pot('treats'), item: 'Coat', expectingBack: true }])
    expect(recordPence(budget([asos]), [asos], TODAY)).toBe(6900)
    expect(recordPence(budget([asos]), [asos], TODAY, ['pot:treats'])).toBe(6900)
  })
})

it('lists the months with anything in them, newest first, with this month and the one in view, and none to come', () => {
  expect(recordMonths({ transactions: [tx('a', '2026-10-02', 1), tx('b', '2026-12-02', 1), tx('c', '2026-12-09', 1)] }, '2026-11', '2026-12-20')).toEqual(['2026-12', '2026-11', '2026-10'])
  expect(recordMonths({ transactions: [] }, '2026-11', '2026-11-20')).toEqual(['2026-11'])
  expect(recordMonths({ transactions: [tx('a', '2026-10-02', 1)] }, '2026-10', '2026-11-28')).toEqual(['2026-11', '2026-10'])
  expect(recordMonths({ transactions: [] }, '2026-12', '2026-11-28')).toEqual(['2026-11'])
})

it('says a payment came from the Amex pot only once a bill the pot covers had closed', () => {
  const card = { id: 'amex', name: 'Amex', closeDay: 24, dueDaysAfterClose: 25, payFromAccountId: 'joint', cardholders: [], setAside: { potId: 'amex-pot', fromCloseDate: '2026-11-24' } }
  expect(paidFromAmexPot({ cards: [card] }, { cardId: 'amex', date: '2026-12-07' })).toBe(true)
  expect(paidFromAmexPot({ cards: [card] }, { cardId: 'amex', date: '2026-11-07' })).toBe(false)
  expect(paidFromAmexPot({ cards: [{ ...card, setAside: undefined }] }, { cardId: 'amex', date: '2026-12-07' })).toBe(false)
})
