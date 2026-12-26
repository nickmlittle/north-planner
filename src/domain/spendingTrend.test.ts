import { describe, expect, it } from 'vitest'
import { recordBillPayment } from './billPayments'
import { newBudgetDocument, type BudgetDocument } from './budgetDocument'
import { monthSpending, PACE_AHEAD_MIN_PENCE, PACE_AHEAD_SHARE } from './cardSpending'
import { emptyCardTracker, statementFor, type CardTransaction, type SplitLine } from './cardTracker'
import type { BudgetDestination, BudgetItem } from './monthlyBudget'
import { monthToSort, potTrend, potTrendsFor, recordedDay, sideTrend } from './spendingTrend'
import { itemsIn, setMonth } from '../test/months'

const TODAY = '2026-12-20'
const MONTH = '2026-12'
const pot = (potId: string): BudgetDestination => ({ kind: 'pot', potId })
const card = { id: 'amex', name: 'Amex', closeDay: 24, dueDaysAfterClose: 25, payFromAccountId: 'joint', cardholders: [] }

let next = 0
const tx = (date: string, potId: string | null, pence: number, overrides: Partial<CardTransaction> = {}): CardTransaction => ({
  id: `t${next++}`, cardId: 'amex', date, description: 'SHOP', merchant: 'SHOP', amountPence: pence, kind: pence < 0 ? 'refund' : 'purchase', cardSuffix: '41001',
  statementKey: statementFor(date, card), importedAt: 'x',
  ...potId ? { sort: { lines: [{ amountPence: pence, destination: pot(potId) } as SplitLine], by: 'person' as const, at: 'x' } } : {}, ...overrides,
})
const item = (id: string, potId: string, pence: number, extra: Partial<BudgetItem> = {}): BudgetItem => ({ id, name: id, categoryId: 'c', entryAmountPence: pence, amountPence: pence, frequency: 'monthly', destination: pot(potId), funding: 'equal', ...extra })

/** Groceries 300 and Eating out 150 (with a £20 bill on the 5th) are Household's; Treats 120 is Ada's. */
function household(transactions: CardTransaction[], plan: BudgetItem[] = []): BudgetDocument {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  document.budget.categories = [{ id: 'c', name: 'Spending' }]
  document.budget.accounts = [
    { id: 'joint', name: 'Joint', provider: 'Monzo', ownerPersonIds: ['ada', 'ben'] },
    { id: 'ada-own', name: 'Ada', provider: 'Starling', ownerPersonIds: ['ada'] },
  ]
  document.budget.pots = [
    { id: 'groceries', name: 'Groceries', accountId: 'joint' }, { id: 'eating', name: 'Eating out', accountId: 'joint' },
    { id: 'rent', name: 'Rent', accountId: 'joint' }, { id: 'treats', name: 'Treats', accountId: 'ada-own' },
  ]
  setMonth(document.budget, '2026-08', [item('g', 'groceries', 30000), item('e', 'eating', 15000), item('eb', 'eating', 2000, { bill: { paidBy: 'direct-debit', day: 5 } }), item('t', 'treats', 12000), item('r', 'rent', 100000, { bill: { paidBy: 'direct-debit', day: 1 } }), ...plan])
  document.card = { ...emptyCardTracker(), cards: [card], pots: { rent: { carriesOver: true }, treats: { kind: 'tracked' } }, transactions }
  return document
}

/** A Sep–Nov of groceries at £200 by the 5th-7th and £100 on the 25th, all sorted. */
const history = (): CardTransaction[] => [
  tx('2026-09-05', 'groceries', 20000), tx('2026-09-25', 'groceries', 10000),
  tx('2026-10-06', 'groceries', 20000), tx('2026-10-25', 'groceries', 10000),
  tx('2026-11-07', 'groceries', 20000), tx('2026-11-25', 'groceries', 10000),
]
/** December to the 19th: £80 on the 3rd and £60 on the 10th, plus £10 of Treats on the 19th, which sets the recorded day. */
const december = (): CardTransaction[] => [tx('2026-12-03', 'groceries', 8000), tx('2026-12-10', 'groceries', 6000), tx('2026-12-19', 'treats', 1000)]

