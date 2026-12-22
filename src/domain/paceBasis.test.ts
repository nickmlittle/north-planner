import { describe, expect, it, vi } from 'vitest'
import { newBudgetDocument, type BudgetDocument } from './budgetDocument'
import { monthSpending, paceIfPlaced } from './cardSpending'
import { emptyCardTracker, statementFor, type CardTransaction, type SplitLine } from './cardTracker'
import { homeSections, paceWords } from './homeSections'
import { householdState } from './householdState'
import type { BudgetDestination, BudgetItem } from './monthlyBudget'
import { aheadText, impactText, optionPaceText } from '../formatting/paceLabels'
import { verdict } from './verdict'
import * as trend from './spendingTrend'
import { setMonth } from '../test/months'

vi.mock('./spendingTrend', async importOriginal => {
  const actual = await importOriginal<typeof import('./spendingTrend')>()
  return { ...actual, potTrendsFor: vi.fn(actual.potTrendsFor) }
})

/**
 * One pace rule everywhere: once a month is sorted a pot is heavy by its estimate; with none, the even pace.
 * Groceries plans £300. The history months are Sep–Nov, all sorted.
 */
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
const item = (id: string, potId: string, pence: number): BudgetItem => ({ id, name: id, categoryId: 'c', entryAmountPence: pence, amountPence: pence, frequency: 'monthly', destination: pot(potId), funding: 'equal' })

function household(transactions: CardTransaction[]): BudgetDocument {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  document.workflow.setupComplete = true
  document.budget.categories = [{ id: 'c', name: 'Spending' }]
  document.budget.accounts = [{ id: 'joint', name: 'Joint', provider: 'Monzo', ownerPersonIds: ['ada', 'ben'] }]
  document.budget.pots = [{ id: 'groceries', name: 'Groceries', accountId: 'joint' }, { id: 'eating', name: 'Eating out', accountId: 'joint' }]
  setMonth(document.budget, '2026-08', [item('g', 'groceries', 30000), item('e', 'eating', 15000)])
  // Checked up to date on the 20th, so Home isn't behind until it's a few days old.
  document.card = { ...emptyCardTracker(), cards: [card], transactions, upToDate: { amex: '2026-12-20T08:00:00.000Z' } }
  return document
}

/** Sep–Nov, each month `early` on the 6th and `late` on the 25th. */
const months = (early: number, late: number) => ['09', '10', '11'].flatMap(month => [tx(`2026-${month}-06`, 'groceries', early), tx(`2026-${month}-25`, 'groceries', late)])
/** December to the 19th: `spent` on the 10th, and £1 of Eating out on the 19th to set the recorded day. */
const december = (spent: number) => [tx('2026-12-10', 'groceries', spent), tx('2026-12-19', 'eating', 100)]

/** Usually £250 by the 6th and £50 late: £230 spent is past an even pace (£193 + £30), yet heading for £280, under £300. */
const earlyHeavy = () => household([...months(25000, 5000), ...december(23000)])
/** Usually £50 early and £250 late: £140 spent is under an even pace, yet heading for £390, £90 over. */
const lateHeavy = () => household([...months(5000, 25000), ...december(14000)])
/** No sorted month (December alone): £230 is past an even pace, so it is ahead on today's rule. */
const unsortedHeavy = () => household(december(23000))

const groceries = (document: BudgetDocument, today = TODAY) => monthSpending(document, MONTH, today).rows.find(row => row.key === 'pot:groceries')!

describe('monthSpending: which basis judged the pot', () => {
  it('with sorted months, past an even pace but heading under plan is on track, on the estimate', () => {
    expect(groceries(earlyHeavy())).toMatchObject({ status: 'on-track', paceBasis: 'estimate', needsCare: false })
    expect(groceries(earlyHeavy()).aheadPence).toBeUndefined()
    expect(groceries(earlyHeavy()).runsOut).toBeUndefined()
  })

  it('with sorted months, under an even pace but heading well over plan is ahead: the estimate’s overspend, and when the straight line reaches the plan', () => {
    // Spent £140 on the 19th, heading for £390: £90 over. The line from (19th, £140) to (31st, £390) crosses £300 at 26.7: the 27th.
    expect(groceries(lateHeavy())).toMatchObject({ status: 'ahead', paceBasis: 'estimate', aheadPence: 9000, runsOut: '2026-12-27', needsCare: true })
  })

  it('with no sorted month it keeps the even pace, unchanged', () => {
    // Even pace on the 20th: £300 × 20/31 = £193.55 expected; £230 spent is £36.45 ahead, past £30.
    expect(groceries(unsortedHeavy())).toMatchObject({ status: 'ahead', paceBasis: 'pace', expectedPence: 19355, aheadPence: 3645 })
  })

  it('judges on the estimate only for the current month', () => {
    const row = monthSpending(lateHeavy(), '2026-11', TODAY).rows.find(item => item.key === 'pot:groceries')!
    expect(row.paceBasis).toBeUndefined()
    expect(row.status).not.toBe('ahead')
  })
})

