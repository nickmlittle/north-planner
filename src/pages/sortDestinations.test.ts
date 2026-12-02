import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, it } from 'vitest'
import { decodeBudgetDocument } from '../domain/budgetDocument'
import { destinationGroups, sortDestinationGroups } from './cardLabels'

const base = () => decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
const isAmexPot = (option: { destination: { kind: string; potId?: string } }) => option.destination.kind === 'pot' && option.destination.potId === 'amex-pot'

it('never offers the Amex pot as a sort destination, though filters still list it (sections plan §2.7, rule 1)', () => {
  const doc = base()
  const sortable = sortDestinationGroups(doc).flatMap(group => group.options)
  expect(sortable.some(isAmexPot)).toBe(false)
  expect(sortable.some(option => option.destination.kind === 'pot' && option.destination.potId === 'groceries')).toBe(true)
  expect(destinationGroups(doc).flatMap(group => group.options).some(isAmexPot)).toBe(true)
})