/** The sorted months a trend compares with, read through Groceries, which has a plan in every month. */
const sortedMonths = (document: BudgetDocument, month: string, today: string) => potTrend(document, 'groceries', month, today).comparison.months

describe('recordedDay and the sorted months', () => {
  it('reads the recorded day from the newest uploaded row', () => {
    expect(recordedDay(household(december()), TODAY)).toBe('2026-12-19')
    expect(recordedDay(household([]), TODAY)).toBeUndefined()
  })

  it('counts a month once its statements cover it and nothing in it is left to sort, newest first', () => {
    const document = household([...history(), ...december()])
    expect(sortedMonths(document, MONTH, TODAY)).toEqual(['2026-11', '2026-10', '2026-09'])
  })

  it('stops at three months, and at the earliest uploaded statement window', () => {
    const rows = [tx('2026-08-10', 'groceries', 5000), ...history(), ...december()]
    expect(sortedMonths(household(rows), MONTH, TODAY)).toEqual(['2026-11', '2026-10', '2026-09'])
    const late = household([tx('2026-10-06', 'groceries', 20000), tx('2026-11-07', 'groceries', 20000), ...december()])
    // The first statement closes on 24 October and starts on 25 September: September isn't covered from its 1st.
    expect(sortedMonths(late, MONTH, TODAY)).toEqual(['2026-11', '2026-10'])
  })

  it('does not count a month with a row still to sort or waiting', () => {
    const toSort = household([...history(), tx('2026-11-12', null, 4000), ...december()])
    expect(sortedMonths(toSort, MONTH, TODAY)).toEqual(['2026-10', '2026-09'])
    const waiting = household([...history(), tx('2026-10-12', null, 4000, { waiting: { on: { kind: 'discuss' }, at: 'x' } }), ...december()])
    expect(sortedMonths(waiting, MONTH, TODAY)).toEqual(['2026-11', '2026-09'])
  })

  it('does not count a month until spending is recorded to its last day, or from manual entries alone', () => {
    const early = household([...history(), tx('2026-11-20', 'groceries', 100)])
    expect(sortedMonths(early, '2026-12', '2026-12-02')).toEqual(['2026-10', '2026-09'])
    const manual = household([tx('2026-11-07', 'groceries', 20000, { id: 'manual:1' }), ...december()])
    expect(sortedMonths(manual, MONTH, TODAY)).toEqual([])
  })
})

describe('potTrendsFor', () => {
  it('gives each pot’s trend from one context, and nothing with no sorted month', () => {
    const document = household([...history(), ...december()])
    const trends = potTrendsFor(document, MONTH, TODAY)!
    for (const potId of ['groceries', 'eating', 'treats']) expect(trends(potId)).toEqual(potTrend(document, potId, MONTH, TODAY))
    expect(trends('groceries')).toBe(trends('groceries'))
    expect(potTrendsFor(household(december()), MONTH, TODAY)).toBeUndefined()
  })
})

