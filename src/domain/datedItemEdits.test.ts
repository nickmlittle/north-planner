import { describe, expect, it } from 'vitest'
import { chooser, generatedCopies, generatedItem, variedItem } from '../test/generatedCopies'
import { editMonth, editRange, laterDates, nextDate } from './datedItemEdits'
import { shiftItemMonth, validBudgetItem, type BudgetItem } from './budgetItem'
import { itemDates, itemsAt, validDatedItems, type DatedItem } from './datedItems'
import { itemsFromCopies } from './monthlyCopies'

const pot = (potId: string) => ({ kind: 'pot' as const, potId })
const item = (id: string, pence: number, extra: Partial<BudgetItem> = {}): BudgetItem => ({ id, name: id, categoryId: 'c', entryAmountPence: pence, amountPence: pence, frequency: 'monthly', destination: pot('subs'), funding: 'equal', ...extra })
const set = (id: string, change: Partial<BudgetItem>) => (items: BudgetItem[]) => items.map(row => row.id === id ? { ...row, ...change } : row)
const price = (id: string, pence: number) => set(id, { entryAmountPence: pence, amountPence: pence })
const remove = (id: string) => (items: BudgetItem[]) => items.filter(row => row.id !== id)
const add = (row: BudgetItem) => (items: BudgetItem[]) => [...items, row]
const start = (...items: BudgetItem[]) => editMonth([], '2026-10', () => items)
const at = (items: DatedItem[], month: string, id = 'film') => itemsAt(items, month).find(row => row.id === id)
const pence = (items: DatedItem[], id: string, ...months: string[]) => months.map(month => at(items, month, id)?.amountPence)
const valid = (items: DatedItem[]) => validDatedItems(items, validBudgetItem)
const fixed = (ada: number, ben: number) => ({ funding: 'fixed' as const, contributions: [{ personId: 'ada', amountPence: ada }, { personId: 'ben', amountPence: ben }] })

/** Energy £148.00 and Film club £2.99 from October, and Film club £8.99 from June. */
const base = () => editMonth(start(item('energy', 14800), item('film', 299)), '2027-06', price('film', 899))

