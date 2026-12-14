import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { decodeBudgetDocument, type BudgetDocument } from './budgetDocument'
import { budgetTransfers } from './budgetTransfers'
import { resolveBudget } from './monthlyBudget'
import { paydayArrivals } from './paydayCard'

/** Household with separate pay accounts: Ada £4,200 and Ben £3,500, pay landing in each person's own account. */
function householdWithPayAccounts(): BudgetDocument {
  const document = decodeBudgetDocument(JSON.parse(readFileSync(new URL('../../docs/fixtures/plan-transfers-baseline.json', import.meta.url), 'utf8')))!
  for (const source of document.budget.incomeSources) { source.baseAmountPence = source.personId === 'ada' ? 420000 : 350000; source.landsInAccountId = source.personId }
  return document
}
const transfersFor = (document: BudgetDocument, month: string) => budgetTransfers(document.budget, document.household.adults.map(person => person.id), month, resolveBudget(document.budget, month).items)

it('says when each person’s pay arrives and whether it has landed', () => {
  const document = householdWithPayAccounts(), transfers = transfersFor(document, '2026-12')
  const before = paydayArrivals(document, transfers, '2026-12', '2026-11-20')
  expect(before.map(row => [row.personId, row.pence, row.landed])).toEqual([['ada', 420000, false], ['ben', 350000, false]])
  const arrived = paydayArrivals(document, transfers, '2026-12', '2026-11-27')
  expect(arrived.map(row => [row.personId, row.landed])).toEqual([['ada', true], ['ben', false]])
  expect(arrived[0]!.date <= '2026-11-27' && arrived[1]!.date > '2026-11-27').toBe(true)
})

it('has no row for someone without a salary date or pay', () => {
  const document = householdWithPayAccounts()
  document.budget.incomeSources = document.budget.incomeSources.filter(source => source.personId === 'ada')
  expect(paydayArrivals(document, transfersFor(document, '2026-12'), '2026-12', '2026-11-30').map(row => row.personId)).toEqual(['ada'])
})
