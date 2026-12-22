import { expect, it } from 'vitest'
import type { SpendingPot } from '../domain/householdState'
import { paceLine, sentAllLabel } from './spendingFormat'

const pot = (rest: Partial<SpendingPot>): SpendingPot => ({ potId: 'groceries', name: 'Groceries', figure: { pence: 18000, kind: 'left' }, spentPence: 12000, plannedPence: 30000, markerShare: 0.3, tone: 'ahead', guidance: '', stateText: '', showMarker: true, ...rest })

it('paceLine: what keeps a pot ahead on plan, on either basis; nothing for a pot that is not ahead', () => {
  expect(paceLine(pot({ weeklyPence: 4800 }))).toBe('About £48 a week keeps it on plan')
  expect(paceLine(pot({ weeklyPence: 4800, paceBasis: 'estimate', aheadPence: 9000 }))).toBe('About £48 a week keeps it on plan')
  expect(paceLine(pot({ paceBasis: 'pace' }))).toBe('Ahead of an even pace')
  expect(paceLine(pot({ paceBasis: 'estimate', aheadPence: 9000 }))).toBe('Heading over')
  expect(paceLine(pot({ tone: 'on-track' }))).toBe('')
})

it('sentAllLabel: every move, then the ones left', () => {
  expect([[4, 4], [2, 2], [3, 4], [1, 4], [1, 1]].map(([left, total]) => sentAllLabel(left!, total!))).toEqual(['Sent all 4', 'Sent both', 'Sent the other 3', 'Sent the last one', 'Sent the last one'])
})
