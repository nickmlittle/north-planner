import { expect, it } from 'vitest'
import { dueDay, longDay, longDayDate } from './date'

it('writes dates in full', () => {
  expect(longDay('2026-12-07')).toBe('7 December')
  expect(longDayDate('2026-12-08')).toBe('Tuesday 8 December')
})

it('says when something is due as people do: the day within six days, otherwise the date', () => {
  const due = (date: string) => dueDay(date, '2026-11-27')
  expect(['2026-11-27', '2026-11-28', '2026-11-30', '2026-12-03', '2026-12-04', '2026-11-26'].map(due))
    .toEqual(['today', 'tomorrow', 'Monday', 'Thursday', '4 December', '26 November'])
})
