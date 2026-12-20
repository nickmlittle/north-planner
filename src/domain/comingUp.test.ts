import { describe, expect, it } from 'vitest'
import { newBudgetDocument, type BudgetDocument } from './budgetDocument'
import { comingUp } from './comingUp'
import { potDetail } from './potDetail'

const TODAY = '2026-12-08'
const item = { categoryId: 'c', funding: 'equal' as const, frequency: 'monthly' as const }
const bill = (id: string, name: string, pence: number, potId: string, day: number) =>
  ({ ...item, id, name, entryAmountPence: pence, amountPence: pence, destination: { kind: 'pot' as const, potId }, bill: { paidBy: 'direct-debit' as const, day } })

/** Ada and Ben, paid on the 24th, with joint bills and one of each adult's own. */
function household(checked = 30000): BudgetDocument {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  document.budget.accounts = [
    { id: 'joint', name: 'Joint', provider: 'Monzo', ownerPersonIds: ['ada', 'ben'] },
    { id: 'ben', name: 'Current', provider: 'Nationwide', ownerPersonIds: ['ben'] },
  ]
  document.budget.pots = [{ id: 'bills', name: 'Bills', accountId: 'joint' }, { id: 'ben-bills', name: 'Ben’s bills', accountId: 'ben' }]
  document.budget.incomeSources = [{ id: 'a', personId: 'ada', name: 'Job', type: 'employment', baseAmountPence: 300000, changes: {}, payday: { day: 24, ifNotWorkingDay: 'previous' } }]
  document.budget.snapshots = { '2026-12': { items: [
    bill('broadband', 'Broadband', 3200, 'bills', 18),
    bill('council', 'Council tax', 18500, 'bills', 11),
    bill('water', 'Water', 4000, 'bills', 28),
    bill('phone', 'Ben’s phone', 1500, 'ben-bills', 15),
  ] } }
  document.card = { cards: [], transactions: [], rules: [], statements: {}, months: {}, imports: [], pots: {
    bills: { kind: 'carries-over', checkedBalance: { pence: checked, at: '2026-12-08T08:00:00.000Z' } },
    'ben-bills': { kind: 'carries-over' },
  } }
  return document
}

/** November's bill, closed and not paid: due 19 December from Ada and Ben's joint account. */
function carded(payFromAccountId = 'joint'): BudgetDocument {
  const document = household()
  document.card!.cards = [{ id: 'amex', name: 'Amex', closeDay: 24, dueDaysAfterClose: 25, payFromAccountId, cardholders: [{ suffix: '1', personId: 'ada' }] }]
  document.card!.transactions = [{ id: 't', cardId: 'amex', date: '2026-11-20', description: 'SHOP', merchant: 'Shop', amountPence: 6800, kind: 'purchase', cardSuffix: '1', statementKey: 'amex:2026-11-24', personId: 'ada', importedAt: '2026-11-25T08:00:00.000Z' }]
  return document
}

const names = (document: BudgetDocument, person = 'ada', today = TODAY) => comingUp(document, today, person).map(row => row.name)

describe('comingUp', () => {
  it('lists the bills to payday, soonest first, then Payday', () => {
    expect(comingUp(household(), TODAY, 'ada')).toEqual([
      { key: 'council:2026-12-11', date: '2026-12-11', kind: 'bill', name: 'Council tax', pence: 18500, side: 'household', short: false },
      { key: 'broadband:2026-12-18', date: '2026-12-18', kind: 'bill', name: 'Broadband', pence: 3200, side: 'household', short: false },
      { key: 'payday', date: '2026-12-24', kind: 'payday', name: 'Payday', side: 'household', short: false },
    ])
  })

  it('takes in next month’s early bills after a payday', () => {
    const rows = comingUp(household(), '2026-12-25', 'ada')
    expect(rows.map(row => [row.name, row.date])).toEqual([['Water', '2026-12-28'], ['Council tax', '2027-01-11'], ['Broadband', '2027-01-18'], ['Payday', '2027-01-22']])
  })

  it('marks a pot’s bills short from the day it can’t pay one, and no other pot’s', () => {
    const document = household(19000)
    expect(potDetail(document, 'bills', TODAY)!.deadline).toBe('2026-12-18')
    expect(comingUp(document, TODAY, 'both').map(row => [row.name, row.short])).toEqual([['Council tax', false], ['Ben’s phone', false], ['Broadband', true], ['Payday', false]])
  })

  it('leaves the other person’s own bills off your list, and shows them on a shared device', () => {
    expect(names(household())).toEqual(['Council tax', 'Broadband', 'Payday'])
    expect(comingUp(household(), TODAY, 'both').find(row => row.name === 'Ben’s phone')!.side).toBe('ben')
    expect(names(household(), 'ben')).toContain('Ben’s phone')
  })

  it('lists an unpaid closed card bill on its due date, on the side that pays it', () => {
    expect(comingUp(carded(), TODAY, 'ada')[2]).toEqual({ key: 'card:amex:2026-11-24', date: '2026-12-19', kind: 'card', name: 'November bill', pence: 6800, side: 'household', short: false })
    expect(names(carded('ben'))).not.toContain('November bill')
    expect(names(carded('ben'), 'both')).toContain('November bill')
    expect(names(carded(), 'ada', '2026-12-20')).not.toContain('November bill')
  })

  it('lists a card bill due on payday, before Payday, and no pot bill that day', () => {
    const document = carded()
    document.budget.incomeSources[0]!.payday = { day: 19, ifNotWorkingDay: 'next' }
    document.budget.snapshots['2026-12']!.items.push(bill('gas', 'Gas', 1000, 'bills', 21))
    const rows = comingUp(document, TODAY, 'ada')
    const payday = rows.at(-1)!.date
    document.card!.cards[0]!.dueDaysAfterClose = Number(payday.slice(8)) + 6
    expect(comingUp(document, TODAY, 'ada').slice(-2).map(row => [row.name, row.date])).toEqual([['November bill', payday], ['Payday', payday]])
    expect(comingUp(document, TODAY, 'ada').map(row => row.name)).not.toContain('Gas')
  })

  it('lists the rest of the month with no pay dates, and no Payday', () => {
    const document = carded()
    delete document.budget.incomeSources[0]!.payday
    expect(comingUp(document, TODAY, 'ada').map(row => [row.name, row.kind])).toEqual([['Council tax', 'bill'], ['Broadband', 'bill'], ['November bill', 'card'], ['Water', 'bill']])
  })
})
