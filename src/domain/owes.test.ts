import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { decodeBudgetDocument, type BudgetDocument } from './budgetDocument'
import { sortTransaction } from './cardSorting'
import { cardTracker, type CardTransaction } from './cardTracker'
import type { BudgetDestination } from './monthlyBudget'
import { movesModel, tickMove, untickMove } from './moves'
import { destinationSide } from './ownership'
import { owes } from './owes'
import { pot, sortHousehold, tx } from './sort.testkit'
import { recordPotMove } from './topUp'

const TODAY = '2026-12-20', NOW = new Date('2026-12-20T10:00:00')
const seed = () => decodeBudgetDocument(JSON.parse(readFileSync(new URL('../../docs/fixtures/plan-transfers-baseline.json', import.meta.url), 'utf8')))!
const sorted = (destination: BudgetDestination, amountPence: number) => ({ sort: { lines: [{ amountPence, destination }], by: 'person' as const, at: '2026-12-09T20:00:00.000Z' } })
const adding = (document: BudgetDocument, ...rows: CardTransaction[]): BudgetDocument => ({ ...document, card: { ...cardTracker(document), transactions: [...cardTracker(document).transactions, ...rows] } })
const only = (document: BudgetDocument, ...rows: CardTransaction[]): BudgetDocument => ({ ...document, card: { ...cardTracker(document), transactions: rows } })
/** Ada's treats and eating out (£64.40) are to move, with £23 on the bill after; four rows are to sort. */
const household = (options?: { waiting?: boolean }) => adding(sortHousehold(options), tx('next', '2026-12-26', 'Book Nook', 2300, { statementKey: 'amex:2027-01-24', ...sorted(pot('clothes'), 2300) }))
const openOn = (document: BudgetDocument, side: string) => movesModel(document, TODAY).accounts.flatMap(account => account.rows)
  .filter(row => !row.tickId && destinationSide(document, row.destination) === side).reduce((sum, row) => sum + row.pence, 0)

