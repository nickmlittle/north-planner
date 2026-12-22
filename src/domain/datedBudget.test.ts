import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { decodeBudgetDocument, exportV3Document, type BudgetDocument } from './budgetDocument'
import { budgetTransfers } from './budgetTransfers'
import { shiftItemMonth } from './budgetItem'
import { resolveBudget } from './monthlyBudget'
import { copiesAt, type MonthlyCopies } from './monthlyCopies'
import { buildTransferInstructions } from './transferInstructions'
import { generatedCopies } from '../test/generatedCopies'
import { plannedMonths } from '../test/months'

// A budget saved before version 4, opened as dated items: the same split and totals in every month.
type Saved = Record<string, unknown> & { budget: MonthlyCopies & Record<string, unknown> }
const fixture = (name: string) => JSON.parse(readFileSync(new URL(`../../docs/fixtures/${name}.json`, import.meta.url), 'utf8'))

const generated = (seed: number): Saved => ({
  version: 3, household: { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }, workflow: { setupComplete: true },
  budget: {
    accounts: [{ id: 'joint', name: 'Joint', ownerPersonIds: ['ada', 'ben'] }, { id: 'own', name: 'Own', ownerPersonIds: ['ada'] }],
    pots: [{ id: 'bills', name: 'Bills', accountId: 'joint' }, { id: 'fun', name: 'Fun', accountId: 'own' }],
    categories: [{ id: 'home', name: 'Home' }, { id: 'fun', name: 'Fun' }],
    incomeSources: [
      { id: 'ada-pay', personId: 'ada', name: 'Salary', type: 'employment', baseAmountPence: 250000 + seed * 137, changes: { '2026-06': 301001 } },
      { id: 'ben-pay', personId: 'ben', name: 'Salary', type: 'employment', baseAmountPence: 199999, changes: {} },
    ],
    incomePolicies: [], ...generatedCopies(seed),
  },
})

const boundaries = ({ snapshots }: MonthlyCopies) => {
  const keys = Object.keys(snapshots).sort()
  return [...new Set(['2025-12', ...keys.flatMap(key => [shiftItemMonth(key, -1), key, shiftItemMonth(key, 1)])])]
}

function sameFigures(saved: Saved) {
  const document = decodeBudgetDocument(structuredClone(saved))!
  expect(document).not.toBeNull()
  const people = document.household.adults.map(person => person.id)
  for (const month of boundaries(saved.budget)) {
    // Before: that month's own copy and nothing else, so no date in the new format can affect it.
    // One order now covers every month, so rows are lined up first. The last test shows order never changes the pence.
    const after = resolveBudget(document.budget, month).items, order = after.map(item => item.id)
    const items = [...copiesAt(saved.budget, month)].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
    const before: BudgetDocument = { ...document, budget: { ...document.budget, ...plannedMonths({ [month]: items }) } }
    expect(budgetTransfers(document.budget, people, month, after)).toEqual(budgetTransfers(document.budget, people, month, items))
    expect(buildTransferInstructions(document, month)).toEqual(buildTransferInstructions(before, month))
  }
}

describe('a budget saved before version 4', () => {
  it('gives the fixture the same split and totals in every month', () => {
    sameFigures(fixture('plan-transfers-baseline'))
  })
  it('gives 200 made-up budgets the same split and totals in every month', () => {
    for (let seed = 1; seed <= 200; seed++) sameFigures(generated(seed))
  })
  it('opens as the version 4 fixture', () => {
    expect(JSON.parse(JSON.stringify(decodeBudgetDocument(fixture('plan-transfers-baseline'))))).toEqual(fixture('plan-dated-items'))
    expect(decodeBudgetDocument(fixture('plan-dated-items'))).toEqual(fixture('plan-dated-items'))
  })
  it('goes back to version 3 and opens as the same budget', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const document = decodeBudgetDocument(generated(seed))!
      const back = exportV3Document(document)
      expect(back.version).toBe(3)
      expect(back.budget).not.toHaveProperty('items')
      expect(decodeBudgetDocument(JSON.parse(JSON.stringify(back)))).toEqual(document)
    }
  })
})

it('refuses a version 4 budget that still has monthly copies, and a version 3 one with dated items', () => {
  const dated = fixture('plan-dated-items'), copied = fixture('plan-transfers-baseline')
  expect(decodeBudgetDocument({ ...dated, budget: { ...dated.budget, snapshots: {} } })).toBeNull()
  expect(decodeBudgetDocument({ ...dated, budget: { ...dated.budget, importedBaseline: [] } })).toBeNull()
  expect(decodeBudgetDocument({ ...dated, version: 3 })).toBeNull()
  expect(decodeBudgetDocument({ ...copied, version: 4 })).toBeNull()
  // Anything a version 3 budget holds that it has no use for is let through, as it always was.
  expect(decodeBudgetDocument({ ...copied, budget: { ...copied.budget, items: 'stray' } })?.budget.items).toHaveLength(40)
  expect(decodeBudgetDocument({ ...copied, version: 5 })).toBeNull()
})

it('splits to the same pence whatever order the items are in', () => {
  for (let seed = 1; seed <= 50; seed++) {
    const { budget } = decodeBudgetDocument(generated(seed))!
    const figures = (items: ReturnType<typeof resolveBudget>['items']) => {
      const { accounts } = budgetTransfers(budget, ['ada', 'ben'], '2026-08', items)
      return accounts.map(account => [account.accountId, account.items.map(item => [item.id, item.byPerson]).sort((a, b) => String(a[0]).localeCompare(String(b[0])))]).sort((a, b) => String(a[0]).localeCompare(String(b[0])))
    }
    const { items } = resolveBudget(budget, '2026-08')
    expect(figures([...items].reverse())).toEqual(figures(items))
  }
})
