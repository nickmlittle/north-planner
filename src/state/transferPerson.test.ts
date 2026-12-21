import { expect, it } from 'vitest'
import { viewerPerson } from './transferPerson'

const adults = ['ada', 'ben']

it('follows the signed-in adult, whatever the device was set to', () => {
  expect(viewerPerson('ben', null, adults)).toBe('ben')
  expect(viewerPerson('ben', 'ada', adults)).toBe('ben')
})

it('falls back to the device choice when the signed-in adult is no longer in the household', () => {
  expect(viewerPerson('gone', 'ada', adults)).toBe('ada')
  expect(viewerPerson('gone', null, adults)).toBe('both')
})

it('uses the device choice in local-only mode, and is both when none was made', () => {
  expect(viewerPerson(undefined, null, adults)).toBe('both')
  expect(viewerPerson(undefined, 'ben', adults)).toBe('ben')
})
