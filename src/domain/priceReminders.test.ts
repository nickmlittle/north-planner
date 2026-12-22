import { describe, expect, it } from 'vitest'
import { decodeBudgetDocument, newBudgetDocument, type BudgetDocument } from './budgetDocument'
import type { BudgetItem, RecurringBill } from './budgetItem'
import { itemsAt } from './datedItems'
import { setItemPrice } from './itemPrices'
import { updateBudgetAtMonth } from './monthlyBudget'
import { answerPriceRise, cancelledFrom, dayBeforePayment, priceRisesInView, readPriceReminders, setPriceReminder, undoPriceRiseAnswer } from './priceReminders'
import { renewalsInView } from './recurringBills'
import { noting, type Press } from './undo'

const film: BudgetItem = { id: 'film', name: 'Film club', categoryId: 'c', entryAmountPence: 299, amountPence: 299, frequency: 'monthly', destination: { kind: 'pot', potId: 'subs' }, funding: 'equal', bill: { paidBy: 'direct-debit', day: 14 } }
const priced = (document: BudgetDocument, from: string, pence: number | null) => ({ ...document, budget: setItemPrice(document.budget, 'film', { from, pence }) })
/** Film club: £2.99 from December, £8.99 from June, ticked. */
function plan(extra: Partial<BudgetItem> = {}, reminder: Parameters<typeof setPriceReminder>[2] | null = {}): BudgetDocument {
  const base = newBudgetDocument()
  const document: BudgetDocument = {
    ...base, household: { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] },
    budget: { ...base.budget, accounts: [{ id: 'joint', name: 'Joint', provider: 'Monzo', accountTypeId: 'current-account', ownerPersonIds: ['ada', 'ben'] }], pots: [{ id: 'subs', name: 'Subscriptions', accountId: 'joint' }], categories: [{ id: 'c', name: 'Home' }] },
  }
  document.budget = updateBudgetAtMonth(document.budget, '2026-12', () => [{ ...film, ...extra }])
  const risen = priced(document, '2027-06', 899)
  return reminder ? setPriceReminder(risen, 'film', reminder) : risen
}
const noDay = { bill: undefined }
const view = (document: BudgetDocument, today: string) => priceRisesInView(document, today)
const seen = (document: BudgetDocument, today: string) => view(document, today).map(row => row.rise)
const prices = (document: BudgetDocument, ...months: string[]) => months.map(month => itemsAt(document.budget.items, month)[0]?.entryAmountPence ?? null)

describe('dayBeforePayment', () => {
  it('is the day before the bill, or before the month when the day isn’t known', () => {
    expect(dayBeforePayment('2027-06', 14)).toBe('2027-06-13')
    expect(dayBeforePayment('2027-06')).toBe('2027-05-31')
    expect(dayBeforePayment('2027-06', 1)).toBe('2027-05-31')
    expect(dayBeforePayment('2027-03')).toBe('2027-02-28')
    expect(dayBeforePayment('2028-02', 'last')).toBe('2028-02-28')
    expect(dayBeforePayment('2027-02', 'last')).toBe('2027-02-27')
  })
})

describe('priceRisesInView', () => {
  it('shows from two weeks before the cancel-by date to four weeks after the rise', () => {
    expect(seen(plan(), '2027-05-29')).toEqual([])
    expect(view(plan(), '2027-05-30')).toEqual([expect.objectContaining({ rise: '2027-06', date: '2027-06-14', dayKnown: true, wasPence: 299, pence: 899, cancelBy: '2027-06-13', late: false })])
    expect(view(plan(), '2027-06-13')[0]!.late).toBe(false)
    expect(view(plan(), '2027-06-14')[0]!.late).toBe(true)
    expect(seen(plan(), '2027-07-12')).toEqual(['2027-06'])
    expect(seen(plan(), '2027-07-13')).toEqual([])
  })
  it('with only a month, cancels by the end of the one before', () => {
    expect(seen(plan(noDay), '2027-05-16')).toEqual([])
    expect(view(plan(noDay), '2027-05-17')[0]).toMatchObject({ cancelBy: '2027-05-31', dayKnown: false, late: false })
    expect(view(plan(noDay), '2027-06-01')[0]!.late).toBe(true)
  })
  it('a chosen date counts, and isn’t said to have gone up before it', () => {
    const early = plan({}, { cancelBy: { rise: '2027-06', date: '2027-05-15' } })
    expect(seen(early, '2027-05-01')).toEqual(['2027-06'])
    expect(view(early, '2027-05-20')[0]).toMatchObject({ cancelBy: '2027-05-15', late: false })
    const inMonth = plan(noDay, { cancelBy: { rise: '2027-06', date: '2027-06-13' } })
    expect(view(inMonth, '2027-06-13')[0]!.late).toBe(false)
    expect(view(inMonth, '2027-06-14')[0]!.late).toBe(true)
  })
  it('works the date out again once the rise moves', () => {
    const chosen = plan({}, { cancelBy: { rise: '2027-06', date: '2027-05-15' } })
    const moved = { ...chosen, budget: setItemPrice(chosen.budget, 'film', { from: '2027-08', pence: 899 }, '2027-06') }
    expect(seen(moved, '2027-06-10')).toEqual([])
    expect(view(moved, '2027-08-01')[0]).toMatchObject({ rise: '2027-08', cancelBy: '2027-08-13' })
  })
  it('only asks when ticked, and only about a rise', () => {
    const today = '2027-06-08'
    expect(seen(plan({}, null), today)).toEqual([])
    expect(seen(priced(plan(), '2027-06', 199), today)).toEqual([])
    expect(seen(priced(plan(), '2027-06', null), today)).toEqual([])
    // Back after a stop, at a higher price: it starts again, so nothing goes up.
    expect(seen(priced(priced(plan(), '2027-05', null), '2027-06', 899), today)).toEqual([])
    const removed = { ...plan(), budget: { ...plan().budget, items: [] } }
    expect(seen(removed, today)).toEqual([])
  })
  it('leaves yearly items to their renewal', () => {
    const bill: RecurringBill = { paidBy: 'direct-debit', day: 14, month: 6 }
    const yearly = plan({ frequency: 'annually', entryAmountPence: 1200, amountPence: 100, bill })
    const risen = { ...yearly, budget: setItemPrice(yearly.budget, 'film', { from: '2027-06', pence: 4800 }) }
    expect(seen(risen, '2027-06-08')).toEqual([])
    expect(renewalsInView(risen, '2027-06-08')).toHaveLength(1)
    // Made yearly by the change itself.
    const switched = { ...plan(), budget: updateBudgetAtMonth(plan().budget, '2027-06', rows => rows.map(row => ({ ...row, frequency: 'annually' as const, entryAmountPence: 9000, amountPence: 750, bill }))) }
    expect(seen(switched, '2027-06-08')).toEqual([])
  })
  it('asks about two rises one at a time', () => {
    const twice = priced(plan(), '2027-07', 1299)
    expect(seen(twice, '2027-07-05')).toEqual(['2027-06'])
    const kept = answerPriceRise(twice, 'film', '2027-06', 'keep', '2027-07-05')
    expect(seen(kept, '2027-07-05')).toEqual(['2027-07'])
    expect(seen(answerPriceRise(kept, 'film', '2027-07', 'keep', '2027-07-05'), '2027-07-05')).toEqual([])
  })
})

