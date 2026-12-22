import { expect, it } from 'vitest'
import { pageLift, rowIsStuck } from './pinnedRows'

it('counts a pinned row as having the page under it only once the page has moved and the row is where it pins', () => {
  expect(rowIsStuck(0, 51, 51)).toBe(false)
  expect(rowIsStuck(40, 257, 51)).toBe(false)
  expect(rowIsStuck(260, 51, 51)).toBe(true)
  expect(rowIsStuck(260, 51.6, 51)).toBe(true)
})

it('fades what leaves under the title row over the first 24px, and never past either end', () => {
  expect(pageLift(0)).toBe(0)
  expect(pageLift(12)).toBe(0.5)
  expect(pageLift(400)).toBe(1)
  expect(pageLift(-30)).toBe(0)
})
