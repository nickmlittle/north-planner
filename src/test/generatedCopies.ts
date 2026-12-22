import type { MonthlyCopies } from '../domain/monthlyCopies'
import { monthlyContributionPence, shiftItemMonth, type BudgetItem } from '../domain/budgetItem'

/** A repeatable source of choices: the same seed always gives the same budget (mulberry32). */
export function chooser(seed: number) {
  let state = seed >>> 0
  const next = () => {
    state = (state + 0x6D2B79F5) >>> 0
    let value = Math.imul(state ^ state >>> 15, 1 | state)
    value = value + Math.imul(value ^ value >>> 7, 61 | value) ^ value
    return ((value ^ value >>> 14) >>> 0) / 4294967296
  }
  const below = (count: number) => Math.floor(next() * count)
  return { below, chance: (odds: number) => next() < odds, pick: <T,>(rows: readonly T[]): T => rows[below(rows.length)]! }
}
export type Chooser = ReturnType<typeof chooser>

const names = ['Rent', 'Energy', 'Film club', 'Gym', 'Food shop', 'Car insurance']
const DESTINATIONS = [{ kind: 'pot', potId: 'bills' }, { kind: 'pot', potId: 'fun' }, { kind: 'account', accountId: 'joint' }] as const

export function generatedItem(choose: Chooser, id: string): BudgetItem {
  const frequency = choose.chance(0.25) ? 'annually' as const : 'monthly' as const
  // Often one of a few prices, so that edits land on a value the item already has in another month.
  const entryAmountPence = choose.chance(0.05) ? 0 : choose.chance(0.5) ? choose.pick(frequency === 'annually' ? [12000, 24000] : [1000, 2000]) : 1 + choose.below(200000)
  const amountPence = monthlyContributionPence(entryAmountPence, frequency)
  const funding = choose.pick(['proportional', 'equal', 'custom', 'single', 'fixed'] as const)
  const ada = choose.chance(0.5) ? Math.floor(amountPence / choose.pick([2, 4])) : choose.below(amountPence + 1)
  return {
    id, name: choose.pick(names), categoryId: choose.pick(['home', 'fun']), entryAmountPence, frequency, amountPence, destination: choose.pick(DESTINATIONS), funding,
    // Left behind by an earlier funding rule, as real budgets can have.
    ...funding === 'single' || choose.chance(0.1) ? { singleFunderId: choose.pick(['ada', 'ben']) } : {},
    ...funding === 'custom' || choose.chance(0.1) ? { customShares: { ada: 1 + choose.below(5), ben: choose.below(5) } } : {},
    ...funding === 'fixed' ? { contributions: [{ personId: 'ada', amountPence: ada }, { personId: 'ben', amountPence: amountPence - ada }] } : {},
    ...choose.chance(0.4) ? { bill: { paidBy: 'direct-debit' as const, day: choose.chance(0.2) ? 'last' as const : 1 + choose.below(28), ...frequency === 'annually' ? { month: 1 + choose.below(12) } : {} } } : {},
  }
}

/** The same item with one or more details from a new one. */
export function variedItem(choose: Chooser, item: BudgetItem): BudgetItem {
  const other = generatedItem(choose, item.id)
  if (choose.chance(0.3)) return { ...item, destination: other.destination }
  if (choose.chance(0.3)) return { ...item, name: other.name }
  if (choose.chance(0.4) && item.funding !== 'fixed') return { ...item, entryAmountPence: other.entryAmountPence, amountPence: monthlyContributionPence(other.entryAmountPence, item.frequency) }
  return other
}

/** A v3 budget's items: monthly copies with items edited, missing, back again, replaced by one of the same name, and reordered. */
export function generatedCopies(seed: number): MonthlyCopies {
  const choose = chooser(seed)
  let count = 0
  const fresh = () => generatedItem(choose, `item-${count++}`)
  let items = Array.from({ length: choose.below(6) }, fresh)
  const gone: BudgetItem[] = []
  const importedBaseline = choose.chance(0.35) ? items : undefined
  const snapshots: MonthlyCopies['snapshots'] = {}
  let month = '2026-01'
  for (let index = choose.below(importedBaseline ? 7 : 8); index > 0; index--) {
    month = shiftItemMonth(month, choose.chance(0.1) ? 240 + choose.below(400) : 1 + choose.below(6))
    if (!choose.chance(0.15)) {
      items = items.flatMap(item => {
        if (choose.chance(0.15)) { gone.push(item); return choose.chance(0.4) ? [{ ...item, id: `item-${count++}` }] : [] }
        return [choose.chance(0.35) ? variedItem(choose, item) : item]
      })
      if (gone.length && choose.chance(0.5)) items = [...items, ...gone.splice(choose.below(gone.length), 1)]
      if (choose.chance(0.4)) items = [...items, fresh()]
      if (choose.chance(0.08)) items = [...items].reverse()
    }
    if (choose.chance(0.05)) { gone.push(...items); items = [] }
    snapshots[month] = { items: structuredClone(items), ...choose.chance(0.1) ? { imported: true } : {} }
  }
  return { snapshots, ...importedBaseline ? { importedBaseline: structuredClone(importedBaseline) } : {} }
}
