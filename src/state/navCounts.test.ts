import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, it } from 'vitest'
import { decodeBudgetDocument } from '../domain/budgetDocument'
import { navCounts } from './navCounts'

const seed = () => decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!

it('counts Home’s badge for this device’s person: theirs and Either of you’s; a shared device counts them all (D9)', () => {
  const document = seed()
  // Tue 1 Dec: each person has their December sends, with Either of you's tasks besides.
  const ada = navCounts(document, '2026-12-01', 'ada').home!, ben = navCounts(document, '2026-12-01', 'ben').home!, both = navCounts(document, '2026-12-01', 'both').home!
  expect(ada).toBe(both - 1)
  expect(ben).toBe(both - 1)
  expect(navCounts(document, '2026-12-01').home).toBe(both)
})