describe('potTrend', () => {
  it('compares with the average of three sorted months and heads for spent plus what they add from here', () => {
    const trend = potTrend(household([...history(), ...december()]), 'groceries', MONTH, TODAY)
    expect(trend.comparison).toEqual({ kind: 'usual', months: ['2026-11', '2026-10', '2026-09'] })
    expect(trend.comparisonPence).toHaveLength(32)
    expect(trend.comparisonPence[19]).toBe(20000)
    expect(trend.comparisonPence[31]).toBe(30000)
    expect(trend.runningPence).toHaveLength(20)
    expect(trend.runningPence[2]).toBe(0)
    expect(trend.runningPence[3]).toBe(8000)
    expect(trend.runningPence[19]).toBe(14000)
    expect(trend).toMatchObject({ basis: 'estimate', plannedPence: 30000, spentPence: 14000, estimatePence: 24000, heavy: false, close: false, overPence: -6000 })
  })

  it('names the one sorted month', () => {
    const trend = potTrend(household([...history(), tx('2026-10-12', null, 4000), tx('2026-09-12', null, 4000), ...december()]), 'groceries', MONTH, TODAY)
    expect(trend.comparison.kind).toBe('month')
    expect(trend.comparison.months).toEqual(['2026-11'])
    expect(trend.estimatePence).toBe(14000 + 10000)
  })

  it('uses the plan’s even pace and gives no estimate with no sorted month', () => {
    const trend = potTrend(household(december()), 'groceries', MONTH, TODAY)
    expect(trend.comparison).toEqual({ kind: 'pace', months: [] })
    expect(trend.comparisonPence[0]).toBe(0)
    expect(trend.comparisonPence[31]).toBe(30000)
    expect(trend.comparisonPence[10]).toBe(Math.round(30000 * 10 / 31))
    expect(trend.estimatePence).toBeUndefined()
    expect(trend.basis).toBe('pace')
    // Even pace on the 20th is 30000 × 20 / 31 = 19355; £140 spent is well behind it.
    expect(trend.heavy).toBe(false)
    expect(trend.overPence).toBe(14000 - Math.round(30000 * 20 / 31))
  })

  it('falls back to the even pace for a pot with no plan in the sorted months, still with an estimate', () => {
    const rows = [...history(), tx('2026-09-09', 'treats', 3000), tx('2026-12-02', 'treats', 4000), ...december()]
    const document = household(rows)
    // Treats is planned from August, so give it a month with no plan by planning it only from December.
    setMonth(document.budget, '2026-08', itemsIn(document.budget, '2026-08').filter(row => row.id !== 't'))
    setMonth(document.budget, '2026-12', [...itemsIn(document.budget, '2026-08'), item('t', 'treats', 12000)])
    const trend = potTrend(document, 'treats', MONTH, TODAY)
    expect(trend.comparison).toEqual({ kind: 'pace', months: [] })
    expect(trend.basis).toBe('estimate')
    // £50 spent by the 19th, plus the even share of the days left: 12000 × (31 − 19) / 31.
    expect(trend.estimatePence).toBe(5000 + Math.round(12000) - Math.round(12000 * 19 / 31))
  })

  it('ends the line at what monthSpending counts, with bills on their day and held rows left out', () => {
    const held = tx('2026-12-08', 'eating', 9000)
    held.sort!.lines[0]!.expectingBack = true
    const rows = [...history(), tx('2026-12-04', 'eating', 3000), held, tx('2026-12-12', 'eating', 2500), tx('2026-12-19', 'treats', 1000)]
    const document = household(rows)
    const trend = potTrend(document, 'eating', MONTH, TODAY)
    const row = monthSpending(document, MONTH, TODAY).rows.find(item => item.key === 'pot:eating')!
    expect(row.spentPence).toBe(3000 + 2500 + 2000)
    expect(trend.runningPence.at(-1)).toBe(row.spentPence + row.takenPence)
    expect(trend.spentPence).toBe(row.spentPence + row.takenPence)
    // The £20 bill lands on the 5th, the held £90 never appears.
    expect(trend.runningPence[4]).toBe(3000)
    expect(trend.runningPence[5]).toBe(5000)
    expect(trend.runningPence[8]).toBe(5000)
    expect(trend.runningPence[12]).toBe(7500)
  })

  it('does not count a bill between the recorded day and today twice in the estimate', () => {
    const rows = [...history(), tx('2026-12-15', 'eating', 1000)]
    const document = household(rows, [item('eb2', 'eating', 2000, { bill: { paidBy: 'direct-debit', day: 18 } })])
    const trend = potTrend(document, 'eating', MONTH, TODAY)
    const row = monthSpending(document, MONTH, TODAY).rows.find(item => item.key === 'pot:eating')!
    expect(row.spentPence).toBe(1000 + 2000 + 2000)
    expect(trend.spentPence).toBe(row.spentPence)
    expect(trend.estimatePence).toBe(row.spentPence)
  })

  describe('bills that differ from the sorted months', () => {
    /** Eating out with £5 of card spend on the 20th of each sorted month, £10 on 15 December, and these bills in the sorted months and in December. */
    const eating = (sortedBill: BudgetItem | undefined, decemberBill: BudgetItem | undefined) => {
      const rows = ['2026-09', '2026-10', '2026-11'].map(month => tx(`${month}-20`, 'eating', 500))
      const document = household([...rows, tx('2026-12-15', 'eating', 1000)])
      const base = [item('e', 'eating', 15000)]
      setMonth(document.budget, '2026-08', [...base, ...sortedBill ? [sortedBill] : []])
      setMonth(document.budget, '2026-12', [...base, ...decemberBill ? [decemberBill] : []])
      const trend = potTrend(document, 'eating', MONTH, TODAY)
      const row = monthSpending(document, MONTH, TODAY).rows.find(row => row.key === 'pot:eating')!
      expect(trend.spentPence).toBe(row.spentPence)
      expect(trend.estimatePence).toBeGreaterThanOrEqual(trend.spentPence)
      return trend
    }
    const bill = (pence: number, day: number) => item('eb', 'eating', pence, { bill: { paidBy: 'direct-debit', day } })

    it('counts a bill that is new this month once, as spent', () => {
      expect(eating(undefined, bill(2000, 18))).toMatchObject({ spentPence: 3000, estimatePence: 3500 })
    })

    it('counts a bill that moved day once', () => {
      expect(eating(bill(2000, 5), bill(2000, 18))).toMatchObject({ spentPence: 3000, estimatePence: 3500 })
    })

    it('counts a bill whose amount changed at its new amount', () => {
      expect(eating(bill(2000, 18), bill(2500, 18))).toMatchObject({ spentPence: 3500, estimatePence: 4000 })
    })

    it('adds a bill still to come this month once', () => {
      expect(eating(bill(2000, 25), bill(2000, 25))).toMatchObject({ spentPence: 1000, estimatePence: 3500 })
      expect(eating(undefined, bill(2000, 25))).toMatchObject({ spentPence: 1000, estimatePence: 3500 })
    })
  })

  it('adds what the previous month’s next-month cover took', () => {
    const document = household([...december()])
    document.card!.months = { '2026-11': { covers: [{ potId: 'groceries', amountPence: 2500, source: { kind: 'next-month' } }] } } as never
    const trend = potTrend(document, 'groceries', MONTH, TODAY)
    const row = monthSpending(document, MONTH, TODAY).rows.find(item => item.key === 'pot:groceries')!
    expect(row.takenPence).toBe(2500)
    expect(trend.runningPence.at(-1)).toBe(row.spentPence + row.takenPence)
  })

  it('dips on a refund bigger than the day’s spend, without breaking the line or the estimate', () => {
    const rows = [...history(), tx('2026-12-03', 'groceries', 8000), tx('2026-12-10', 'groceries', 2000), tx('2026-12-10', 'groceries', -5000), tx('2026-12-19', 'treats', 1000)]
    const trend = potTrend(household(rows), 'groceries', MONTH, TODAY)
    expect(trend.runningPence[9]).toBe(8000)
    expect(trend.runningPence[10]).toBe(5000)
    expect(trend.runningPence.at(-1)).toBe(5000)
    expect(trend.estimatePence).toBe(5000 + 10000)
    expect(trend.runningPence.every(value => Number.isFinite(value))).toBe(true)
  })

  it('gives an empty line and no estimate when nothing is recorded in the month yet', () => {
    const rows = [...history(), tx('2026-11-30', 'treats', 1000)]
    const trend = potTrend(household(rows), 'groceries', MONTH, '2026-12-02')
    expect(trend.runningPence).toEqual([])
    expect(trend.estimatePence).toBeUndefined()
    expect(trend.spentPence).toBe(0)
    expect(trend.heavy).toBe(false)
    expect(trend.comparisonPence).toHaveLength(32)
  })

  it('runs the line to the month end for a month that is over', () => {
    const rows = [...history(), tx('2026-12-03', 'groceries', 8000), tx('2026-12-28', 'groceries', 1000)]
    const trend = potTrend(household(rows), 'groceries', '2026-11', TODAY)
    expect(trend.runningPence).toHaveLength(31)
    expect(trend.runningPence.at(-1)).toBe(30000)
  })

  it('shows a tracked pot with spending but no plan as spent, with no more estimate than that, and never heavy', () => {
    const noPlan = (rows: CardTransaction[]) => {
      const document = household([...rows, tx('2026-12-11', 'eating', 1200)])
      setMonth(document.budget, '2026-08', itemsIn(document.budget, '2026-08').filter(row => row.id !== 'e' && row.id !== 'eb'))
      return document
    }
    const sorted = noPlan([...history(), ...december()])
    const trend = potTrend(sorted, 'eating', MONTH, TODAY)
    expect(trend).toMatchObject({ plannedPence: 0, spentPence: 1200, heavy: false, close: false })
    expect(trend.estimatePence).toBeUndefined()
    expect(sideTrend(sorted, 'household', MONTH, TODAY).heavyPotIds).toEqual([])
    expect(potTrend(noPlan(december()), 'eating', MONTH, TODAY)).toMatchObject({ plannedPence: 0, spentPence: 1200, heavy: false, basis: 'pace' })
  })
})

