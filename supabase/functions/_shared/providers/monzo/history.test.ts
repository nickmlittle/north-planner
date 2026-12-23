import { expect, it } from 'vitest'
import { planPieces } from './history.ts'
import { DAY, NOW, daysAgo } from './fixtures.ts'

it('asks for 2,500 days in 9 pieces that join up, none longer than 300 days', () => {
  const pieces = planPieces(daysAgo(2_500), NOW)
  expect(pieces).toHaveLength(9)
  expect(pieces[0]!.since).toBe(daysAgo(2_500))
  expect(pieces.at(-1)!.before).toBe(NOW)
  for (const [index, piece] of pieces.entries()) {
    expect(Date.parse(piece.before) - Date.parse(piece.since)).toBeLessThanOrEqual(300 * DAY)
    if (index) expect(piece.since).toBe(pieces[index - 1]!.before)
  }
})

it('plans nothing when there is no time to cover', () => {
  expect(planPieces(NOW, NOW)).toEqual([])
  expect(planPieces(NOW, daysAgo(1))).toEqual([])
})
