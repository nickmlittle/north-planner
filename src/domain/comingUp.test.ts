import { describe, expect, it } from 'vitest'
import { newBudgetDocument, type BudgetDocument } from './budgetDocument'
import { comingUp, monthCalendar } from './comingUp'
import { confirmPay, setPayDate, snoozePay, undoConfirmPay } from './payConfirmation'
import { potDetail } from './potDetail'
import { itemsIn, setMonth, setMonths } from '../test/months'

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
  setMonths(document.budget, { '2026-12': [
    bill('broadband', 'Broadband', 3200, 'bills', 18),
    bill('council', 'Council tax', 18500, 'bills', 11),
    bill('water', 'Water', 4000, 'bills', 28),
    bill('phone', 'Ben’s phone', 1500, 'ben-bills', 15),
  ] })
  document.card = { cards: [], transactions: [], rules: [], statements: {}, months: {}, imports: [], pots: {
    bills: { kind: 'carries-over', checkedBalance: { pence: checked, at: '2026-12-08T08:00:00.000Z' } },
    'ben-bills': { kind: 'carries-over' },
  } }
  // Ada's pay is confirmed in every month, so the Payday row stands for it; the pay rows below start from January's.
  document.payConfirmations = Object.fromEntries(['2026-12', '2027-01', '2027-02'].map(month => [month, { ada: { at: '2026-12-01T09:00:00Z' } }]))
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
    setMonth(document.budget, '2026-12', [...itemsIn(document.budget, '2026-12'), bill('gas', 'Gas', 1000, 'bills', 21)])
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

describe('comingUp pay rows', () => {
  const NOW = new Date('2026-12-21T09:00:00Z')
  /** Ada is paid on the 24th, Ben on the 22nd; December's pay is in, so January's is the one coming. */
  function paid(): BudgetDocument {
    const document = household()
    document.budget.incomeSources.push({ id: 'b', personId: 'ben', name: 'Job', type: 'employment', baseAmountPence: 100000, changes: {}, payday: { day: 22, ifNotWorkingDay: 'previous' } })
    return confirmPay(undoConfirmPay(confirmPay(document, '2026-12', 'ben', NOW), '2027-01', 'ada'), '2026-12', 'ada', NOW)
  }
  const pay = (document: BudgetDocument, person: string, today = '2026-12-21') => comingUp(document, today, person).filter(row => row.kind === 'pay')
  const summary = (rows: ReturnType<typeof pay>) => rows.map(row => [row.name, row.date, !!row.editable])

  it('lists each adult’s pay with a date, yours the only one you can change', () => {
    expect(summary(pay(paid(), 'ada'))).toEqual([['Ben’s pay', '2026-12-22', false], ['Your pay', '2026-12-24', true]])
    expect(pay(paid(), 'ada').map(row => row.personId)).toEqual(['ben', 'ada'])
    expect(names(paid(), 'ada', '2026-12-21')).not.toContain('Payday')
  })

  it('puts the pencil on Ben’s own row on his Home, and on nobody’s with both', () => {
    expect(summary(pay(paid(), 'ben'))).toEqual([['Your pay', '2026-12-22', true], ['Ada’s pay', '2026-12-24', false]])
    expect(summary(pay(paid(), 'both'))).toEqual([['Ben’s pay', '2026-12-22', false], ['Ada’s pay', '2026-12-24', false]])
  })

  it('follows a one-off pay date, and goes back when it is cleared', () => {
    const moved = setPayDate(paid(), '2027-01', 'ada', '2026-12-23')
    expect(summary(pay(moved, 'ada'))).toContainEqual(['Your pay', '2026-12-23', true])
    expect(summary(pay(setPayDate(moved, '2027-01', 'ada', null), 'ada'))).toContainEqual(['Your pay', '2026-12-24', true])
  })

  it('drops a pay once it is confirmed, and says the other’s is due', () => {
    const confirmed = confirmPay(paid(), '2027-01', 'ada', NOW)
    expect(pay(confirmed, 'ada').map(row => [row.name, row.due])).toEqual([['Ben’s pay', true]])
    expect(pay(confirmPay(paid(), '2027-01', 'ben', NOW), 'ada').map(row => [row.name, row.due])).toEqual([['Your pay', undefined]])
  })

  it('leaves your own row out while the card asks, and shows it again after Not yet', () => {
    const asking = pay(paid(), 'ada', '2026-12-24')
    expect(asking.map(row => [row.name, row.due])).toEqual([['Ben’s pay', true]])
    expect(pay(snoozePay(paid(), '2027-01', 'ada', '2026-12-24'), 'ada', '2026-12-24').map(row => row.name)).toEqual(['Ben’s pay', 'Your pay'])
  })

  it('goes back to Payday once everyone’s pay is confirmed', () => {
    const funded = confirmPay(confirmPay(paid(), '2027-01', 'ada', NOW), '2027-01', 'ben', NOW)
    expect(comingUp(funded, '2026-12-21', 'ada').at(-1)).toMatchObject({ kind: 'payday', name: 'Payday' })
    expect(pay(funded, 'ada')).toEqual([])
  })

  it('skips a month whose pay landed weeks ago and was never confirmed', () => {
    const document = setPayDate(setPayDate(paid(), '2027-01', 'ada', '2026-12-23'), '2027-01', 'ben', '2026-12-24')
    delete document.payConfirmations
    expect(summary(pay(document, 'ada'))).toEqual([['Your pay', '2026-12-23', true], ['Ben’s pay', '2026-12-24', false]])
  })

  it('shows a late pay still being asked about, and in early January the pay due on the 28th', () => {
    expect(summary(pay(paid(), 'ada', '2026-12-25'))).toEqual([['Ben’s pay', '2026-12-22', false]])
    const january = confirmPay(confirmPay(paid(), '2027-01', 'ada', NOW), '2027-01', 'ben', NOW)
    expect(summary(pay(january, 'ada', '2027-01-05')).length).toBe(1)
  })
})