describe('heavy and close', () => {
  /** A pot planned at `plan` whose three sorted months add nothing after the 19th, so the estimate is what's spent. */
  const withPlan = (plan: number, spent: number) => {
    const rows = ['2026-09', '2026-10', '2026-11'].map(month => tx(`${month}-05`, 'treats', 1000))
    const document = household([...rows, tx('2026-12-19', 'treats', spent)])
    setMonth(document.budget, '2026-08', [item('t', 'treats', plan)])
    return potTrend(document, 'treats', MONTH, TODAY)
  }

  it('uses the shared constants', () => {
    expect(PACE_AHEAD_MIN_PENCE).toBe(1000)
    expect(PACE_AHEAD_SHARE).toBe(0.1)
  })

  it('is heavy at £10 over a small plan and not a penny under', () => {
    // Plan £50: 10% is £5, so the £10 floor decides.
    expect(withPlan(5000, 6000).heavy).toBe(true)
    expect(withPlan(5000, 5999).heavy).toBe(false)
  })

  it('is heavy at 10% over a large plan and not a penny under', () => {
    expect(withPlan(30000, 33000).heavy).toBe(true)
    expect(withPlan(30000, 32999).heavy).toBe(false)
  })

  it('is close to plan when over by less than that, at the pound it is shown to, and not otherwise', () => {
    expect(withPlan(30000, 32999)).toMatchObject({ close: true, heavy: false, overPence: 2999 })
    expect(withPlan(30000, 30040).close).toBe(false)
    expect(withPlan(30000, 29999).close).toBe(false)
    expect(withPlan(30000, 33000).close).toBe(false)
  })

  it('keeps today’s even-pace rule with no sorted month', () => {
    const expected = Math.round(30000 * 20 / 31)
    const at = (spent: number) => household([tx('2026-12-03', 'groceries', spent), tx('2026-12-19', 'groceries', 100)])
    // The 19th's £1 counts too, so take it off the spend.
    expect(potTrend(at(expected + 3000 - 100), 'groceries', MONTH, TODAY).heavy).toBe(true)
    expect(potTrend(at(expected + 2999 - 100), 'groceries', MONTH, TODAY).heavy).toBe(false)
    expect(monthSpending(at(expected + 3000 - 100), MONTH, TODAY).rows.find(row => row.key === 'pot:groceries')!.status).toBe('ahead')
  })
})

