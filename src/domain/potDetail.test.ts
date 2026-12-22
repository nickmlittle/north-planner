import { describe, expect, it } from 'vitest'
import { newBudgetDocument, type BudgetDocument } from './budgetDocument'
import { potDetail } from './potDetail'
import { setMonths } from '../test/months'

const TODAY = '2026-12-18'

/** Ada and Ben's bills pot with a yearly bill the monthly top-ups haven't saved for, and a paced groceries pot. */
function household(checked: number | null = 15000): BudgetDocument {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  document.budget.accounts = [{ id: 'joint', name: 'Joint', provider: 'Monzo', ownerPersonIds: ['ada', 'ben'] }]
  document.budget.pots = [{ id: 'bills', name: 'Bills', accountId: 'joint' }, { id: 'groceries', name: 'Groceries', accountId: 'joint' }]
  document.budget.incomeSources = [{ id: 'a', personId: 'ada', name: 'Job', type: 'employment', baseAmountPence: 300000, changes: {}, payday: { day: 31, ifNotWorkingDay: 'previous' } }]
  const item = { categoryId: 'c', funding: 'equal' as const, frequency: 'monthly' as const }
  setMonths(document.budget, { '2026-11': [
    { ...item, id: 'insurance', name: 'Car insurance', frequency: 'annually', entryAmountPence: 42000, amountPence: 3500, destination: { kind: 'pot', potId: 'bills' }, bill: { paidBy: 'direct-debit', day: 20, month: 12 } },
    { ...item, id: 'council', name: 'Council tax', entryAmountPence: 39500, amountPence: 39500, destination: { kind: 'pot', potId: 'bills' }, bill: { paidBy: 'direct-debit', day: 1 } },
    { ...item, id: 'food', name: 'Food', entryAmountPence: 45000, amountPence: 45000, destination: { kind: 'pot', potId: 'groceries' } },
  ] })
  document.card = { cards: [], transactions: [], rules: [], statements: {}, months: {}, imports: [], pots: { bills: { kind: 'carries-over', ...checked === null ? {} : { checkedBalance: { pence: checked, at: '2026-12-18T08:00:00.000Z' } } } } }
  return document
}

describe('a bills pot', () => {
  it('is short by one sum: what it holds less what is still to come', () => {
    const detail = potDetail(household(), 'bills', TODAY)!
    expect(detail).toMatchObject({ kind: 'bills', state: 'short', pence: 27000, payday: '2026-12-31', deadline: '2026-12-20' })
    expect(detail.sum).toEqual([{ label: 'In Bills', pence: 15000 }, { label: 'Still to come', pence: -42000 }])
    expect(detail.due).toEqual([expect.objectContaining({ name: 'Car insurance', date: '2026-12-20', pence: 42000, monthlyPence: 3500 })])
    expect(detail.spent.map(row => [row.name, row.pence])).toEqual([['Council tax', 39500]])
  })

  it('says what is spare once everything is covered', () => {
    expect(potDetail(household(46000), 'bills', TODAY)).toMatchObject({ state: 'covered', pence: 4000, deadline: undefined })
  })

  it('claims no figure before its balance is checked, but still lists what is coming', () => {
    const detail = potDetail(household(null), 'bills', TODAY)!
    expect(detail).toMatchObject({ state: 'unchecked', pence: 0, sum: [] })
    expect(detail.due).toHaveLength(1)
  })

  it('lists card spend still in the pot apart from money that has left it', () => {
    const document = household(42000)
    document.card!.cards = [{ id: 'amex', name: 'Amex', closeDay: 24, dueDaysAfterClose: 25, payFromAccountId: 'joint', cardholders: [{ suffix: '1', personId: 'ada' }] }]
    document.card!.transactions = [{ id: 't', cardId: 'amex', date: '2026-12-11', description: 'SERVICE STATION', merchant: 'Service station', amountPence: 3755, kind: 'purchase', cardSuffix: '1', statementKey: 'amex:2026-12-24', personId: 'ada', importedAt: '2026-12-16T08:00:00.000Z', sort: { lines: [{ amountPence: 3755, destination: { kind: 'pot', potId: 'bills' } }], by: 'person', at: '2026-12-16T08:00:00.000Z' } }]
    const detail = potDetail(document, 'bills', TODAY)!
    expect(detail).toMatchObject({ state: 'short', pence: 3755, deadline: '2026-12-20', waitingPence: 3755, usesCard: true })
    expect(detail.sum.at(-1)).toEqual({ label: 'Spent on the Amex, not moved yet', pence: -3755 })
    expect(detail.waiting.map(row => row.name)).toEqual(['Service station'])
    expect(detail.spent.map(row => row.name)).toEqual(['Council tax'])
  })
})

describe('a paced pot', () => {
  const spend = (document: BudgetDocument, pence: number) => {
    document.card!.cards = [{ id: 'amex', name: 'Amex', closeDay: 24, dueDaysAfterClose: 25, payFromAccountId: 'joint', cardholders: [{ suffix: '1', personId: 'ada' }] }]
    document.card!.transactions = [{ id: 'g', cardId: 'amex', date: '2026-12-10', description: 'GREEN GROCER', merchant: 'Green Grocer', amountPence: pence, kind: 'purchase', cardSuffix: '1', statementKey: 'amex:2026-12-24', personId: 'ada', importedAt: '2026-12-16T08:00:00.000Z', sort: { lines: [{ amountPence: pence, destination: { kind: 'pot', potId: 'groceries' } }], by: 'person', at: '2026-12-16T08:00:00.000Z' } }]
    return document
  }

  it('shows the plan less what is spent', () => {
    const detail = potDetail(spend(household(), 30079), 'groceries', TODAY)!
    expect(detail).toMatchObject({ kind: 'paced', state: 'left', pence: 14921 })
    expect(detail.sum).toEqual([{ label: 'Planned this month', pence: 45000 }, { label: 'Spent', pence: -30079 }])
    expect(detail.spent.map(row => row.name)).toEqual(['Green Grocer'])
  })

  it('says how far over it is', () => {
    expect(potDetail(spend(household(), 46000), 'groceries', TODAY)).toMatchObject({ state: 'over', pence: 1000 })
  })
})

describe('what Spending would list', () => {
  const carded = (date: string) => {
    const document = household(42000)
    document.card!.cards = [{ id: 'amex', name: 'Amex', closeDay: 24, dueDaysAfterClose: 25, payFromAccountId: 'joint', cardholders: [{ suffix: '1', personId: 'ada' }] }]
    document.card!.transactions = [{ id: 't', cardId: 'amex', date, description: 'STATION', merchant: 'Station', amountPence: 100, kind: 'purchase', cardSuffix: '1', statementKey: 'amex:2026-12-24', personId: 'ada', importedAt: '2026-12-16T08:00:00.000Z', sort: { lines: [{ amountPence: 100, destination: { kind: 'pot', potId: 'bills' } }], by: 'person', at: '2026-12-16T08:00:00.000Z' } }]
    return document
  }
  it('only counts card rows in the month Spending opens on', () => {
    expect(potDetail(carded('2026-12-11'), 'bills', TODAY)!.inSpending).toBe(true)
    expect(potDetail(carded('2026-11-27'), 'bills', TODAY)!.inSpending).toBe(false)
  })
  it('keeps this month’s bills listed once the next month is funded', () => {
    expect(potDetail(household(), 'bills', TODAY, '2027-01')!.spent.map(row => row.name)).toEqual(['Council tax'])
  })
})

it('has nothing for a pot that is gone', () => {
  expect(potDetail(household(), 'nope', TODAY)).toBeUndefined()
})
