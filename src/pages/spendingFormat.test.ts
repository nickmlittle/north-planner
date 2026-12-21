import { expect, it } from 'vitest'
import type { SpendingPot } from '../domain/householdState'
import { paceLine } from './spendingFormat'

const pot = (rest: Partial<SpendingPot>): SpendingPot => ({ potId: 'groceries', name: 'Groceries', figure: { pence: 18000, kind: 'left' }, spentPence: 12000, plannedPence: 30000, markerShare: 0.3, tone: 'ahead', guidance: '', stateText: '', showMarker: true, ...rest })

it('paceLine: what keeps a pot ahead on plan, on either basis; nothing for a pot that is not ahead', () => {
  expect(paceLine(pot({ weeklyPence: 4800 }))).toBe('About £48 a week keeps it on plan')
  expect(paceLine(pot({ weeklyPence: 4800, paceBasis: 'estimate', aheadPence: 9000 }))).toBe('About £48 a week keeps it on plan')
  expect(paceLine(pot({ paceBasis: 'pace' }))).toBe('Ahead of an even pace')
  expect(paceLine(pot({ paceBasis: 'estimate', aheadPence: 9000 }))).toBe('Heading over')
  expect(paceLine(pot({ tone: 'on-track' }))).toBe('')
})