describe('answerPriceRise', () => {
  const now = new Date('2027-06-08T09:00:00.000Z')
  it('keeps the plan as it is and doesn’t ask again, even at another price', () => {
    const before = plan(), kept = answerPriceRise(before, 'film', '2027-06', 'keep', '2027-06-08', now)
    expect(kept.budget).toBe(before.budget)
    expect(kept.priceReminders).toEqual({ film: { answered: { rise: '2027-06', at: now.toISOString() } } })
    expect(seen(kept, '2027-06-20')).toEqual([])
    expect(seen(priced(kept, '2027-06', 999), '2027-06-20')).toEqual([])
  })
  it('stops it from the rise, or from the next payment not yet taken', () => {
    expect(prices(answerPriceRise(plan(), 'film', '2027-06', 'cancelled', '2027-06-08', now), '2027-05', '2027-06', '2027-12')).toEqual([299, null, null])
    expect(cancelledFrom(plan(), 'film', '2027-06', '2027-06-14')).toBe('2027-07')
    expect(cancelledFrom(plan(), 'film', '2027-06', '2027-07-12')).toBe('2027-07')
    expect(cancelledFrom(plan(noDay), 'film', '2027-06', '2027-06-01')).toBe('2027-07')
    const late = answerPriceRise(plan(), 'film', '2027-06', 'cancelled', '2027-06-20', now)
    expect(prices(late, '2027-06', '2027-07')).toEqual([899, null])
    expect(seen(late, '2027-06-20')).toEqual([])
  })
  it('undoes either answer, and nothing once the item has changed since', () => {
    for (const answer of ['keep', 'cancelled'] as const) {
      const press: Press = {}, before = plan()
      const after = noting(press, current => answerPriceRise(current, 'film', '2027-06', answer, '2027-06-08', now))(before)
      expect(undoPriceRiseAnswer(press, 'film')(after)).toEqual(before)
      const renamed = { ...after, budget: updateBudgetAtMonth(after.budget, '2027-01', rows => rows.map(row => ({ ...row, name: 'Films' }))) }
      expect(undoPriceRiseAnswer(press, 'film')(renamed)).toBe(renamed)
    }
  })
})

describe('what’s saved', () => {
  it('drops a bad reminder without refusing the budget, and adds nothing when there are none', () => {
    const saved = JSON.parse(JSON.stringify(plan({}, null)))
    expect(JSON.stringify(decodeBudgetDocument(structuredClone(saved)))).toBe(JSON.stringify(saved))
    expect(decodeBudgetDocument({ ...saved, priceReminders: { film: {}, gone: 'yes', bad: { cancelBy: { rise: 'June', date: '2027-06-13' } } } })!.priceReminders).toEqual({ film: {}, bad: {} })
    for (const bad of ['film', null, [], 3]) expect('priceReminders' in decodeBudgetDocument({ ...saved, priceReminders: bad })!).toBe(false)
    expect(readPriceReminders({ film: { answered: { rise: '2027-06' } } })).toEqual({ film: {} })
  })
  it('takes the key with the last one', () => {
    expect('priceReminders' in setPriceReminder(plan(), 'film', undefined)).toBe(false)
    const none = plan({}, null)
    expect(setPriceReminder(none, 'film', undefined)).toBe(none)
  })
})
