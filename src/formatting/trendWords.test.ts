import { describe, expect, it } from 'vitest'
import type { PotTrend, SideTrend } from '../domain/spendingTrend'
import { fixedCostsLine, potLine, potSentence, savingsLine, sectionSentence, sideOverWords, stillToSort } from './trendWords'

const base: PotTrend = {
  runningPence: Array.from({ length: 21 }, (_, d) => d * 1000), comparisonPence: Array.from({ length: 32 }, (_, d) => d * 800),
  comparison: { kind: 'usual', months: ['2026-11', '2026-10', '2026-09'] }, estimatePence: 22600, plannedPence: 30000, spentPence: 20000,
  basis: 'estimate', heavy: false, close: false, overPence: -7400, ended: false, daysLeft: 11,
}

it('says where the pot is heading, what usually happens, and the months it rests on', () => {
  expect(potSentence(base)).toBe('Heading for about £226. Usually about £248, from September to November.')
})

it('says over or close to plan, and how many days are left against one sorted month', () => {
  const one = { ...base, comparison: { kind: 'month' as const, months: ['2026-11'] } }
  expect(potSentence({ ...one, estimatePence: 31700, heavy: true, overPence: 1700 })).toBe('Heading for about £317, £17 over, with 11 days left.')
  expect(potSentence({ ...one, estimatePence: 30400, close: true, overPence: 400 })).toBe('Heading for about £304, close to plan, with 11 days left.')
})

it('talks about an even pace without an estimate', () => {
  const pace = { ...base, basis: 'pace' as const, estimatePence: undefined, comparison: { kind: 'pace' as const, months: [] } }
  expect(potSentence({ ...pace, overPence: 2600 })).toBe('£26 faster than an even pace, with 11 days left.')
  expect(potSentence({ ...pace, overPence: -1700 })).toBe('£17 slower than an even pace, with 11 days left.')
  expect(potSentence({ ...pace, overPence: 20 })).toBe('On an even pace, with 11 days left.')
})

it('says how a month ended, on the figure as it is shown', () => {
  expect(potSentence({ ...base, ended: true, spentPence: 31200, plannedPence: 30000, overPence: 1200 })).toBe('Ended £12 over.')
  expect(potSentence({ ...base, ended: true, spentPence: 30030, plannedPence: 30000, overPence: 30 })).toBe('Ended at £300.30 of the £300 plan.')
  expect(potSentence({ ...base, ended: true, spentPence: 25000, overPence: -5000 })).toBe('Ended at £250 of the £300 plan.')
  expect(potSentence({ ...base, ended: true, spentPence: 2500, plannedPence: 0, overPence: 0 })).toBe('Ended at £25.')
})

it('names two sorted months, and counts a single day', () => {
  expect(potSentence({ ...base, comparison: { kind: 'usual', months: ['2026-11', '2026-10'] } })).toContain('from October to November.')
  expect(potSentence({ ...base, comparison: { kind: 'month', months: ['2026-11'] }, daysLeft: 1 })).toBe('Heading for about £226, with 1 day left.')
})

it('speaks of no estimate or even pace for a pot with no plan', () => {
  expect(potSentence({ ...base, plannedPence: 0, estimatePence: undefined, basis: 'pace', comparison: { kind: 'pace', months: [] }, overPence: 1200 })).toBe('')
  expect(potSentence({ ...base, plannedPence: 0, estimatePence: undefined })).toBe('')
})

it('draws a past month that is not fully recorded as the current one', () => {
  expect(potSentence({ ...base, ended: false, daysLeft: 2 })).toBe('Heading for about £226. Usually about £248, from September to November.')
})

it('says nothing before anything is recorded', () => {
  expect(potSentence({ ...base, runningPence: [] })).toBe('')
})

it('gives a pot’s row line: heading, close, over, how it ended, or its pace', () => {
  expect(potLine(base)).toBe('Heading for about £226')
  expect(potLine({ ...base, close: true, estimatePence: 30400, overPence: 400 })).toBe('Heading for about £304, close to plan')
  expect(potLine({ ...base, heavy: true, estimatePence: 31700, overPence: 1700 })).toBe('Heading for about £317, £17 over')
  expect(potLine({ ...base, ended: true, overPence: 1200 })).toBe('Ended £12 over')
  expect(potLine({ ...base, ended: true, overPence: -5000 })).toBe('Ended £50 under')
  expect(potLine({ ...base, ended: true, overPence: 20 })).toBe('Ended on plan')
  const pace = { ...base, basis: 'pace' as const, estimatePence: undefined, comparison: { kind: 'pace' as const, months: [] } }
  expect(potLine({ ...pace, overPence: -1700 })).toBe('£17 slower than an even pace')
  expect(potLine({ ...pace, overPence: 2600 })).toBe('£26 faster than an even pace')
  expect(potLine({ ...pace, overPence: 0 })).toBe('On an even pace')
  expect(potLine({ ...base, plannedPence: 0 })).toBe('')
  expect(potLine({ ...base, runningPence: [] })).toBe('')
})

