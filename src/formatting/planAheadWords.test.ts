import { expect, it } from 'vitest'
import type { AheadMonth } from '../domain/planAhead'
import { nextChangeLine } from './planAheadWords'

const month = (when: string, changes: number, fits = true) => ({ month: when, fit: { fits }, changes: Array.from({ length: changes }, () => ({})) }) as unknown as AheadMonth

it('says when the plan next changes and that it still fits', () => {
  expect(nextChangeLine([month('2027-01', 1)], '2026-12-22')).toBe('Next change in January · still fits')
})

it('says when the next change takes the plan over the pay', () => {
  expect(nextChangeLine([month('2027-02', 2, false)], '2026-12-22')).toBe('Next change in February · goes over your pay')
})

it('skips a month listed with nothing in it, and says so when nothing is ahead', () => {
  expect(nextChangeLine([month('2027-01', 0), month('2027-03', 1)], '2026-12-22')).toBe('Next change in March · still fits')
  expect(nextChangeLine([month('2027-01', 0)], '2026-12-22')).toBe('No changes coming up')
  expect(nextChangeLine([], '2026-12-22')).toBe('No changes coming up')
})
