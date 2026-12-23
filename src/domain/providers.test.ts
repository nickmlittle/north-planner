import { expect, it } from 'vitest'
import { connectable, providerFor } from './providers'

it('says what each provider offers and how it is kept up to date', () => {
  expect(providerFor('monzo')).toMatchObject({ name: 'Monzo', way: 'automatic', pots: true, transactions: true, valuations: false })
  expect(providerFor('amex')).toMatchObject({ name: 'Amex', way: 'on-the-computer', pots: false, transactions: true })
  expect(providerFor('made-up')).toMatchObject({ way: 'automatic', valuations: true })
})

it('treats every other provider as typed, under its own name', () => {
  expect(providerFor('Some Building Society')).toMatchObject({ name: 'Some Building Society', way: 'typed', pots: false, transactions: false, valuations: false })
})

it('finds a provider however an account has its name written', () => {
  expect(providerFor(' monzo ').id).toBe('monzo')
  expect(providerFor('Monzo').id).toBe('monzo')
})

it('offers only the providers this build names, and only those that can connect', () => {
  expect(connectable(undefined)).toEqual([])
  expect(connectable('')).toEqual([])
  expect(connectable('made-up, amex, nobody').map(row => row.id)).toEqual(['made-up'])
  expect(connectable('monzo').map(row => row.id)).toEqual(['monzo'])
})
