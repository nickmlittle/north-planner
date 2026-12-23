// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import type { SpendingPot } from '../domain/householdState'
import { PotEntry } from './PotEntry'

it('draws the bar from the figure beside it, when the pot holds less than its budget has left', () => {
  const pot: SpendingPot = { potId: 'groceries', name: 'Groceries', figure: { pence: 10000, kind: 'left' }, budgetLeft: 25000, spentPence: 15000, plannedPence: 40000, markerShare: 0.3, tone: 'on-track', guidance: '', stateText: '', showMarker: true }
  const { container, rerender } = render(<ul><PotEntry pot={pot} stale={false} month="2026-12" today="2026-12-09" onOpen={() => {}}/></ul>)
  expect(screen.getByText('£100.00 left')).toBeTruthy()
  const lowered = container.innerHTML
  rerender(<ul><PotEntry pot={{ ...pot, budgetLeft: undefined, spentPence: 30000 }} stale={false} month="2026-12" today="2026-12-09" onOpen={() => {}}/></ul>)
  expect(container.innerHTML).toBe(lowered)
})