describe('editMonth', () => {
  it('records only what changed, from that month', () => {
    const items = editMonth(start(item('film', 299)), '2027-01', price('film', 399))
    expect(items[0]!.spans).toMatchObject([{ from: '2026-10', changes: { '2027-01': { price: { entryAmountPence: 399, frequency: 'monthly' } } } }])
    expect(Object.keys(items[0]!.spans[0]!.changes['2027-01']!)).toEqual(['price'])
    expect(pence(items, 'film', '2026-12', '2027-01', '2030-01')).toEqual([299, 399, 399])
  })
  it('returns the same items when nothing differs', () => {
    const items = base()
    expect(editMonth(items, '2027-01', rows => rows.map(row => ({ ...row })))).toBe(items)
  })
  it('keeps energy at £165.00 past Film club’s change', () => {
    const items = editMonth(base(), '2027-01', price('energy', 16500))
    expect(pence(items, 'energy', '2026-12', '2027-01', '2027-06')).toEqual([14800, 16500, 16500])
    expect(pence(items, 'film', '2027-05', '2027-06')).toEqual([299, 899])
  })
  it('stops at that item’s own next change of price', () => {
    expect(pence(editMonth(base(), '2027-01', price('film', 399)), 'film', '2027-01', '2027-05', '2027-06')).toEqual([399, 399, 899])
  })
  it('keeps a pot move when a later price change arrives', () => {
    expect(at(editMonth(base(), '2027-01', set('film', { destination: pot('fun') })), '2027-06')).toMatchObject({ amountPence: 899, destination: pot('fun') })
  })
  it('takes the change away when it’s set back to what the month before had', () => {
    const items = editMonth(editMonth(start(item('film', 299)), '2027-01', price('film', 399)), '2027-01', price('film', 299))
    expect(items[0]!.spans[0]!.changes).toEqual({})
  })
  it('takes only that detail away when the month changed others too', () => {
    const both = editMonth(start(item('film', 299)), '2027-01', set('film', { name: 'Films', entryAmountPence: 399, amountPence: 399 }))
    expect(editMonth(both, '2027-01', price('film', 299))[0]!.spans[0]!.changes).toEqual({ '2027-01': { name: 'Films' } })
  })
  it('keeps a planned rise when the same price is typed earlier', () => {
    const typed = editMonth(base(), '2027-01', price('film', 899))
    expect(pence(editMonth(typed, '2027-01', price('film', 299)), 'film', '2027-01', '2027-06')).toEqual([299, 899])
    // Another detail edited in June doesn't tidy the rise away either.
    const moved = editMonth(typed, '2027-06', set('film', { destination: pot('fun') }))
    expect(pence(editMonth(moved, '2027-02', price('film', 999)), 'film', '2027-02', '2027-06')).toEqual([999, 899])
  })
  it('adds an item from that month, with no end', () => {
    const items = editMonth(base(), '2027-01', add(item('gym', 2500)))
    expect(pence(items, 'gym', '2026-12', '2027-01', '2027-06', '2040-01')).toEqual([undefined, 2500, 2500, 2500])
    expect(items.map(row => row.id)).toEqual(['energy', 'film', 'gym'])
  })
  it('removes later changes and a later return', () => {
    const paused = [{ ...base()[1]!, spans: [{ ...base()[1]!.spans[0]!, to: '2027-08' }, { from: '2027-11', starts: base()[1]!.spans[0]!.starts, changes: {} }] }]
    const items = editMonth(paused, '2027-01', remove('film'))
    expect(pence(items, 'film', '2026-12', '2027-01', '2027-06', '2027-11')).toEqual([299, undefined, undefined, undefined])
    expect(items[0]!.spans).toMatchObject([{ to: '2026-12', changes: {} }])
  })
  it('drops an item removed in the month it started', () => {
    expect(editMonth(base(), '2026-10', remove('film')).map(row => row.id)).toEqual(['energy'])
  })
  it('runs an item added back in a gap until its later return', () => {
    const one = start(item('film', 299))[0]!
    const gap = [{ ...one, spans: [{ ...one.spans[0]!, to: '2026-12' }, { ...one.spans[0]!, from: '2027-06' }] }]
    const items = editMonth(gap, '2027-02', add(item('film', 500)))
    expect(pence(items, 'film', '2027-01', '2027-02', '2027-05', '2027-06')).toEqual([undefined, 500, 500, 299])
    expect(valid(items)).toBe(true)
  })
  it('changes an undated item from the month edited, not before', () => {
    const { from: _from, ...always } = start(item('film', 299))[0]!.spans[0]!
    void _from
    const undated = [{ id: 'film', spans: [always] }]
    expect(pence(editMonth(undated, '2027-01', price('film', 399)), 'film', '2020-01', '2026-12', '2027-01')).toEqual([299, 299, 399])
    expect(pence(editMonth(undated, '2027-01', remove('film')), 'film', '2020-01', '2026-12', '2027-01')).toEqual([299, 299, undefined])
  })
  it('changes an item from its first month', () => {
    const items = editMonth(base(), '2026-10', price('film', 199))
    expect(items[1]!.spans[0]).toMatchObject({ starts: { price: { entryAmountPence: 199 } }, changes: { '2027-06': {} } })
    expect(pence(items, 'film', '2026-10', '2027-05', '2027-06')).toEqual([199, 199, 899])
  })
})