describe('owes', () => {
  it('adds up Moves’ open rows from your own pots and accounts, over every bill', () => {
    const document = household()
    expect(owes(document, 'ada', TODAY, false)).toEqual({ sendPence: 8740, backPence: 0, accountId: 'joint', unsorted: 4, soFar: true, card: 'Amex' })
    expect(owes(document, 'ada', TODAY, false)!.sendPence).toBe(openOn(document, 'ada'))
    const direct = adding(document, tx('direct', '2026-12-10', 'Shoes', 1000, sorted({ kind: 'account', accountId: 'ada-own' }, 1000)))
    expect(owes(direct, 'ada', TODAY, false)!.sendPence).toBe(9740)
  })

  it('adds nothing for the other adult’s rows or the household’s', () => {
    const document = household()
    expect(openOn(document, 'household')).toBeGreaterThan(0)
    expect(owes(document, 'ben', TODAY, false)!.sendPence).toBe(0)
    const both = adding(document, tx('rope', '2026-12-10', 'Rope', 3000, sorted(pot('climbing'), 3000)))
    expect(owes(both, 'ben', TODAY, false)!.sendPence).toBe(3000)
    expect(owes(both, 'ada', TODAY, false)!.sendPence).toBe(8740)
  })

  it('drops a row once it is ticked, and has it back when unticked', () => {
    const document = household(), ticked = tickMove(document, 'pot:ada-treats', 'ada', NOW, TODAY)
    const row = movesModel(ticked, TODAY).accounts.flatMap(account => account.rows).find(each => each.key === 'pot:ada-treats')!
    expect(row.tickId).toBeTruthy()
    expect(owes(ticked, 'ada', TODAY, false)!.sendPence).toBe(4540)
    expect(owes(untickMove(ticked, row.tickId!), 'ada', TODAY, false)!.sendPence).toBe(8740)
  })

  it('counts neither a cover you recorded nor payday sends not made', () => {
    const document = household()
    const covered = recordPotMove(document, { id: 'cover', pence: 2000, from: pot('ada-treats'), to: pot('bills') }, NOW)
    expect(cardTracker(covered).potMoves).toHaveLength(1)
    expect(owes(covered, 'ada', TODAY, false)).toEqual(owes(document, 'ada', TODAY, false))
    const paid = structuredClone(document)
    paid.budget.incomeSources = [{ id: 'job', personId: 'ada', name: 'Job', type: 'employment', baseAmountPence: 300000, changes: {}, payday: { day: 18, ifNotWorkingDay: 'previous' } }]
    expect(owes(paid, 'ada', TODAY, false)).toEqual(owes(document, 'ada', TODAY, false))
  })

  it('has a refund to your pot coming back to you', () => {
    const document = only(sortHousehold(), tx('back', '2026-12-10', 'Book Nook', -1250, sorted(pot('ada-treats'), -1250)))
    expect(movesModel(document, TODAY).backPence).toBe(1250)
    expect(owes(document, 'ada', TODAY, false)).toMatchObject({ sendPence: 0, backPence: 1250, soFar: false })
    expect(owes(document, 'ben', TODAY, false)).toMatchObject({ sendPence: 0, backPence: 0 })
  })

  it('is only so far while rows are still to sort, waiting ones included', () => {
    expect(owes(household({ waiting: true }), 'ben', TODAY, false)).toMatchObject({ sendPence: 0, unsorted: 6, soFar: true })
    const document = household({ waiting: true })
    const waiting = only(document, ...cardTracker(document).transactions.filter(row => row.waiting))
    expect(owes(waiting, 'ben', TODAY, false)).toMatchObject({ unsorted: 2, soFar: true })
    const done = only(document, ...cardTracker(document).transactions.filter(row => row.sort))
    expect(owes(done, 'ben', TODAY, false)).toMatchObject({ unsorted: 0, soFar: false })
  })

  it('doesn’t count a refund that cancels its purchase out', () => {
    const bought = tx('coat', '2026-12-10', 'Zara', 6800), back = tx('coat-back', '2026-12-12', 'Zara', -6800)
    const document = only(sortHousehold(), bought, back)
    expect(owes(document, 'ada', TODAY, false)!.unsorted).toBe(1)
    expect(owes(sortTransaction(document, 'coat', [{ amountPence: 6800, destination: pot('groceries') }], NOW), 'ada', TODAY, false)).toMatchObject({ unsorted: 0, soFar: false })
  })

  it('is only so far while card spending is not uploaded', () => {
    const document = only(sortHousehold())
    expect(owes(document, 'ada', TODAY, true)).toMatchObject({ unsorted: 0, soFar: true })
    expect(owes(document, 'ada', TODAY, false)).toMatchObject({ unsorted: 0, soFar: false })
  })

  it('has no line without a second adult, a card, or an Amex pot that is the household’s', () => {
    const changed = (change: (document: BudgetDocument) => void) => { const document = household(); change(document); return owes(document, 'ada', TODAY, false) }
    expect(changed(document => { document.household.adults.pop() })).toBeUndefined()
    expect(changed(document => { delete document.card })).toBeUndefined()
    expect(changed(document => { document.card!.cards = [] })).toBeUndefined()
    expect(changed(document => { delete document.card!.cards[0]!.setAside })).toBeUndefined()
    expect(changed(document => { document.budget.pots = document.budget.pots.filter(row => row.id !== 'amex-pot') })).toBeUndefined()
    expect(changed(document => { document.budget.pots.find(row => row.id === 'amex-pot')!.accountId = 'ada-own' })).toBeUndefined()
    expect(changed(() => {})).toBeDefined()
  })

  it('reads the baseline household’s open row for Ben, and none for Ada', () => {
    expect(owes(seed(), 'ben', '2026-12-09', false)).toMatchObject({ sendPence: 5820, accountId: 'joint', unsorted: 4 })
    expect(owes(seed(), 'ada', '2026-12-09', false)).toMatchObject({ sendPence: 0 })
  })
})
