import { describe, expect, it } from 'vitest'
import { generatedCopies } from '../test/generatedCopies'
import { validBudgetItem, type BudgetItem } from './budgetItem'
import { itemsAt, validDatedItems } from './datedItems'
import { copiesAt, copiesFromItems, itemsFromCopies, sameEveryMonth, type MonthlyCopies } from './monthlyCopies'

const item = (id: string, pence = 1000, name = id): BudgetItem => ({ id, name, categoryId: 'c', entryAmountPence: pence, amountPence: pence, frequency: 'monthly', destination: { kind: 'pot', potId: 'p' }, funding: 'equal' })
const copies = (months: Record<string, BudgetItem[]>, importedBaseline?: BudgetItem[]): MonthlyCopies => ({ snapshots: Object.fromEntries(Object.entries(months).map(([month, items]) => [month, { items }])), ...importedBaseline ? { importedBaseline } : {} })

describe('itemsFromCopies', () => {
  it('adds nothing for a month that repeats the one before', () => {
    const items = itemsFromCopies(copies({ '2026-10': [item('a')], '2027-03': [item('a')] }))
    expect(items).toHaveLength(1)
    expect(items[0]!.spans).toEqual([{ from: '2026-10', starts: expect.any(Object) as unknown, changes: {} }])
  })
  it('records a change of one detail', () => {
    const items = itemsFromCopies(copies({ '2026-10': [item('a')], '2027-03': [item('a', 1200)] }))
    expect(items[0]!.spans[0]!.changes).toEqual({ '2027-03': { price: { entryAmountPence: 1200, frequency: 'monthly' } } })
  })
  it('gives an item that was missing and came back two spans', () => {
    const items = itemsFromCopies(copies({ '2026-10': [item('a')], '2027-01': [], '2027-03': [item('a', 1200)] }))
    expect(items[0]!.spans).toMatchObject([{ from: '2026-10', to: '2026-12' }, { from: '2027-03', starts: { price: { entryAmountPence: 1200 } } }])
  })
  it('keeps an item and its replacement of the same name apart', () => {
    const items = itemsFromCopies(copies({ '2026-10': [item('old', 1000, 'Gym')], '2027-01': [item('new', 1200, 'Gym')] }))
    expect(items.map(row => [row.id, row.spans[0]!.from, row.spans[0]!.to])).toEqual([['new', '2027-01', undefined], ['old', '2026-10', '2026-12']])
  })
  it('leaves imported items undated', () => {
    const items = itemsFromCopies(copies({ '2027-01': [] }, [item('a')]))
    expect(items[0]!.spans[0]).not.toHaveProperty('from')
    expect(items[0]!.spans[0]!.to).toBe('2026-12')
    expect(itemsFromCopies(copies({}, [item('a')]))[0]!.spans).toHaveLength(1)
  })
  it('has nothing for empty months', () => expect(itemsFromCopies(copies({ '2026-10': [] }, []))).toEqual([]))
  it('takes the latest month’s order where two disagree, and fits earlier items around it', () => {
    const items = itemsFromCopies(copies({ '2026-10': [item('b'), item('x'), item('a')], '2027-01': [item('a'), item('b'), item('c')] }))
    expect(items.map(row => row.id)).toEqual(['a', 'b', 'x', 'c'])
    expect(itemsFromCopies(copies({ '2026-10': [item('first'), item('a')], '2027-01': [item('a')] })).map(row => row.id)).toEqual(['first', 'a'])
  })
})

describe('sameEveryMonth', () => {
  it('notices a penny in one later month', () => {
    const original = copies({ '2026-10': [item('a')], '2027-03': [item('a', 1200)] })
    const items = itemsFromCopies(original)
    expect(sameEveryMonth(original, items)).toBe(true)
    expect(sameEveryMonth(copies({ '2026-10': [item('a')], '2027-03': [item('a', 1201)] }), items)).toBe(false)
  })
  it('notices an item in a month that only the converted budget changes in', () => {
    const items = itemsFromCopies(copies({ '2026-10': [item('a')], '2027-03': [item('a', 1200)] }))
    expect(sameEveryMonth(copies({ '2026-10': [item('a')] }), items)).toBe(false)
  })
  it('ignores a field North no longer reads', () => {
    const old = copies({ '2026-10': [{ ...item('a'), colour: 'red' } as BudgetItem] })
    expect(sameEveryMonth(old, itemsFromCopies(old))).toBe(true)
  })
})

it('gives the same items every month, both ways, for generated budgets', () => {
  let gaps = 0, undated = 0, changes = 0
  for (let seed = 1; seed <= 500; seed++) {
    const original = generatedCopies(seed), items = itemsFromCopies(original)
    expect(sameEveryMonth(original, items), `seed ${seed}`).toBe(true)
    expect(validDatedItems(items, validBudgetItem), `seed ${seed}`).toBe(true)
    // Checked here without the code under test's own comparison.
    for (const month of ['1990-01', ...Object.keys(original.snapshots), '2150-01']) {
      const byId = (rows: BudgetItem[]) => [...rows].sort((a, b) => a.id.localeCompare(b.id))
      expect(byId(itemsAt(items, month)), `seed ${seed}, ${month}`).toEqual(byId(copiesAt(original, month)))
    }
    const back = copiesFromItems(items)
    expect(sameEveryMonth(back, items), `seed ${seed}`).toBe(true)
    expect(itemsFromCopies(back), `seed ${seed}`).toEqual(items)
    gaps += items.filter(row => row.spans.length > 1).length
    undated += items.filter(row => row.spans[0]!.from === undefined).length
    changes += items.flatMap(row => row.spans).filter(span => Object.keys(span.changes).length).length
  }
  // The generator really makes the hard cases.
  expect(Math.min(gaps, undated, changes)).toBeGreaterThan(50)
})
