import { describe, expect, it } from 'vitest'
import { detailsOf, itemDates, itemOf, itemsAt, itemVersions, validDatedItems, type DatedItem, type ItemSpan } from './datedItems'
import { monthlyContributionPence, validRecurringBill, type BudgetItem } from './monthlyBudget'

const pot = (potId: string) => ({ kind: 'pot' as const, potId })
const film: DatedItem = {
  id: 'film-club',
  spans: [{
    from: '2026-10',
    starts: { name: 'Film club', categoryId: 'fun', destination: pot('subscriptions'), price: { entryAmountPence: 299, frequency: 'monthly' }, split: { funding: 'equal' } },
    changes: { '2027-01': { destination: pot('days-out') }, '2027-06': { price: { entryAmountPence: 899, frequency: 'monthly' } } },
  }],
}
const span = film.spans[0]!
const withSpan = (change: Partial<ItemSpan>): DatedItem => ({ ...film, spans: [{ ...span, ...change }] })
const plain: BudgetItem = { id: 'x', name: 'X', categoryId: 'c', entryAmountPence: 1000, amountPence: 1000, frequency: 'monthly', destination: pot('p'), funding: 'equal' }
const undated = (item: DatedItem): DatedItem => ({ ...item, spans: item.spans.map(row => { const rest = { ...row }; delete rest.from; return rest }) })

describe('reading a month', () => {
  it('runs each change until that detail next changes', () => {
    expect(itemsAt([film], '2026-09')).toEqual([])
    expect(itemsAt([film], '2026-10')[0]).toMatchObject({ amountPence: 299, destination: pot('subscriptions') })
    expect(itemsAt([film], '2027-05')[0]).toMatchObject({ amountPence: 299, destination: pot('days-out') })
    expect(itemsAt([film], '2027-06')[0]).toMatchObject({ amountPence: 899, destination: pot('days-out') })
  })
  it('stops after its last month', () => {
    const ended = withSpan({ to: '2027-12' })
    expect(itemsAt([ended], '2027-12')).toHaveLength(1)
    expect(itemsAt([ended], '2028-01')).toEqual([])
  })
  it('applies an undated item in every earlier month', () => {
    expect(itemsAt([undated(film)], '1999-01')[0]).toMatchObject({ amountPence: 299 })
  })
  it('leaves a gap between spans', () => {
    const paused: DatedItem = { ...film, spans: [{ ...span, to: '2026-12', changes: {} }, { ...span, from: '2027-03', changes: {} }] }
    expect(['2026-12', '2027-01', '2027-02', '2027-03'].map(month => itemsAt([paused], month).length)).toEqual([1, 0, 0, 1])
  })
  it('takes the bill off when a change says so', () => {
    const bill = { paidBy: 'direct-debit' as const, day: 5 }
    const item = withSpan({ starts: { ...span.starts, bill }, changes: { '2027-01': { bill: null } } })
    expect(itemsAt([item], '2026-12')[0]!.bill).toEqual(bill)
    expect(itemsAt([item], '2027-01')[0]).not.toHaveProperty('bill')
  })
  it('keeps the items in order', () => {
    expect(itemsAt([film, { ...film, id: 'b' }], '2026-10').map(row => row.id)).toEqual(['film-club', 'b'])
  })
})

it('lists the months where something starts, changes or stops', () => {
  expect(itemDates([film])).toEqual(['2026-10', '2027-01', '2027-06'])
  expect(itemDates([withSpan({ to: '2027-12' })])).toEqual(['2026-10', '2027-01', '2027-06', '2028-01'])
  expect(itemDates([undated(film)])).toEqual(['2027-01', '2027-06'])
})

it('lists every version of an item by date', () => {
  expect(itemVersions(film).map(row => [row.amountPence, row.destination])).toEqual([[299, pot('subscriptions')], [299, pot('days-out')], [899, pot('days-out')]])
})

it('turns an item into its details and back', () => {
  const items: BudgetItem[] = [
    plain,
    { ...plain, funding: 'single', singleFunderId: 'ada', bill: { paidBy: 'card', cardId: 'amex', day: 'last' } },
    { ...plain, funding: 'custom', customShares: { ada: 60, ben: 40 } },
    { ...plain, funding: 'fixed', contributions: [{ personId: 'ada', amountPence: 1000 }] },
    { ...plain, funding: 'proportional', frequency: 'annually', entryAmountPence: 1206, amountPence: 101, bill: { paidBy: 'direct-debit', day: 28, month: 12, remindWeeks: 0 } },
  ]
  for (const item of items) expect(itemOf(item.id, detailsOf(item))).toStrictEqual(item)
  expect(detailsOf(plain)).not.toHaveProperty('bill')
})

