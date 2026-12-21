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

it('uses a one-off pay date for the month it names, even in the previous month', () => {
  const document = householdWithPayAccounts()
  const usual = paydayArrivals(document, transfersFor(document, '2027-01'), '2027-01', '2026-12-21')
  document.payDates = { '2027-01': { ada: '2026-12-23' } }
  const rows = paydayArrivals(document, transfersFor(document, '2027-01'), '2027-01', '2026-12-21')
  expect(rows.find(row => row.personId === 'ada')).toMatchObject({ date: '2026-12-23', landed: false })
  expect(rows.find(row => row.personId === 'ben')).toEqual(usual.find(row => row.personId === 'ben'))
  expect(paydayArrivals(document, transfersFor(document, '2027-01'), '2027-01', '2026-12-23').find(row => row.personId === 'ada')!.landed).toBe(true)
  expect(paydayArrivals(document, transfersFor(document, '2026-12'), '2026-12', '2026-11-30')).toEqual(paydayArrivals({ ...document, payDates: undefined } as BudgetDocument, transfersFor(document, '2026-12'), '2026-12', '2026-11-30'))
})
