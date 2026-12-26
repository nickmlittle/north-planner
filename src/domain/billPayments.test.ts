import { describe, expect, it } from 'vitest'
import { alreadyInBalance, recordBillPayment, removeBillPayment, updateBillPrice } from './billPayments'
import { decodeBudgetDocument, newBudgetDocument, type BudgetDocument } from './budgetDocument'
import { resolveBudget } from './monthlyBudget'
import { potBalance } from './potBalances'
import { potDetail } from './potDetail'
import { potReferences } from './potRemoval'
import { carriedOverByMonth } from './potSum'
import { billsBeforePayday, monthBills, potBillTotals } from './recurringBills'
import { setMonths } from '../test/months'

const TODAY = '2026-12-18'
const NOW = new Date('2026-12-18T12:00:00Z')

function household(): BudgetDocument {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  document.budget.accounts = [{ id: 'joint', name: 'Joint', provider: 'Monzo', ownerPersonIds: ['ada', 'ben'] }]
  document.budget.categories = [{ id: 'home', name: 'Home' }]
  document.budget.pots = [{ id: 'bills', name: 'Bills', accountId: 'joint' }, { id: 'spare', name: 'Spare', accountId: 'joint' }]
  document.budget.incomeSources = [{ id: 'a', personId: 'ada', name: 'Job', type: 'employment', baseAmountPence: 300000, changes: {}, payday: { day: 31, ifNotWorkingDay: 'previous' } }]
  setMonths(document.budget, { '2026-11': [{ id: 'insurance', name: 'Car insurance', categoryId: 'home', funding: 'equal', frequency: 'annually', entryAmountPence: 42000, amountPence: 3500, destination: { kind: 'pot', potId: 'bills' }, bill: { paidBy: 'direct-debit', day: 20, month: 12 } }] })
  const at = '2026-12-18T08:00:00.000Z'
  document.card = { cards: [], transactions: [], rules: [], statements: {}, months: {}, imports: [], pots: { bills: { kind: 'carries-over', checkedBalance: { pence: 15000, at } }, spare: { kind: 'carries-over', checkedBalance: { pence: 100000, at } } } }
  return document
}
const paid = (inBalance: boolean, potId = 'bills', pence = 42000) => ({ itemId: 'insurance', month: '2026-12', date: TODAY, pence, source: { kind: 'pot' as const, potId }, inBalance })
const holds = (document: BudgetDocument, potId: string, today = TODAY) => potBalance(document, potId, today).balancePence

