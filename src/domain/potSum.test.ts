import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { decodeBudgetDocument, newBudgetDocument, type BudgetDocument } from './budgetDocument'
import { emptyCardTracker, type CardTransaction } from './cardTracker'
import type { BudgetDestination } from './monthlyBudget'
import { checkPotBalance } from './potBalances'
import { savePotKind } from './potKinds'
import { carriedOverByMonth, moneyIn, potSum, recentMonths, typicalShop, balanceByMonth } from './potSum'
import { potLines } from './sectionsModel'
import { potChecks } from './potChecks'
import { recordMove } from './setAside'

const pot = (potId: string): BudgetDestination => ({ kind: 'pot', potId })
let next = 0
const tx = (date: string, destination: BudgetDestination | null, amountPence: number, overrides: Partial<CardTransaction> = {}): CardTransaction => ({
  id: `t${next++}`, cardId: 'amex', date, description: 'SHOP', merchant: 'SHOP', amountPence, kind: amountPence < 0 ? 'refund' : 'purchase', cardSuffix: '41001', statementKey: 'amex:2026-11-24', importedAt: 'x',
  ...destination ? { sort: { lines: [{ amountPence, destination }], by: 'person' as const, at: 'x' } } : {}, ...overrides,
})
const at = (date: string, hour = 9) => new Date(`${date}T${String(hour).padStart(2, '0')}:00:00Z`)

/** Groceries: £520 planned, £50 carried over from October, £80 moved to the Amex pot and £30 still waiting. */
function household(): BudgetDocument {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  document.workflow.setupComplete = true
  document.budget.categories = [{ id: 'c', name: 'Spending' }]
  document.budget.accounts = [{ id: 'joint', name: 'Monzo Joint', provider: 'Monzo', ownerPersonIds: ['ada', 'ben'] }]
  document.budget.pots = [{ id: 'amex-pot', name: 'Amex', accountId: 'joint', kind: 'credit-card' }, { id: 'groceries', name: 'Groceries', accountId: 'joint' }, { id: 'bills', name: 'Bills', accountId: 'joint' }]
  const item = (id: string, potId: string, pence: number) => ({ id, name: id, categoryId: 'c', entryAmountPence: pence, amountPence: pence, frequency: 'monthly' as const, destination: pot(potId), funding: 'proportional' as const })
  document.budget.snapshots['2026-11'] = { items: [item('g', 'groceries', 52000), item('b', 'bills', 15000)] }
  document.ticks = { '2026-11': { 'household:move:groceries': { amountPence: 52000, at: at('2026-11-01').toISOString() } } }
  document.card = {
    ...emptyCardTracker(),
    cards: [{ id: 'amex', name: 'Amex', closeDay: 24, dueDaysAfterClose: 25, payFromAccountId: 'joint', cardholders: [], setAside: { potId: 'amex-pot', fromCloseDate: '2026-11-24' } }],
    pots: { groceries: { checkedBalance: { pence: 5000, at: at('2026-10-31').toISOString() } } },
    months: { '2026-10': { closedAt: 'x', leftovers: { groceries: 5000 } } },
    transactions: [tx('2026-11-03', pot('groceries'), 8000, { id: 'tesco' }), tx('2026-11-10', pot('groceries'), 3000, { id: 'lidl' }), tx('2026-11-11', null, 1250, { id: 'unsorted' })],
  }
  return recordMove(document, 'amex', ['tesco'], at('2026-11-05'), 'm1')
}

