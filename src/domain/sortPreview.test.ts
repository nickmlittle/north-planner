import { describe, expect, it } from 'vitest'
import { byRule, pot, sortHousehold, TODAY, tx } from './sort.testkit'
import { cardLoop } from './cardLoop'
import { markWaiting, sortTransaction, transactionsToSort } from './cardSorting'
import { cardTracker } from './cardTracker'
import { movesModel, tickAllMoves, tickMove } from './moves'
import { lastMoveRound, sortMove, sortPots, withPlacements } from './sortPreview'

const NOW = new Date('2026-12-20T10:00:00')
const named = (pots: ReturnType<typeof sortPots>) => pots.map(row => `${row.owner}:${row.name}`)

describe('sortPots', () => {
  it('leads with the household’s biggest tracked plan when nothing is suggested', () => {
    const pots = sortPots(sortHousehold(), { person: 'ada', today: TODAY })
    expect(named(pots)).toEqual(['joint:Groceries'])
    // £140.00 and £85.60 of £300.00; the 20th of 31 days leaves 12 with today.
    expect(pots[0]).toMatchObject({ kind: 'plan', plannedPence: 30000, beforePence: 7440, leftPence: 7440, watched: true, daysLeft: 12, gone: 20 / 31, takes: [] })
  })

  it('shows each pot before and after its placements, and changes nothing in the budget', () => {
    const document = sortHousehold(), before = JSON.stringify(document)
    const pots = sortPots(document, { placements: [{ id: 'gardeners', destination: pot('eating-out') }, { id: 'boots', destination: pot('household') }], person: 'ada', today: TODAY })
    expect(pots.map(({ name, beforePence, leftPence }) => [name, beforePence, leftPence])).toEqual([['Groceries', 7440, 7440], ['Eating out', 5350, -900], ['Household', 2600, 800]])
    expect(pots[1]!.takes).toEqual([{ id: 'gardeners', description: 'The Gardener’s Arms', pence: 6250 }])
    expect(JSON.stringify(document)).toBe(before)
  })

  it('agrees with the budget once the rows are placed', () => {
    const document = sortHousehold()
    const preview = sortPots(document, { placements: [{ id: 'amazon', destination: pot('ada-treats') }], person: 'ada', today: TODAY }).find(row => row.potId === 'ada-treats')!
    const placed = sortTransaction(document, 'amazon', [{ amountPence: 5299, destination: pot('ada-treats') }], NOW)
    const after = sortPots(placed, { placed: ['amazon'], person: 'ada', today: TODAY }).find(row => row.potId === 'ada-treats')!
    expect(after).toMatchObject({ beforePence: preview.leftPence, leftPence: preview.leftPence, takes: [] })
  })

  it('orders joint pots, then this person’s, then the other adult’s', () => {
    const placements = [{ id: 'pret', destination: pot('climbing') }, { id: 'amazon', destination: pot('ada-treats') }]
    expect(named(sortPots(sortHousehold(), { placements, person: 'ada', today: TODAY }))).toEqual(['joint:Groceries', 'ada:Treats', 'ben:Climbing'])
    expect(named(sortPots(sortHousehold(), { placements, person: 'ben', today: TODAY }))).toEqual(['joint:Groceries', 'ben:Climbing', 'ada:Treats'])
  })

  it('counts a late row in its own month, with no pace', () => {
    const document = sortHousehold()
    document.card!.transactions.push(tx('late', '2026-11-29', 'Village Market', 1240))
    const late = sortPots(document, { placements: [{ id: 'late', destination: pot('groceries') }], person: 'ada', today: TODAY }).find(row => row.month === '2026-11')!
    expect(late).toMatchObject({ name: 'Groceries', leftPence: 28760, watched: false })
    expect(late.gone).toBeUndefined()
  })

  it('tells a pot for bills and a pot with nothing planned from a plan', () => {
    const pots = sortPots(sortHousehold(), { placements: [{ id: 'pret', destination: pot('bills') }, { id: 'amazon', destination: pot('joint-treats') }], person: 'ada', today: TODAY })
    expect(pots.map(row => [row.name, row.kind, row.sparePence])).toEqual([['Groceries', 'plan', undefined], ['Bills', 'held', undefined], ['Treats', 'unplanned', undefined]])
  })

  it('adds the tracked pots a move takes from, and never the Amex pot or an account', () => {
    const document = sortHousehold()
    const move = sortMove(document, TODAY)!
    expect(named(sortPots(document, { moving: move.ids, person: 'ada', today: TODAY }))).toEqual(['joint:Groceries', 'joint:Eating out', 'joint:Household', 'ada:Eating out', 'ada:Treats'])
    const account = sortPots(document, { placements: [{ id: 'pret', destination: { kind: 'account', accountId: 'joint' } }, { id: 'amazon', destination: pot('amex-pot') }], person: 'ada', today: TODAY })
    expect(named(account)).toEqual(['joint:Groceries'])
  })
})