describe('marking a bill as paid', () => {
  it('leaves the balance alone when the money was already out of what was entered', () => {
    const next = recordBillPayment(household(), paid(true), NOW)
    expect(holds(next, 'bills')).toBe(15000)
    expect(billsBeforePayday(next, 'bills', TODAY).pence).toBe(0)
    expect(potBalance(next, 'bills', TODAY).freePence).toBe(15000)
    // The bill's own date arriving doesn't take it again.
    expect(holds(next, 'bills', '2026-12-21')).toBe(15000)
  })

  it('takes it off now when the entered balance still had it', () => {
    const next = recordBillPayment(household(), paid(false, 'bills', 10000), NOW)
    expect(holds(next, 'bills')).toBe(5000)
    expect(holds(next, 'bills', '2026-12-21')).toBe(5000)
  })

  it('takes it from another pot and leaves the bill’s pot its money, carried over too', () => {
    const next = recordBillPayment(household(), paid(false, 'spare'), NOW)
    expect([holds(next, 'bills'), holds(next, 'spare'), holds(next, 'bills', '2026-12-21')]).toEqual([15000, 58000, 15000])
    expect(potBillTotals(monthBills(next, '2026-12', '2026-12-21'), 'bills').assumedPaidPence).toBe(0)
    expect(carriedOverByMonth(next, 'spare', '2026-12', TODAY).totalPence).toBe(carriedOverByMonth(household(), 'spare', '2026-12', TODAY).totalPence - 42000)
    expect(potReferences(next, 'spare').other).toBe(1)
  })

  it('is saved, and undone by removing it', () => {
    const next = recordBillPayment(recordBillPayment(household(), paid(false), NOW), paid(false, 'bills', 100), NOW)
    expect(next.card!.billPayments).toHaveLength(1)
    expect(decodeBudgetDocument(JSON.parse(JSON.stringify(next)))!.card!.billPayments).toHaveLength(1)
    const undone = removeBillPayment(next, 'insurance', '2026-12')
    expect(undone.card!.billPayments).toBeUndefined()
    expect(billsBeforePayday(undone, 'bills', TODAY).pence).toBe(42000)
  })

  it('keeps when it was first recorded when it’s corrected, unless it now comes off a balance entered since', () => {
    const first = '2026-12-01T09:00:00.000Z', later = new Date('2026-12-28T09:00:00.000Z')
    const at = (document: BudgetDocument) => document.card!.billPayments![0]!.at
    const entered = (iso: string) => { const document = household(); document.card!.pots.bills!.checkedBalance!.at = iso; return recordBillPayment(document, paid(false), new Date(first)) }
    const before = entered('2026-11-30T09:00:00.000Z'), since = entered('2026-12-05T09:00:00.000Z')
    expect(at(recordBillPayment(before, paid(false, 'bills', 100), later))).toBe(first)
    expect(at(recordBillPayment(since, paid(true, 'bills', 100), later))).toBe(first)
    const takenOff = recordBillPayment(since, paid(false, 'bills', 100), later)
    expect(at(takenOff)).toBe(later.toISOString())
    expect(potBalance(takenOff, 'bills', '2026-12-28').balancePence).toBe(14900)
    expect(at(recordBillPayment(before, paid(true, 'spare'), later))).toBe(later.toISOString())
    // Undo records the payment as it was, at its own time.
    for (const payment of [paid(false), paid(true)]) expect(at(recordBillPayment(takenOff, payment, new Date(first)))).toBe(first)
  })

  it('keeps when it was first recorded when the account it was paid from now has a main pot, which is the same place', () => {
    const first = '2026-12-01T09:00:00.000Z', source = { kind: 'account' as const, accountId: 'joint' }
    const document = recordBillPayment(household(), { ...paid(false), source }, new Date(first))
    document.budget.pots.push({ id: 'main', name: 'Main', accountId: 'joint', main: true })
    document.card!.accounts = { joint: { checkedBalance: { pence: 80000, at: '2026-12-18T08:00:00.000Z' } } }
    // The check made since already has it taken off, so it isn't taken off again or used to explain the check.
    const next = recordBillPayment(document, paid(true, 'main'), NOW)
    expect(next.card!.billPayments).toMatchObject([{ source: { kind: 'pot', potId: 'main' }, at: first }])
    expect([holds(document, 'main'), holds(next, 'main')]).toEqual([80000, 80000])
    // Another pot is still a new source.
    expect(recordBillPayment(document, paid(true, 'spare'), NOW).card!.billPayments![0]!.at).toBe(NOW.toISOString())
  })

  it('answers “was it already out?” from the dates, and not on the day of the check', () => {
    const at = '2026-12-18T08:00:00.000Z'
    expect([alreadyInBalance('2026-12-17', at), alreadyInBalance('2026-12-19', at), alreadyInBalance(TODAY, at)]).toEqual([true, false, undefined])
  })

  it('lists the payment as gone out, with who paid when another pot did', () => {
    const next = recordBillPayment(household(), paid(false, 'spare', 39500), NOW)
    const bills = potDetail(next, 'bills', TODAY)!
    expect(bills.due).toEqual([])
    expect(bills.spent).toMatchObject([{ name: 'Car insurance', date: TODAY, pence: 39500, elsewhere: 'Spare · Joint' }])
    expect(potDetail(next, 'spare', TODAY)!.spent).toMatchObject([{ name: 'Car insurance', pence: 39500 }])
  })

  it('can change the plan’s price from the next month', () => {
    const next = updateBillPrice(household(), 'insurance', '2027-01', 39500)
    const item = (month: string) => resolveBudget(next.budget, month).items[0]!
    expect([item('2026-12').entryAmountPence, item('2027-01').entryAmountPence, item('2027-01').amountPence]).toEqual([42000, 39500, 3292])
  })
})