const side: SideTrend = { ...base, runningPence: Array.from({ length: 20 }, (_, d) => d * 1720), spentPence: 32670, comparisonPence: Array.from({ length: 32 }, (_, d) => Math.round(d * 54000 / 31)), estimatePence: 53900, plannedPence: 55000, overPence: -1100,
  heavyPotIds: [], unplanned: { potIds: [], pence: 0 }, pots: [], savingsSpent: [], toSortPence: 0, sortTips: false, missingDays: 0, status: 'on-track', fixedCosts: { paidPence: 0, allPence: 0, toCome: 0 } }
const words = { month: 'December', name: 'Household' }

describe('a section’s sentence', () => {
  it('says where it is heading against the plan, close to it, or over it, and what is usual', () => {
    expect(sectionSentence(side, words)).toBe('£326.70 so far, heading for about £539 of the £550 plan. About what you usually spend, from September to November.')
    expect(sectionSentence({ ...side, estimatePence: 55500, close: true, comparison: { kind: 'month', months: ['2026-11'] } }, words)).toBe('£326.70 so far, heading for about £555, close to the £550 plan.')
    expect(sectionSentence({ ...side, estimatePence: 61100, heavy: true, overPence: 6100, comparison: { kind: 'month', months: ['2026-11'] } }, words)).toBe('£326.70 so far, heading for about £611: £61 over the £550 plan.')
  })

  it('compares with usual on the figures as shown, and names the months', () => {
    const usual = (estimatePence: number) => sectionSentence({ ...side, estimatePence, comparisonPence: [...Array(31).fill(0), 54800] }, words)
    expect(usual(49000)).toContain('About £58 less than usual, from September to November.')
    expect(usual(60000)).toContain('About £52 more than usual, from September to November.')
    expect(usual(54900)).toContain('About what you usually spend, from September to November.')
    expect(sectionSentence({ ...side, comparison: { kind: 'usual', months: ['2026-11', '2026-10'] }, estimatePence: 49000, comparisonPence: [...Array(31).fill(0), 54800] }, words)).toContain('from October to November.')
  })

  it('names a pot that could go over, or is running fast, when the section is not heavy itself', () => {
    const eating = { ...base, overPence: 6700, heavy: true }
    expect(sectionSentence({ ...side, comparison: { kind: 'month', months: ['2026-11'] } }, { ...words, heavyPot: { name: 'Eating out', trend: eating } })).toContain('Eating out could go over by about £67.')
    const pace = { ...side, basis: 'pace' as const, estimatePence: undefined, comparison: { kind: 'pace' as const, months: [] }, overPence: -1000 }
    expect(sectionSentence(pace, words)).toBe('£326.70 so far, £10 slower than an even pace.')
    expect(sectionSentence({ ...pace, overPence: 1000 }, words)).toBe('£326.70 so far, £10 faster than an even pace.')
    expect(sectionSentence({ ...pace, overPence: 0 }, words)).toBe('£326.70 so far, on an even pace.')
    expect(sectionSentence(pace, { ...words, heavyPot: { name: 'Eating out', trend: { ...eating, basis: 'pace', estimatePence: undefined, overPence: 2600 } } })).toContain('Eating out is £26 faster than an even pace.')
  })

  it('does not name a pot when the section is heavy, or when no pot is heavy but the sums are', () => {
    const heavy = { ...side, estimatePence: 61100, heavy: true, overPence: 6100 }
    expect(sectionSentence(heavy, { ...words, heavyPot: { name: 'Eating out', trend: base } })).not.toContain('Eating out')
    expect(sectionSentence(heavy, words)).toBe('£326.70 so far, heading for about £611: £61 over the £550 plan. About £71 more than usual, from September to November.')
  })

  it('says where money in pots with no plan went, when it takes the section over', () => {
    const over = { ...side, estimatePence: 64000, heavy: true, overPence: 9000, comparison: { kind: 'month' as const, months: ['2026-11'] }, unplanned: { potIds: ['gifts'], pence: 9000 } }
    expect(sectionSentence(over, { ...words, unplanned: 'Gifts' })).toBe('£326.70 so far, heading for about £640: £90 over the £550 plan. £90.00 went on Gifts, which has no plan.')
    expect(sectionSentence({ ...over, unplanned: { potIds: ['gifts', 'taxis'], pence: 12000 } }, { ...words, unplanned: 'Gifts and Taxis' })).toContain('£120.00 went on Gifts and Taxis, which have no plan.')
    expect(sectionSentence({ ...side, unplanned: { potIds: ['gifts'], pence: 900 } }, { ...words, unplanned: 'Gifts' })).not.toContain('Gifts')
  })

  it('says a side is over when only its pots together are', () => {
    expect(sideOverWords({ estimatePence: 57700, overPence: 2700 })).toBe('Spending is heading about £27 over plan.')
    expect(sideOverWords({ overPence: 2700 })).toBe('Spending is £27 faster than an even pace.')
  })

  it('says what still to sort could do, only when it is more than the room left', () => {
    expect(sectionSentence({ ...side, toSortPence: 500 }, words)).not.toContain('still to sort')
    expect(sectionSentence({ ...side, toSortPence: 11169, sortTips: true }, words)).toContain('The £111.69 still to sort could take Household over.')
    expect(sectionSentence({ ...side, toSortPence: 11169, sortTips: true }, { month: 'December', name: 'Yours' })).toContain('could take you over.')
    expect(sectionSentence({ ...side, toSortPence: 0, estimatePence: 56000, close: true }, words)).not.toContain('still to sort')
  })

  it('says nothing is recorded yet, and how a past month ended', () => {
    expect(sectionSentence({ ...side, runningPence: [] }, { ...words, recorded: '30 November' })).toBe('Nothing recorded for December yet · spending recorded to 30 November')
    expect(sectionSentence({ ...side, ended: true, spentPence: 51200, overPence: -3800 }, words)).toBe('Ended at £512 of the £550 plan.')
    expect(sectionSentence({ ...side, ended: true, spentPence: 57400, overPence: 2400 }, words)).toBe('Ended at £574: £24 over the £550 plan.')
  })
})