describe('monthCalendar', () => {
  const brief = (document: BudgetDocument, today: string, person = 'ada') => monthCalendar(document, today, person).rows.map(row => [row.date.slice(5), row.name, row.done])

  it('lays out the whole month: what has gone out, each pay on its day, and what is still to come', () => {
    const calendar = monthCalendar(household(), '2026-12-16', 'ada')
    expect([calendar.from, calendar.until]).toEqual(['2026-12-01', '2026-12-31'])
    expect(brief(household(), '2026-12-16')).toEqual([
      ['12-11', 'Council tax', true], ['12-18', 'Broadband', false], ['12-24', 'Your pay', false], ['12-28', 'Water', false],
    ])
  })

  it('runs on into next month so the week after today always shows', () => {
    const calendar = monthCalendar(household(), '2026-12-29', 'ada')
    expect(calendar.until).toBe('2027-01-05')
    expect(monthCalendar(household(), '2026-12-24', 'ada').until).toBe('2026-12-31')
    expect(calendar.rows.every(row => row.date <= calendar.until)).toBe(true)
  })

  it('marks a pay that has landed as done, and names the other person’s', () => {
    expect(brief(household(), '2026-12-25', 'ben')).toContainEqual(['12-24', 'Ada’s pay', true])
  })

  /** Ada's January pay, due on 24 December, not yet confirmed. */
  const asking = () => undoConfirmPay(household(), '2027-01', 'ada')
  const AT = new Date('2026-12-24T09:00:00Z')

  it('keeps today’s pay to come until it is confirmed, and lets you confirm your own from its row', () => {
    const due = monthCalendar(asking(), '2026-12-24', 'ada').rows.find(row => row.name === 'Your pay')
    expect(due).toMatchObject({ done: false, confirm: true, month: '2027-01', personId: 'ada' })
    const hidden = monthCalendar(snoozePay(asking(), '2027-01', 'ada', '2026-12-24'), '2026-12-24', 'ada').rows.find(row => row.name === 'Your pay')
    expect(hidden).toMatchObject({ done: false, confirm: true })
    const landed = monthCalendar(confirmPay(asking(), '2027-01', 'ada', AT), '2026-12-24', 'ada').rows.find(row => row.name === 'Your pay')
    expect(landed?.done).toBe(true)
    expect(landed?.confirm).toBeUndefined()
    expect(monthCalendar(asking(), '2026-12-24', 'ben').rows.find(row => row.name === 'Ada’s pay')?.confirm).toBeUndefined()
  })

  it('offers Yes, it’s in on the list’s own pay row during the hour after Not yet', () => {
    const rows = comingUp(snoozePay(asking(), '2027-01', 'ada', '2026-12-24'), '2026-12-24', 'ada')
    expect(rows.find(row => row.name === 'Your pay')).toMatchObject({ editable: true, confirm: true })
  })

  it('leaves the other person’s own bills out, unless it is for both', () => {
    const own = ['12-15', 'Ben’s phone', true]
    expect(brief(household(), '2026-12-16', 'ada')).not.toContainEqual(own)
    expect(brief(household(), '2026-12-16', 'ben')).toContainEqual(own)
    expect(brief(household(), '2026-12-16', 'both')).toContainEqual(own)
  })

  it('puts a closed card bill still to pay on its due date', () => {
    expect(brief(carded(), '2026-12-16')).toContainEqual(['12-19', 'November bill', false])
  })
})