describe('validity', () => {
  // The rules the budget adds around it: what an item must look like in any one month.
  const validItem = (raw: unknown) => {
    const item = raw as BudgetItem
    return typeof item.name === 'string' && Number.isSafeInteger(item.entryAmountPence) && item.amountPence === monthlyContributionPence(item.entryAmountPence, item.frequency)
      && !!item.destination && typeof item.funding === 'string'
      && (item.funding !== 'fixed' || !!item.contributions && item.contributions.reduce((sum, row) => sum + row.amountPence, 0) === item.amountPence)
      && (item.bill === undefined || validRecurringBill(item.bill, item.frequency))
  }
  const valid = (value: unknown) => validDatedItems(value, validItem)
  const bill = { paidBy: 'direct-debit', day: 5 }
  const fixed = { funding: 'fixed', contributions: [{ personId: 'ada', amountPence: 299 }] }
  const spans = (...rows: unknown[]) => [{ id: 'a', spans: rows }]
  const { from: _from, ...always } = span
  void _from

  it.each<[string, unknown]>([
    ['Film club', [film]],
    ['no items', []],
    ['an undated item with changes', [undated(film)]],
    ['a gap', spans({ ...span, to: '2027-06' }, { ...span, from: '2027-08', changes: {} })],
    ['spans that touch', spans({ ...span, to: '2027-06' }, { ...span, from: '2027-07', changes: {} })],
    ['one month', spans({ ...span, to: '2026-10', changes: {} })],
    ['a change to the value already in force', spans({ ...span, changes: { '2027-01': { price: span.starts.price } } })],
    ['a change in the last month', spans({ ...span, to: '2027-06' })],
  ])('accepts %s', (_name, value) => expect(valid(value)).toBe(true))

  it.each<[string, unknown]>([
    ['something that is not a list', {}],
    ['an item that is not a record', [null]],
    ['no spans', spans()],
    ['spans that are not a list', [{ id: 'a', spans: {} }]],
    ['a repeated id', [film, film]],
    ['an empty id', [{ ...film, id: '' }]],
    ['overlapping spans', spans({ ...span, to: '2027-06' }, { ...span, from: '2027-06', changes: {} })],
    ['spans out of order', spans({ ...span, from: '2027-08', to: '2027-09', changes: {} }, { ...span, from: '2026-10', changes: {} })],
    ['a second span without a start', spans({ ...span, to: '2027-06' }, { ...always, changes: {} })],
    ['a first span without an end', spans(span, { ...span, from: '2028-01', changes: {} })],
    ['an end before the start', spans({ ...span, to: '2026-09', changes: {} })],
    ['a change in the first month', spans({ ...span, changes: { '2026-10': { name: 'x' } } })],
    ['a change before the start', spans({ ...span, changes: { '2026-09': { name: 'x' } } })],
    ['a change after the end', spans({ ...span, to: '2027-05' })],
    ['a month that does not exist', spans({ ...span, changes: { '2027-13': { name: 'x' } } })],
    ['a start that is not a month', spans({ ...span, from: '2026' })],
    ['a null start', spans({ ...span, from: null })],
    ['a null end', spans({ ...span, to: null })],
    ['an empty change', spans({ ...span, changes: { '2027-01': {} } })],
    ['a change to nothing North knows', spans({ ...span, changes: { '2027-01': { colour: 'red' } } })],
    ['a null detail', spans({ ...span, changes: { '2027-01': { price: null } } })],
    ['a missing starting detail', spans({ ...span, starts: { ...span.starts, price: undefined } })],
    ['a null starting bill', spans({ ...span, starts: { ...span.starts, bill: null } })],
    ['fixed amounts that no longer add up', spans({ ...span, starts: { ...span.starts, split: fixed } })],
    ['a yearly price with a monthly bill', spans({ ...span, starts: { ...span.starts, bill }, changes: { '2027-01': { price: { entryAmountPence: 1200, frequency: 'annually' } } } })],
  ])('refuses %s', (_name, value) => expect(valid(value)).toBe(false))
})