describe('the pot sum (D2)', () => {
  it('is Left this month + Waiting to move + Carried over = In the pot', () => {
    const sum = potSum(household(), 'groceries', '2026-11', '2026-11-16')
    expect(sum).toMatchObject({ kind: 'tracked', leftPence: 41000, waitingPence: 3000, carriedOverPence: 5000, inPotPence: 49000, notExplainedPence: 0, fresh: false, toSortPence: 1250, toSort: 1 })
    expect(sum.leftPence! + sum.waitingPence + sum.carriedOverPence!).toBe(sum.inPotPence)
  })

  it('has no In the pot before the first check: Left and Waiting only', () => {
    const document = household()
    delete document.card!.pots.groceries!.checkedBalance
    const sum = potSum(document, 'groceries', '2026-11', '2026-11-16')
    expect(sum).toMatchObject({ leftPence: 41000, waitingPence: 3000 })
    expect(sum.inPotPence).toBeUndefined()
    expect(sum.notExplainedPence).toBeUndefined()
  })

  it('counts every ended month’s leftover with no Close record', () => {
    const raw = JSON.parse(readFileSync(new URL('../../docs/fixtures/plan-transfers-baseline.json', import.meta.url), 'utf8'))
    const document = decodeBudgetDocument(raw)!
    // Begin the plan in December, with no earlier activity for Groceries.
    document.budget.snapshots['2026-12'] = document.budget.snapshots['2026-10']!
    delete document.budget.snapshots['2026-10']
    document.card!.transactions = []
    delete document.card!.pots.groceries
    const today = '2027-02-03'
    expect(carriedOverByMonth(document, 'groceries', '2027-02', today).months).toEqual([
      { month: '2027-01', pence: 32547 }, { month: '2026-12', pence: 32547 },
    ])
    expect(potSum(document, 'groceries', '2027-02', today).expectedPence).toBe(3 * 32547)

    document.card!.months['2026-12'] = { closedAt: '2027-01-08T12:00:00.000Z', leftovers: { groceries: 0 } }
    document.card!.pots.groceries = { movedOut: [{ pence: 1000, at: '2027-01-08T12:01:00.000Z' }] }
    expect(potSum(document, 'groceries', '2027-02', today).expectedPence).toBe(2 * 32547 - 1000)
    const lines = potLines(document, '2027-02', today)
    expect(potChecks(document, lines, today).accounts.flatMap(account => account.rows).find(row => row.key === 'groceries')?.north).toBe(2 * 32547 - 1000)

    const checked = checkPotBalance(document, 'groceries', 65000, at('2027-02-03'))
    expect(potSum(checked, 'groceries', '2027-02', today)).toMatchObject({
      expectedPence: 2 * 32547 - 1000, inPotPence: 65000, notExplainedPence: 906,
    })
  })

  it('treats omitted leftovers in a closed month as zero after covers', () => {
    const document = household()
    document.budget.snapshots['2026-10'] = document.budget.snapshots['2026-11']!
    document.card!.transactions = [tx('2026-10-05', pot('groceries'), 55000)]
    // Close stores only positive leftovers; this £30 overspend was covered externally.
    document.card!.months['2026-10'] = { closedAt: '2026-11-01T09:00:00Z', leftovers: {}, covers: [{ potId: 'groceries', amountPence: 3000, source: { kind: 'account', accountId: 'joint' } }] }
    expect(carriedOverByMonth(document, 'groceries', '2026-11', '2026-11-16')).toMatchObject({ totalPence: 0, known: true })
    expect(potSum(document, 'groceries', '2026-11', '2026-11-16').expectedPence).toBeDefined()
    // A covered source can also have its entire positive leftover consumed, hence omitted.
    document.card!.transactions = [tx('2026-10-05', pot('groceries'), 50000)]
    document.card!.months['2026-10']!.covers = [{ potId: 'bills', amountPence: 2000, source: pot('groceries') }]
    expect(carriedOverByMonth(document, 'groceries', '2026-11', '2026-11-16')).toMatchObject({ totalPence: 0, known: true })
  })

  it('keeps a closed month unknown when its omitted leftover could mean a historical kind change', () => {
    let document = household()
    document.budget.snapshots['2026-10'] = document.budget.snapshots['2026-11']!
    document.card!.transactions = [tx('2026-10-05', pot('groceries'), 50000)]
    document = savePotKind(document, 'groceries', 'funded-only')
    document.card!.months['2026-10'] = { closedAt: '2026-11-01T09:00:00Z', leftovers: {} }
    const carry = carriedOverByMonth(document, 'groceries', '2026-11', '2026-11-16')
    expect(carry.known).toBe(false)
    expect(carry.totalPence).toBe(0)
  })

  it('works out a closed month’s Left from its spend at Close when no leftover was saved', () => {
    const document = household()
    document.budget.snapshots['2026-10'] = document.budget.snapshots['2026-11']!
    // £500 spent by Close; a £30 refund sorted later doesn't change what Close saw.
    document.card!.transactions.push(tx('2026-10-05', pot('groceries'), 50000), tx('2026-10-30', pot('groceries'), -3000))
    document.card!.months['2026-10'] = { closedAt: '2026-11-01T09:00:00Z', leftovers: {}, covers: [], closedSpent: { 'pot:groceries': 50000 } }
    expect(carriedOverByMonth(document, 'groceries', '2026-11', '2026-11-16')).toMatchObject({ months: [{ month: '2026-10', pence: 2000 }], totalPence: 2000, known: true })
    const sum = potSum(document, 'groceries', '2026-11', '2026-11-16')
    expect(sum).toMatchObject({ leftPence: 41000, carriedOverPence: 2000 })
    expect(sum.expectedPence).toBe(41000 + sum.waitingPence + 2000)

    // The snapshot is complete: a pot missing from it spent nothing by card at Close.
    document.card!.months['2026-10']!.closedSpent = { 'pot:bills': 4000 }
    expect(carriedOverByMonth(document, 'groceries', '2026-11', '2026-11-16')).toMatchObject({ totalPence: 52000, known: true })

    // A pot Close didn't carry for (Funded only, then) still holds its Left: it counts like any ended month.
    const fundedOnly = savePotKind(document, 'groceries', 'funded-only')
    fundedOnly.card!.months['2026-10']!.closedSpent = { 'pot:groceries': 50000 }
    expect(carriedOverByMonth(fundedOnly, 'groceries', '2026-11', '2026-11-16')).toMatchObject({ totalPence: 2000, known: true })
  })

  it('works out a closed month’s Left after its covers, and what the month before took', () => {
    const document = household()
    document.budget.snapshots['2026-09'] = document.budget.snapshots['2026-11']!
    document.budget.snapshots['2026-10'] = document.budget.snapshots['2026-11']!
    document.card!.transactions.push(tx('2026-09-05', pot('groceries'), 52000), tx('2026-10-05', pot('groceries'), 55000))
    // September moved £20 into October; October went £50 over (£30 + £20 taken), covered from the joint account.
    document.card!.months = {
      '2026-09': { closedAt: '2026-10-01T09:00:00Z', leftovers: {}, covers: [{ potId: 'groceries', amountPence: 2000, source: { kind: 'next-month' } }], closedSpent: { 'pot:groceries': 54000 } },
      '2026-10': { closedAt: '2026-11-01T09:00:00Z', leftovers: {}, covers: [{ potId: 'groceries', amountPence: 5000, source: { kind: 'account', accountId: 'joint' } }], closedSpent: { 'pot:groceries': 55000 } },
    }
    expect(carriedOverByMonth(document, 'groceries', '2026-11', '2026-11-16')).toMatchObject({ months: [], totalPence: 0, known: true })

    // A pot that covered another's overspend gave that money away.
    document.card!.months['2026-10'] = { closedAt: '2026-11-01T09:00:00Z', leftovers: {}, covers: [{ potId: 'bills', amountPence: 1500, source: pot('groceries') }], closedSpent: { 'pot:groceries': 48000 } }
    delete document.card!.months['2026-09']
    expect(carriedOverByMonth(document, 'groceries', '2026-11', '2026-11-16')).toMatchObject({ months: [{ month: '2026-10', pence: 2500 }], known: true })
  })

  it('keeps a closed month unknown with no spend recorded at Close and no saved leftover', () => {
    const document = household()
    document.budget.snapshots['2026-10'] = document.budget.snapshots['2026-11']!
    document.card!.transactions.push(tx('2026-10-05', pot('groceries'), 50000))
    document.card!.months['2026-10'] = { closedAt: '2026-11-01T09:00:00Z', leftovers: {} }
    expect(carriedOverByMonth(document, 'groceries', '2026-11', '2026-11-16').known).toBe(false)
    expect(potSum(document, 'groceries', '2026-11', '2026-11-16').expectedPence).toBeUndefined()
  })

  it('counts an overspend moved to next month once, before the month is closed', () => {
    const document = household()
    document.budget.snapshots['2026-10'] = document.budget.snapshots['2026-11']!
    document.card!.transactions.push(tx('2026-10-05', pot('groceries'), 55000))
    // October is £30 over; a draft cover moves it to November, which takes it (Left £520 − £110 − £30).
    document.card!.months['2026-10'] = { covers: [{ potId: 'groceries', amountPence: 3000, source: { kind: 'next-month' } }] }
    expect(carriedOverByMonth(document, 'groceries', '2026-11', '2026-11-16')).toMatchObject({ months: [], totalPence: 0, known: true })
    const sum = potSum(document, 'groceries', '2026-11', '2026-11-16')
    expect(sum).toMatchObject({ leftPence: 38000, carriedOverPence: 0 })
    expect(sum.expectedPence).toBe(38000 + sum.waitingPence)
  })

  it('keeps an imported baseline expectation unknown without a start, even with dated activity', () => {
    const document = household()
    document.budget.importedBaseline = document.budget.snapshots['2026-11']!.items
    document.budget.snapshots = {}
    document.card!.months = {}
    document.card!.transactions = []
    document.card!.pots.groceries = {}
    document.ticks = {}
    const check = () => potChecks(document, potLines(document, '2026-11', '2026-11-16'), '2026-11-16').accounts.flatMap(account => account.rows).find(row => row.key === 'groceries')!
    expect(potSum(document, 'groceries', '2026-11', '2026-11-16').expectedPence).toBeUndefined()
    expect(check().north).toBeUndefined()
    document.card!.transactions = [tx('2026-10-05', pot('groceries'), 1000)]
    expect(potSum(document, 'groceries', '2026-11', '2026-11-16').expectedPence).toBeUndefined()
    expect(check().north).toBeUndefined()
    const checked = checkPotBalance(document, 'groceries', 4200, at('2026-11-16'))
    const lines = potLines(checked, '2026-11', '2026-11-16')
    const monzo = lines.find(line => line.potId === 'groceries')!.monzo!
    expect(monzo.expected).toBe(4200)
    expect(monzo.parts.thisMonth).toBeUndefined()
    const row = potChecks(checked, lines, '2026-11-16').accounts.flatMap(account => account.rows).find(item => item.key === 'groceries')!
    expect(row.left).toBeUndefined()
    expect(potSum(checked, 'groceries', '2026-11', '2026-11-16').notExplainedPence).toBeUndefined()
  })

  it('excludes movements after the requested historical month or today', () => {
    const document = household()
    document.card!.pots.groceries!.movedOut = [
      { pence: 1000, at: '2026-10-20T09:00:00Z' },
      { pence: 2000, at: '2026-11-20T09:00:00Z' },
    ]
    const october = carriedOverByMonth(document, 'groceries', '2026-10', '2026-12-01')
    expect(october.movedOut).toEqual([{ pence: 1000, at: '2026-10-20T09:00:00Z' }])
    const november = carriedOverByMonth(document, 'groceries', '2026-11', '2026-11-16')
    expect(november.totalPence).toBe(4000)
  })

  it('shows what does not add up as Not explained, until the next check (P1)', () => {
    const missed = household()
    missed.ticks = {}
    expect(potSum(missed, 'groceries', '2026-11', '2026-11-16').notExplainedPence).toBe(-52000)
    const checked = checkPotBalance(household(), 'groceries', 48000, at('2026-11-12'))
    expect(potSum(checked, 'groceries', '2026-11', '2026-11-16')).toMatchObject({ inPotPence: 48000, fresh: true, notExplainedPence: -1000 })
  })

  it('keeps carried-over money out of Left (D13)', () => {
    const sum = potSum(household(), 'groceries', '2026-11', '2026-11-16')
    expect(sum.leftPence).toBe(52000 - 11000)
    expect(sum.carriedOverPence).toBe(5000)
  })

  it('has no Not explained for another month: the balance is today’s', () => {
    expect(potSum(household(), 'groceries', '2026-10', '2026-11-16').notExplainedPence).toBeUndefined()
  })

  it('recomputes when a pot changes kind mid-month: a carry-over pot shows Spare', () => {
    const document = savePotKind(household(), 'groceries', 'carries-over')
    const sum = potSum(document, 'groceries', '2026-11', '2026-11-16')
    expect(sum).toMatchObject({ kind: 'carries-over', inPotPence: 49000, waitingPence: 3000, sparePence: 46000 })
    expect(sum.leftPence).toBeUndefined()
    expect(sum.notExplainedPence).toBeUndefined()
  })

  it('has no Left or Carried over for a savings pot', () => {
    const sum = potSum(savePotKind(household(), 'groceries', 'saving'), 'groceries', '2026-11', '2026-11-16')
    expect(sum).toMatchObject({ kind: 'saving', inPotPence: 49000, waitingPence: 3000 })
    expect(sum.leftPence).toBeUndefined()
    expect(sum.carriedOverPence).toBeUndefined()
  })
})