describe('sortMove', () => {
  it('is what Moves has to move, and what it would be with the rest placed', () => {
    let document = sortHousehold({ waiting: true })
    const move = sortMove(document, TODAY)!
    expect(move.nowPence).toBe(cardLoop(document, TODAY)!.toMovePence)
    expect(move.ids).toHaveLength(8)
    for (const row of transactionsToSort(cardTracker(document))) document = sortTransaction(document, row.id, [{ amountPence: row.amountPence, destination: pot('groceries') }], NOW)
    // The two waiting rows are in neither.
    expect(move.allPence).toBe(cardLoop(document, TODAY)!.toMovePence)
    expect(move.allPence).toBe(move.nowPence + 6250 + 480 + 5299 + 1800)
  })

  it('has none without an Amex pot', () => {
    const document = sortHousehold()
    delete document.card!.cards[0]!.setAside
    expect(sortMove(document, TODAY)).toBeUndefined()
  })
})

describe('lastMoveRound', () => {
  it('is today’s Moved, whose Undo makes it to move again', () => {
    const document = sortHousehold()
    expect(lastMoveRound(document, TODAY)).toBeUndefined()
    const { nowPence } = sortMove(document, TODAY)!
    const moved = tickAllMoves(document, 'ada', NOW, TODAY).document
    const round = lastMoveRound(moved, TODAY)!
    expect(round.pence).toBe(nowPence)
    expect(round.ids).toHaveLength(8)
    expect(sortMove(round.undo(moved), TODAY)!.nowPence).toBe(nowPence)
    expect(lastMoveRound(moved, '2026-12-21')).toBeUndefined()
  })

  it('takes in the pots ticked one at a time before it, and not an earlier round', () => {
    let document = sortHousehold()
    const { nowPence } = sortMove(document, TODAY)!
    document = tickMove(document, movesModel(document, TODAY).accounts[0]!.rows[0]!.key, 'ada', NOW, TODAY)
    document = tickAllMoves(document, 'ada', NOW, TODAY).document
    expect(lastMoveRound(document, TODAY)!.pence).toBe(nowPence)
    document.card!.transactions.push(tx('again', '2026-12-20', 'Green Grocer', 1000, byRule('groceries', 1000)))
    const second = tickAllMoves(document, 'ada', NOW, TODAY).document
    expect(lastMoveRound(second, TODAY)).toMatchObject({ pence: 1000, ids: ['again'] })
  })
})

it('placing a waiting row in a preview takes its mark off only there', () => {
  const document = markWaiting(sortHousehold(), 'pret', { kind: 'discuss' }, undefined, NOW)
  expect(withPlacements(document, [{ id: 'pret', destination: pot('groceries') }]).card!.transactions.find(row => row.id === 'pret')!.waiting).toBeUndefined()
  expect(document.card!.transactions.find(row => row.id === 'pret')!.waiting).toBeDefined()
})