describe('details that depend on each other', () => {
  it('keeps the later split when an earlier edit makes amounts fixed', () => {
    const items = editMonth(base(), '2027-01', set('film', fixed(200, 99)))
    expect(at(items, '2027-05')).toMatchObject({ funding: 'fixed', amountPence: 299 })
    expect(at(items, '2027-06')).toMatchObject({ funding: 'equal', amountPence: 899 })
    expect(at(items, '2027-06')).not.toHaveProperty('contributions')
    expect(valid(items)).toBe(true)
  })
  it('keeps the later price’s own fixed split when an earlier price changes', () => {
    const before = editMonth(start(item('film', 299, fixed(200, 99))), '2027-06', set('film', { entryAmountPence: 899, amountPence: 899, ...fixed(500, 399) }))
    const items = editMonth(before, '2027-01', set('film', { entryAmountPence: 399, amountPence: 399, ...fixed(200, 199) }))
    expect(at(items, '2027-06')).toMatchObject({ amountPence: 899, ...fixed(500, 399) })
    expect(valid(items)).toBe(true)
  })
  it('keeps the price a later fixed split was made for', () => {
    const before = editMonth(start(item('film', 299)), '2027-06', set('film', fixed(200, 99)))
    const items = editMonth(before, '2027-01', price('film', 399))
    expect(at(items, '2027-06')).toMatchObject({ amountPence: 299, ...fixed(200, 99) })
    expect(valid(items)).toBe(true)
  })
  it('keeps the later bill when an earlier edit makes it yearly', () => {
    const before = editMonth(start(item('film', 299, { bill: { paidBy: 'direct-debit', day: 5 } })), '2027-06', price('film', 899))
    const items = editMonth(before, '2027-01', set('film', { frequency: 'annually', entryAmountPence: 3000, amountPence: 250, bill: { paidBy: 'direct-debit', day: 5, month: 3 } }))
    expect(at(items, '2027-06')).toMatchObject({ frequency: 'monthly', amountPence: 899, bill: { paidBy: 'direct-debit', day: 5 } })
    expect(valid(items)).toBe(true)
  })
  it('takes a new bill off a later month that changes how often it’s paid', () => {
    const before = editMonth(start(item('film', 299)), '2027-06', set('film', { frequency: 'annually', entryAmountPence: 3000, amountPence: 250 }))
    const items = editMonth(before, '2027-01', set('film', { bill: { paidBy: 'direct-debit', day: 5 } }))
    expect(at(items, '2027-05')).toHaveProperty('bill')
    expect(at(items, '2027-06')).not.toHaveProperty('bill')
    expect(valid(items)).toBe(true)
  })
  it('keeps the new price when a later bill date was for the old frequency', () => {
    const before = editMonth(start(item('film', 299, { bill: { paidBy: 'direct-debit', day: 5 } })), '2027-06', set('film', { bill: { paidBy: 'direct-debit', day: 9 } }))
    const yearly = { paidBy: 'direct-debit' as const, day: 5, month: 3 }
    const items = editMonth(before, '2027-01', set('film', { frequency: 'annually', entryAmountPence: 3000, amountPence: 250, bill: yearly }))
    expect(at(items, '2027-06')).toMatchObject({ frequency: 'annually', amountPence: 250, bill: yearly })
    expect(valid(items)).toBe(true)
  })
})