describe('the pot page figures (health/5)', () => {
  it('works a Save-up pot\'s balance back by month from its check (§1.4)', () => {
    const document = household()
    // Checked £50.00 on 31 Oct, then £520.00 moved in on 1 Nov and £80.00 moved to the Amex pot on 5 Nov.
    expect(balanceByMonth(document, 'groceries', '2026-12', '2026-12-02', 2)).toEqual([{ month: '2026-11', pence: 49000 }, { month: '2026-10', pence: 5000 }])
    // A later check works back: the moves between a month's end and the check come off.
    const later = checkPotBalance(document, 'groceries', 60000, at('2026-11-20'))
    expect(balanceByMonth(later, 'groceries', '2026-12', '2026-12-02', 2)).toEqual([{ month: '2026-11', pence: 60000 }, { month: '2026-10', pence: 60000 - 52000 + 8000 }])
    // Nothing until it's checked.
    document.card!.pots.groceries = {}
    expect(balanceByMonth(document, 'groceries', '2026-12', '2026-12-02')).toEqual([])
  })

  it('works out a typical shop from £30+ purchases in the last 3 months, once there are 3 (P4)', () => {
    const document = household()
    document.card!.transactions = [tx('2026-11-03', pot('groceries'), 8000), tx('2026-10-12', pot('groceries'), 4000)]
    expect(typicalShop(document, 'groceries', '2026-11-11')).toBeUndefined()
    document.card!.transactions.push(tx('2026-09-20', pot('groceries'), 6000), tx('2026-11-04', pot('groceries'), 2999), tx('2026-11-05', pot('groceries'), -5000), tx('2026-08-10', pot('groceries'), 90000))
    // £29.99 is under £30, the refund isn't a purchase and 10 Aug is older than 3 months.
    expect(typicalShop(document, 'groceries', '2026-11-11')).toEqual({ pence: 6000, count: 3 })
    document.card!.transactions.push(tx('2026-11-06', pot('bills'), 70000))
    expect(typicalShop(document, 'groceries', '2026-11-11')!.count).toBe(3)
  })

  it('lists stored leftovers by month and subtracts what moved out', () => {
    const document = household()
    document.card!.months['2026-09'] = { closedAt: 'x', leftovers: { groceries: 2500 } }
    document.card!.pots.groceries = { ...document.card!.pots.groceries, movedOut: [{ pence: 1000, at: at('2026-10-20').toISOString() }] }
    const carried = carriedOverByMonth(document, 'groceries', '2026-11', '2026-11-11')
    expect(carried.months).toEqual([{ month: '2026-10', pence: 5000 }, { month: '2026-09', pence: 2500 }])
    expect(carried.movedOut).toEqual([{ at: at('2026-10-20').toISOString(), pence: 1000 }])
    expect(carried.totalPence).toBe(6500)
    expect(carried.totalPence).toBe(potSum(document, 'groceries', '2026-11', '2026-11-11').carriedOverPence)
    // Asking about October leaves October out, like potSum.
    expect(carriedOverByMonth(document, 'groceries', '2026-10', '2026-11-11').months).toEqual([{ month: '2026-09', pence: 2500 }])
  })

  it('shows the last 3 months of a pot, leaving out empty ones', () => {
    const document = household()
    document.card!.transactions.push(tx('2026-10-05', pot('groceries'), 30000))
    document.budget.snapshots['2026-10'] = document.budget.snapshots['2026-11']!
    expect(recentMonths(document, 'groceries', '2026-11', '2026-11-11')).toEqual([{ month: '2026-10', plannedPence: 52000, spentPence: 30000, leftPence: 22000 }])
  })

  it('reports what payday moved into a pot and its card spend', () => {
    const document = household()
    expect(moneyIn(document, 'groceries', '2026-11', '2026-11-11')).toEqual({ plannedPence: 52000, movedInPence: 52000, onCardPence: 11000 })
    delete document.ticks
    expect(moneyIn(document, 'groceries', '2026-11', '2026-11-11')).toEqual({ plannedPence: 52000, onCardPence: 11000 })
  })
})
