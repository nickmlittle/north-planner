import { expect, it } from 'vitest'
import { timeWhen } from './time'

const at = (month: number, day: number, hour: number, minute: number) => new Date(2026, month - 1, day, hour, minute).toISOString()

it('gives the time alone today, and the date with it on any other day', () => {
  expect(timeWhen(at(12, 23, 9, 12), '2026-12-23')).toBe('09:12')
  expect(timeWhen(at(12, 22, 9, 12), '2026-12-23')).toBe('22/12 09:12')
  expect(timeWhen(at(3, 4, 0, 5), '2026-12-23')).toBe('04/03 00:05')
})

it('changes at midnight on the device’s clock', () => {
  const late = at(12, 23, 23, 59)
  expect(timeWhen(late, '2026-12-23')).toBe('23:59')
  expect(timeWhen(late, '2026-12-24')).toBe('23/12 23:59')
})