it('words the fixed costs, the savings spending and the sort task line', () => {
  expect(fixedCostsLine({ paidPence: 147000, allPence: 164000, toCome: 2 })).toBe('Fixed costs £1,470 of £1,640 paid · 2 to come')
  expect(fixedCostsLine({ paidPence: 5900, allPence: 5900, toCome: 0 })).toBe('Fixed costs £59 paid')
  expect(fixedCostsLine({ paidPence: 0, allPence: 0, toCome: 0 })).toBe('')
  expect(savingsLine('Holidays', 64000)).toBe('Spent from Holidays · £640')
  expect(stillToSort('2026-12', 11169)).toBe('£111.69 isn’t in December’s figures yet')
})

describe('a section that is behind on the upload', () => {
  const behind = { ...side, status: 'stale' as const, missingDays: 12 }
  it('says how much is missing, after what it already says', () => {
    expect(sectionSentence(behind, { ...words, card: 'Amex' })).toBe('£326.70 so far, heading for about £539 of the £550 plan. About what you usually spend, from September to November. 12 days of Amex spending aren’t in yet.')
    expect(sectionSentence({ ...behind, missingDays: 1 }, { ...words, card: 'Amex' })).toMatch(/1 day of Amex spending isn’t in yet\.$/)
  })
  it('says it after what is still to sort', () => {
    const tip = { ...behind, toSortPence: 30000, sortTips: true }
    expect(sectionSentence(tip, { ...words, card: 'Amex' })).toMatch(/could take Household over\. .*12 days of Amex spending aren’t in yet\.$/)
  })
  it('is unchanged when the upload is up to date', () => {
    expect(sectionSentence({ ...behind, missingDays: 0 }, { ...words, card: 'Amex' })).toBe(sectionSentence(side, words))
    expect(sectionSentence(behind, words)).toBe(sectionSentence(side, words))
    expect(sectionSentence({ ...behind, status: 'attention' }, { ...words, card: 'Amex' })).toBe(sectionSentence(side, words))
  })
})