describe('editRange', () => {
  it('goes back after Until', () => {
    const items = editRange(start(item('film', 299)), '2027-01', '2027-03', price('film', 500))
    expect(pence(items, 'film', '2026-12', '2027-01', '2027-03', '2027-04')).toEqual([299, 500, 500, 299])
  })
  it('goes back after Until, across a change inside the range', () => {
    const items = editRange(base(), '2027-01', '2027-08', price('film', 500))
    expect(pence(items, 'film', '2027-01', '2027-06', '2027-08', '2027-09')).toEqual([500, 500, 500, 899])
  })
  it('leaves a change just after the end, and other details, as they are', () => {
    const moved = editMonth(base(), '2027-03', set('film', { destination: pot('fun') }))
    const items = editRange(moved, '2027-01', '2027-05', price('film', 500))
    expect(pence(items, 'film', '2027-05', '2027-06')).toEqual([500, 899])
    expect(at(items, '2027-03')!.destination).toEqual(pot('fun'))
    expect(at(items, '2027-06')!.destination).toEqual(pot('fun'))
  })
  it('adds an item for those months only', () => {
    expect(pence(editRange(base(), '2027-01', '2027-02', add(item('gym', 2500))), 'gym', '2026-12', '2027-01', '2027-02', '2027-03')).toEqual([undefined, 2500, 2500, undefined])
  })
  it('stops at the item’s own end', () => {
    const ended = editMonth(base(), '2027-03', remove('film'))
    expect(pence(editRange(ended, '2027-01', '2027-08', price('film', 500)), 'film', '2027-02', '2027-03', '2027-09')).toEqual([500, undefined, undefined])
  })
  it('stays right when a fixed split changes inside the range', () => {
    const before = editMonth(start(item('film', 299)), '2027-02', set('film', { entryAmountPence: 899, amountPence: 899, ...fixed(500, 399) }))
    const items = editRange(before, '2027-01', '2027-03', price('film', 600))
    expect(valid(items)).toBe(true)
    expect(at(items, '2027-02')).toMatchObject({ amountPence: 600, funding: 'equal' })
    expect(at(items, '2027-04')).toMatchObject({ amountPence: 899, ...fixed(500, 399) })
  })
  it('doesn’t remove', () => {
    expect(() => editRange(base(), '2027-01', '2027-02', remove('film'))).toThrow()
  })
})

it('says what a removal takes with it', () => {
  const film = base()[1]!
  expect(laterDates(film, '2027-01')).toEqual([{ month: '2027-06', change: { price: { entryAmountPence: 899, frequency: 'monthly' } } }])
  expect(laterDates(film, '2027-06')).toEqual([])
  const back = { ...film, spans: [{ ...film.spans[0]!, to: '2027-08' }, { ...film.spans[0]!, from: '2027-11', changes: {} }] }
  expect(laterDates(back, '2027-01').at(-1)).toEqual({ month: '2027-11', change: 'returns' })
})

it('finds when a detail next changes', () => {
  const film = base()[1]!
  expect(nextDate(film, '2027-01', ['price'])).toBe('2027-06')
  expect(nextDate(film, '2027-01', ['destination'])).toBeNull()
  expect(nextDate(film, '2027-06', ['price'])).toBeNull()
  expect(nextDate({ ...film, spans: [{ ...film.spans[0]!, to: '2027-08' }] }, '2027-06', ['price'])).toBe('2027-09')
})

it('leaves a valid budget, earlier months and other items alone, whatever is edited', () => {
  for (let seed = 1; seed <= 300; seed++) {
    const choose = chooser(seed)
    let items = itemsFromCopies(generatedCopies(seed))
    for (let step = 0; step < 6; step++) {
      const before = items, month = shiftItemMonth('2026-01', choose.below(60)), here = itemsAt(before, month)
      const target = here.length && !choose.chance(0.2) ? choose.pick(here) : generatedItem(choose, `new-${seed}-${step}`)
      const present = here.includes(target), through = !choose.chance(0.3) ? undefined : shiftItemMonth(month, choose.below(12))
      const varied = present ? variedItem(choose, target) : target
      const change = (rows: BudgetItem[]) => !present ? [...rows, varied] : !through && choose.chance(0.2) ? rows.filter(row => row.id !== target.id) : rows.map(row => row.id === target.id ? varied : row)
      items = through ? editRange(before, month, through, change) : editMonth(before, month, change)
      const label = `seed ${seed}, step ${step}, ${month}`
      expect(valid(items), label).toBe(true)
      const months = [...new Set(['1990-01', shiftItemMonth(month, -1), month, ...itemDates(before), ...itemDates(items), '2150-01'])]
      for (const key of months) {
        const others = (rows: DatedItem[]) => itemsAt(rows, key).filter(row => key >= month ? row.id !== target.id : true)
        expect(others(items), `${label}, seen in ${key}`).toEqual(others(before))
        if (through && key > through && present) expect(itemsAt(items, key), `${label}, after Until in ${key}`).toEqual(itemsAt(before, key))
      }
    }
  }
})