describe('monthSpending builds the trend context once', () => {
  it('once per call with sorted history, and once with none, however many pots it paces', () => {
    const built = vi.mocked(trend.potTrendsFor)
    for (const document of [lateHeavy(), unsortedHeavy()]) {
      built.mockClear()
      const rows = monthSpending(document, MONTH, TODAY).rows.filter(row => row.paceBasis)
      expect(rows.length).toBeGreaterThan(1)
      expect(built).toHaveBeenCalledTimes(1)
    }
  })
})

describe('the words follow the basis', () => {
  it('aheadText: "heading £67 over" on the estimate, "£67 ahead" otherwise', () => {
    expect(aheadText(6700, 'estimate')).toBe('heading £67 over')
    expect(aheadText(6700, 'pace')).toBe('£67 ahead')
    expect(aheadText(6700)).toBe('£67 ahead')
  })

  it('optionPaceText', () => {
    expect(optionPaceText(groceries(lateHeavy()))).toBe('£160.00 left · heading £90 over')
    expect(optionPaceText(groceries(unsortedHeavy()))).toBe('£70.00 left · £36 ahead')
  })

  it('impactText says what placing would do, on each basis', () => {
    const document = household([...months(5000, 20000), tx('2026-12-10', 'groceries', 10000), tx('2026-12-19', 'eating', 100), tx('2026-12-18', null, 4000)])
    const placed = paceIfPlaced(document, document.card!.transactions.find(row => !row.sort && row.date === '2026-12-18')!, pot('groceries'), TODAY)
    expect(placed.before).toMatchObject({ status: 'on-track', paceBasis: 'estimate' })
    expect(placed.after).toMatchObject({ status: 'ahead', paceBasis: 'estimate' })
    expect(impactText('Groceries', placed)).toMatch(/^Groceries: On track → heading £\d+ over · runs out ~/)
  })

  it('verdict and the upload line say "heading £X over" without "of pace"', () => {
    const text = verdict(lateHeavy(), MONTH, TODAY, destination => destination.kind === 'pot' ? destination.potId === 'groceries' ? 'Groceries' : 'Eating out' : '')
    expect(text).toContain('Groceries heading £90 over')
    expect(text).not.toContain('of pace')
    const even = verdict(unsortedHeavy(), MONTH, TODAY, destination => destination.kind === 'pot' ? destination.potId === 'groceries' ? 'Groceries' : 'Eating out' : '')
    expect(even).toContain('Groceries £36 ahead of pace')
  })
})

describe('Home reads the same rule', () => {
  const pots = (document: BudgetDocument, today = TODAY) => householdState(document, today, 'both').spending!.pots
  const grocer = (document: BudgetDocument, today = TODAY) => pots(document, today).find(row => row.potId === 'groceries')!

  it('with three sorted months, a pot past an even pace but heading under plan shows On track', () => {
    expect(grocer(earlyHeavy())).toMatchObject({ tone: 'on-track' })
    expect(grocer(earlyHeavy()).guidance).toMatch(/^On track/)
    expect(grocer(earlyHeavy()).stateText).not.toMatch(/Ahead|Heading/)
  })

  it('with three sorted months, a pot under an even pace but heading well over plan is heading over, with its weekly figure', () => {
    const pot = grocer(lateHeavy())
    expect(pot).toMatchObject({ tone: 'ahead', paceBasis: 'estimate', aheadPence: 9000 })
    expect(pot.guidance).toMatch(/^Heading over · about £\d+ a week keeps it on plan$/)
    expect(pot.stateText).toMatch(/^Heading over · about £\d+ a week$/)
    expect(paceWords(pot, MONTH, TODAY)).toBe('heading about £90 over')
  })

  it('with no sorted month, Home keeps today’s words', () => {
    const pot = grocer(unsortedHeavy())
    expect(pot).toMatchObject({ tone: 'ahead' })
    expect(pot.paceBasis).toBe('pace')
    expect(pot.guidance).toMatch(/^Ahead of pace · about £\d+ a week keeps it on plan$/)
    expect(pot.stateText).toMatch(/^Ahead · about £\d+ a week$/)
    expect(paceWords(pot, MONTH, TODAY)).toMatch(/faster than an even pace$/)
  })

  it('stale: looks back on the day it was last right, by the basis it had then', () => {
    // Recorded to the 19th, today the 25th: behind. The 19th looked to be heading over.
    const behind = pots(lateHeavy(), '2026-12-25').find(row => row.potId === 'groceries')!
    expect(behind.tone).toBe('stale')
    expect(behind.guidance).toMatch(/^Looked to be heading over on /)
    const calm = pots(earlyHeavy(), '2026-12-25').find(row => row.potId === 'groceries')!
    expect(calm.guidance).toMatch(/^Looked on track on /)
    const even = pots(unsortedHeavy(), '2026-12-25').find(row => row.potId === 'groceries')!
    expect(even.guidance).toMatch(/^Looked ahead of pace on /)
  })

  it('the section’s reasons name the estimate', () => {
    const document = lateHeavy()
    const state = householdState(document, TODAY, 'both')
    const sections = homeSections(state, document, { lead: { kind: 'quiet' }, rest: [] }, TODAY, 'both')
    expect(sections.flatMap(section => section.reasons)).toContain('Groceries is heading about £90 over.')
  })
})
