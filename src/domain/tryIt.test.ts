import { describe, expect, it } from 'vitest'
import type { BudgetDocument } from './budgetDocument'
import { planFit } from './sectionsModel'
import { fitEdit, fitOptions, flexiblePots, goalEdit, goalSeek, simulateCuts, splitByShare } from './tryIt'
import { januaryOver, tryItExample } from '../test/tryItExample'

const doc = tryItExample()
const spares = (d: BudgetDocument, month: string) => planFit(d, month).perPerson.map(row => row.spare)
const total = (cuts: Array<{ pence: number }>) => cuts.reduce((sum, row) => sum + row.pence, 0)

it('the fixture is §3 example 8', () => {
  expect(spares(doc, '2026-12')).toEqual([911, 689])
  expect(planFit(januaryOver(doc), '2027-01')).toMatchObject({ fits: false, over: 11800 })
  expect(spares(januaryOver(doc), '2027-01')).toEqual([-6722, -5078])          // D3
})

describe('goals', () => {
  const goal = { amount: 300000, potId: 'car', by: '2027-08', from: '2027-01', has: 80000, pots: ['going-out', 'ben-treats'] }

  it('§3 example 9: We want £3,000.00 in Car deposit by 31 Aug', () => {
    expect(goalSeek(doc, goal)).toEqual({ has: 80000, inflow: 20000, byThen: 240000, shortfall: 60000, monthly: 7500, options: [
      { kind: 'spare', pence: 1600, short: 5900 },
      { kind: 'cuts', spare: 1600, cuts: [{ potId: 'going-out', pence: 4000 }, { potId: 'ben-treats', pence: 1900 }], short: 0 },
      { kind: 'later', by: '2027-11', monthsLater: 3 },
    ] })
    const result = goalEdit(doc, goal, 'cuts')
    expect(result.edit.until).toBe('2027-08')
    expect(result.edit.add!.item).toMatchObject({ name: 'Car deposit top-up', destination: { kind: 'pot', potId: 'car' } })
    expect(result.edit.add!.item.contributions).toEqual([{ personId: 'ben', amountPence: 5090 }, { personId: 'ada', amountPence: 2410 }])
    expect(result.perPerson.map(row => row.spareAfter)).toEqual([0, 0])
  })

  it('from spare alone adds only the spare', () => {
    const result = goalEdit(doc, goal, 'spare')
    expect(result.monthly).toBe(1600)
    expect(result.edit.cuts).toEqual([])
    expect(result.perPerson.map(row => row.spareAfter)).toEqual([0, 0])
  })

  it('a new pot gets nothing yet, so it has no later date', () => {
    const result = goalSeek(doc, { ...goal, potId: '', newPot: { name: 'Wedding', accountId: 'joint' }, has: 0 })
    expect(result).toMatchObject({ inflow: 0, byThen: 0, shortfall: 300000, monthly: 37500 })
    expect(result.options.map(row => row.kind)).toEqual(['spare', 'cuts'])
  })

  it('needs no ways when it gets there anyway, or when the date has passed', () => {
    expect(goalSeek(doc, { ...goal, amount: 200000 })).toMatchObject({ shortfall: 0, monthly: 0, options: [] })
    expect(goalSeek(doc, { ...goal, by: '2026-12' })).toMatchObject({ monthly: 0, options: [] })
  })
})

describe('cuts', () => {
  const wedding = { newPot: { name: 'Wedding', accountId: 'joint' } }

  it('§3 example 9: If we cut, funded by what each person cuts', () => {
    const result = simulateCuts(doc, [{ potId: 'going-out', pence: 10000 }, { potId: 'ada-treats', pence: 5000 }], 6, '2027-02', wedding)
    expect(result).toMatchObject({ monthly: 15000, total: 90000, byDate: '2027-07-31', fitsAfter: true })
    expect(result.perPerson.map(row => row.gives)).toEqual([5696, 9304])
    expect(result.perPerson.map(row => row.spareAfter)).toEqual([911, 689])
    expect(result.edit.add!.pot).toMatchObject({ name: 'Wedding', accountId: 'joint', kind: 'savings' })
  })

  it('a cut bigger than the pot stops at £0.00', () => {
    expect(simulateCuts(doc, [{ potId: 'ada-treats', pence: 20000 }], 6, '2027-02', { potId: 'car' }).monthly).toBe(12500)
  })

  it('takes a percentage of what the pot gets', () => {
    expect(simulateCuts(doc, [{ potId: 'going-out', percent: 25 }], 6, '2027-02', { potId: 'car' }).monthly).toBe(10000)
  })

  it('until we stop has no total and no date', () => {
    const result = simulateCuts(doc, [{ potId: 'going-out', pence: 10000 }], null, '2027-02', { potId: 'car' })
    expect(result.total).toBeUndefined()
    expect(result.byDate).toBeUndefined()
    expect(result.edit.until).toBeNull()
  })
})

describe('making a month fit', () => {
  it('§3 example 8: Going out and Holidays make January fit', () => {
    const result = fitEdit(januaryOver(doc), '2027-01', [{ potId: 'going-out', pence: 8000 }, { potId: 'holidays', pence: 5400 }])
    expect(result.fitsAfter).toBe(true)
    expect(result.perPerson.map(row => row.spareAfter)).toEqual([911, 689])
    expect(result.edit.until).toBeNull()
  })

  it('offers to drop the biggest new item and find the rest, or to spread it all', () => {
    const [undo, spread, ...rest] = fitOptions(januaryOver(doc), '2027-01', 11800, flexiblePots(januaryOver(doc), '2027-01'))
    expect(undo).toMatchObject({ kind: 'undo', itemId: 'album', name: 'Photo album', pence: 6800 })
    expect(total(undo!.cuts)).toBe(5000)
    expect(spread!.kind).toBe('spread')
    expect(total(spread!.cuts)).toBe(11800)
    expect(rest).toEqual([])
  })
})

it('flexible pots are the ones with money planned, not carried over (D4)', () => {
  expect(flexiblePots(doc, '2026-12', 'car')).toEqual(['groceries', 'going-out', 'holidays', 'ben-treats', 'ada-treats'])
})

it('splits by share, to the penny', () => {
  expect(splitByShare(100, [1, 1, 1])).toEqual([34, 33, 33])
  expect(splitByShare(5900, [40000, 19000])).toEqual([4000, 1900])
  expect(splitByShare(101, [1, 1, 1])).toEqual([34, 34, 33])
  expect(splitByShare(100, [0, 0])).toEqual([0, 0])
})
