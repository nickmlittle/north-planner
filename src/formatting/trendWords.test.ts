import { expect, it } from 'vitest'
import type { PotTrend } from '../domain/spendingTrend'
import { potSentence } from './trendWords'

const base: PotTrend = {
  runningPence: Array.from({ length: 21 }, (_, d) => d * 1000), comparisonPence: Array.from({ length: 32 }, (_, d) => d * 800),
  comparison: { kind: 'usual', months: ['2026-11', '2026-10', '2026-09'] }, estimatePence: 22600, plannedPence: 30000, spentPence: 20000,
  basis: 'estimate', heavy: false, close: false, overPence: -7400,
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

it('says how a month ended', () => {
  expect(potSentence({ ...base, spentPence: 31200, plannedPence: 30000 }, true)).toBe('Ended £12 over.')
  expect(potSentence({ ...base, spentPence: 25000 }, true)).toBe('Ended at £250.00 of the £300 plan.')
})

it('says nothing before anything is recorded', () => {
  expect(potSentence({ ...base, runningPence: [] })).toBe('')
})