describe('sideTrend', () => {
  it('sums a side’s tracked pots and lists them', () => {
    const document = household([...history(), ...december(), tx('2026-12-04', 'eating', 3000)])
    const household_ = sideTrend(document, 'household', MONTH, TODAY)
    const groceries = potTrend(document, 'groceries', MONTH, TODAY), eating = potTrend(document, 'eating', MONTH, TODAY)
    expect(household_.pots.map(row => row.potId).sort()).toEqual(['eating', 'groceries'])
    expect(household_.plannedPence).toBe(groceries.plannedPence + eating.plannedPence)
    expect(household_.runningPence.at(-1)).toBe(groceries.spentPence + eating.spentPence)
    expect(household_.comparisonPence[31]).toBe(groceries.comparisonPence[31]! + eating.comparisonPence[31]!)
    expect(household_.estimatePence).toBe(groceries.estimatePence! + eating.estimatePence!)
    expect(household_.basis).toBe('estimate')
    const ada = sideTrend(document, 'ada', MONTH, TODAY)
    expect(ada.pots.map(row => row.potId)).toEqual(['treats'])
    expect(ada.runningPence.at(-1)).toBe(1000)
  })

  it('counts a tracked pot with spending and no plan in the side, and says how much is in such pots', () => {
    const document = household([...history(), ...december(), tx('2026-12-12', 'gifts', 9000)])
    document.budget.pots.push({ id: 'gifts', name: 'Gifts', accountId: 'joint' })
    const side = sideTrend(document, 'household', MONTH, TODAY)
    expect(side.unplanned).toEqual({ potIds: ['gifts'], pence: 9000 })
    expect(side.estimatePence).toBe(sideTrend(household([...history(), ...december()]), 'household', MONTH, TODAY).estimatePence! + 9000)
    expect(sideTrend(document, 'ada', MONTH, TODAY).unplanned).toEqual({ potIds: [], pence: 0 })
  })

  it('counts the month’s unsorted and waiting rows against the side that pays the card only', () => {
    const rows = [...history(), ...december(), tx('2026-12-14', null, 6000), tx('2026-12-15', null, 5169, { waiting: { on: { kind: 'discuss' }, at: 'x' } }), tx('2026-11-14', null, 9999), tx('2026-12-16', null, -1000)]
    const document = household(rows)
    expect(sideTrend(document, 'household', MONTH, TODAY).toSortPence).toBe(6000 + 5169 - 1000)
    expect(sideTrend(document, 'ada', MONTH, TODAY).toSortPence).toBe(0)
    expect(sideTrend(household(rows), 'household', '2026-11', TODAY).toSortPence).toBe(9999)
  })

  describe('a tracked pot with no plan beside a planned one on track', () => {
    const unplanned = (rows: CardTransaction[]) => {
      const document = household(rows)
      setMonth(document.budget, '2026-08', itemsIn(document.budget, '2026-08').filter(row => row.id !== 'e' && row.id !== 'eb'))
      document.card!.upToDate = { amex: new Date('2026-12-20T09:00:00Z').toISOString() }
      return document
    }
    const homeStatuses = (document: BudgetDocument) => {
      const home = monthSpending(document, MONTH, TODAY).rows
      return [home.find(row => row.key === 'pot:groceries')!.status, home.find(row => row.key === 'pot:eating')!.status]
    }

    it('counts a small unplanned spend in the sums and stays on track (sorted history)', () => {
      const side = sideTrend(unplanned([...history(), ...december(), tx('2026-12-11', 'eating', 2000)]), 'household', MONTH, TODAY)
      expect(side.plannedPence).toBe(30000)
      expect(side.spentPence).toBe(14000 + 2000)
      expect(side.estimatePence).toBe(side.pots.reduce((total, row) => total + (row.trend.estimatePence ?? row.trend.spentPence), 0))
      expect(side.heavy).toBe(false)
      expect(side.status).toBe('on-track')
    })

    it('counts a large unplanned spend against the plan: the side is heavy with no pot named (sorted history)', () => {
      const document = unplanned([...history(), ...december(), tx('2026-12-11', 'eating', 40000)])
      const side = sideTrend(document, 'household', MONTH, TODAY)
      expect(homeStatuses(document)).toEqual(['on-track', 'one-offs'])
      expect(side.heavyPotIds).toEqual([])
      expect(side.heavy).toBe(true)
      expect(side.overPence).toBe(side.estimatePence! - 30000)
      expect(side.status).toBe('attention')
    })

    it('does the same on an even pace', () => {
      const small = sideTrend(unplanned([...december(), tx('2026-12-11', 'eating', 2000)]), 'household', MONTH, TODAY)
      expect(small.basis).toBe('pace')
      expect(small.heavy).toBe(false)
      expect(small.status).toBe('on-track')
      const side = sideTrend(unplanned([...december(), tx('2026-12-11', 'eating', 40000)]), 'household', MONTH, TODAY)
      expect(side.heavyPotIds).toEqual([])
      expect(side.heavy).toBe(true)
      expect(side.status).toBe('attention')
    })

    it('is never heavy when the side has no plan at all', () => {
      for (const rows of [[...history(), ...december(), tx('2026-12-11', 'eating', 90000)], [...december(), tx('2026-12-11', 'eating', 90000)]]) {
        const document = unplanned(rows)
        setMonth(document.budget, '2026-08', itemsIn(document.budget, '2026-08').filter(row => row.id !== 'g'))
        const side = sideTrend(document, 'household', MONTH, TODAY)
        expect(side.plannedPence).toBe(0)
        expect(side.heavy).toBe(false)
        expect(side.close).toBe(false)
        expect(side.status).toBe('on-track')
      }
    })
  })

  it('says still-to-sort could tip a side only when it is more than the room left under the plan and nothing is heavy', () => {
    const document = household([...history(), ...december(), tx('2026-12-18', null, 99999)])
    document.card!.upToDate = { amex: new Date('2026-12-20T09:00:00Z').toISOString() }
    const side = sideTrend(document, 'household', MONTH, TODAY)
    expect(side.sortTips).toBe(true)
    expect(side.status).toBe('stale')
    const small = household([...history(), ...december(), tx('2026-12-18', null, 500)])
    small.card!.upToDate = document.card!.upToDate
    expect(sideTrend(small, 'household', MONTH, TODAY).sortTips).toBe(false)
    expect(sideTrend(document, 'ada', MONTH, TODAY).sortTips).toBe(false)
  })

  it('gives each pot its own trend, in order, and the money spent from a side’s savings pots', () => {
    const document = household([...history(), ...december(), tx('2026-12-04', 'holidays', 64000), tx('2026-12-05', 'holidays', 1000, { sort: { lines: [{ amountPence: 1000, destination: pot('holidays') }], by: 'person', at: 'x', } })])
    document.budget.pots.push({ id: 'holidays', name: 'Holidays', accountId: 'joint' })
    document.card!.pots = { ...document.card!.pots, holidays: { kind: 'saving' } }
    const side = sideTrend(document, 'household', MONTH, TODAY)
    expect(side.pots.map(row => row.potId)).toEqual(['groceries', 'eating'])
    expect(side.pots[0]!.trend).toEqual(potTrend(document, 'groceries', MONTH, TODAY))
    expect(side.savingsSpent).toEqual([{ potId: 'holidays', pence: 65000 }])
    expect(sideTrend(document, 'ada', MONTH, TODAY).savingsSpent).toEqual([])
  })

  it('says how a month ended as what was spent against the plan', () => {
    const rows = [...history(), tx('2026-12-03', 'groceries', 8000), tx('2026-12-28', 'groceries', 1000)]
    const document = household(rows)
    const side = sideTrend(document, 'household', '2026-11', TODAY)
    expect(side.ended).toBe(true)
    expect(side.overPence).toBe(side.spentPence - side.plannedPence)
    expect(potTrend(document, 'groceries', '2026-11', TODAY).overPence).toBe(0)
  })

  it('counts a month’s money still to sort whoever pays it', () => {
    const document = household([...history(), ...december(), tx('2026-12-14', null, 6000), tx('2026-11-14', null, 9999)])
    expect(monthToSort(document, MONTH, TODAY)).toBe(6000)
    expect(monthToSort(document, '2026-11', TODAY)).toBe(9999)
  })

  it('reports fixed costs from the side’s bills pots', () => {
    const document = household(december())
    expect(sideTrend(document, 'household', MONTH, TODAY).fixedCosts).toEqual({ paidPence: 100000, allPence: 100000, toCome: 0 })
    setMonth(document.budget, '2026-08', [...itemsIn(document.budget, '2026-08'), item('r2', 'rent', 4500, { bill: { paidBy: 'direct-debit', day: 28 } })])
    expect(sideTrend(document, 'household', MONTH, TODAY).fixedCosts).toEqual({ paidPence: 100000, allPence: 104500, toCome: 1 })
    expect(sideTrend(document, 'ada', MONTH, TODAY).fixedCosts).toEqual({ paidPence: 0, allPence: 0, toCome: 0 })
  })

  describe('status', () => {
    const fresh = (document: BudgetDocument) => { document.card!.upToDate = { amex: new Date('2026-12-20T09:00:00Z').toISOString() }; return document }

    it('is On track when nothing is heavy, the card is fresh and nothing to sort would tip it', () => {
      expect(sideTrend(fresh(household([...history(), ...december()])), 'household', MONTH, TODAY).status).toBe('on-track')
    })

    it('needs attention when the side or a pot is heavy', () => {
      const rows = [...history(), tx('2026-12-03', 'groceries', 26000), tx('2026-12-19', 'treats', 1000)]
      const side = sideTrend(fresh(household(rows)), 'household', MONTH, TODAY)
      expect(side.heavyPotIds).toEqual(['groceries'])
      expect(side.status).toBe('attention')
    })

    it('is Not up to date when the upload is stale', () => {
      expect(sideTrend(household([...history(), ...december()]), 'household', MONTH, TODAY).status).toBe('stale')
    })

    it('counts the days of card spending that are missing while the upload is stale, and none when it is fresh', () => {
      const rows = [...history(), ...december()]
      const stale = sideTrend(household(rows), 'household', MONTH, TODAY)
      expect(recordedDay(household(rows), TODAY)).toBe('2026-12-19')
      expect(stale.missingDays).toBe(1)
      expect(sideTrend(fresh(household(rows)), 'household', MONTH, TODAY).missingDays).toBe(0)
    })

    it('is Not up to date when what is still to sort is more than the room left', () => {
      const rows = [...history(), ...december(), tx('2026-12-18', null, 99999)]
      const document = fresh(household(rows))
      const side = sideTrend(document, 'household', MONTH, TODAY)
      expect(side.toSortPence).toBeGreaterThan(side.plannedPence - side.estimatePence!)
      expect(side.status).toBe('stale')
      // The same rows count against nobody else.
      expect(sideTrend(document, 'ada', MONTH, TODAY).status).toBe('on-track')
    })

    it('has no status for nothing recorded unless the upload is stale, and none once the month is over', () => {
      const rows = [...history(), tx('2026-11-30', 'treats', 1000)]
      expect(sideTrend(fresh(household(rows)), 'household', MONTH, '2026-12-02').status).toBeUndefined()
      expect(sideTrend(household(rows), 'household', MONTH, '2026-12-02').status).toBe('stale')
      expect(sideTrend(fresh(household([...history(), ...december()])), 'household', '2026-11', TODAY).status).toBeUndefined()
    })
  })
})

describe('a bill paid from an account before one of its pots became the main balance', () => {
  it('is in that pot’s line and its estimate, as if it were paid from the pot', () => {
    const paidFrom = (source: BudgetDestination) => {
      const document = household([...history(), ...december()])
      document.budget.pots.find(row => row.id === 'eating')!.main = true
      return potTrend(recordBillPayment(document, { itemId: 'eb', month: MONTH, date: '2026-12-05', pence: 2000, source, inBalance: false }, new Date('2026-12-05T09:00:00Z')), 'eating', MONTH, TODAY)
    }
    expect(paidFrom({ kind: 'account', accountId: 'joint' })).toMatchObject({ spentPence: 2000, estimatePence: 2000 })
    expect(paidFrom({ kind: 'account', accountId: 'joint' })).toEqual(paidFrom(pot('eating')))
  })
})
