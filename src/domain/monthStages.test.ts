import { describe, expect, it } from 'vitest'
import { decodeBudgetDocument, newBudgetDocument, type BudgetDocument } from './budgetDocument'
import { emptyCardTracker, type CardTransaction } from './cardTracker'
import { setSettleTick, settleSteps, allSettleSteps, settleWithoutFinal } from './cardStatements'
import { builtUp, closeMonth, closeMonthPlan, coverStepStatus, monthStage, paydayProgress, setCover, setCoverTick } from './monthStages'
import { buildTransferInstructions } from './transferInstructions'
import { budgetTransfers } from './budgetTransfers'
import { orderTransferAccounts, paydayPlans } from './personTransfers'
import { paydaySteps } from './transferTicks'
import { resolveBudget, type BudgetDestination } from './monthlyBudget'

const pot = (potId: string): BudgetDestination => ({ kind: 'pot', potId })
let next = 0
const tx = (date: string, destination: BudgetDestination | null, amountPence: number, statementKey = 'amex:2026-10-24'): CardTransaction => ({
  id: `t${next++}`, cardId: 'amex', date, description: 'SHOP', merchant: 'SHOP', amountPence, kind: amountPence < 0 ? 'refund' : 'purchase', cardSuffix: '41001', statementKey, importedAt: 'x',
  ...destination ? { sort: { lines: [{ amountPence, destination }], by: 'person' as const, at: 'x' } } : {},
})
const now = new Date('2026-11-04T09:00:00Z')

function household(): BudgetDocument {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  document.workflow.setupComplete = true
  document.budget.categories = [{ id: 'c', name: 'Spending' }]
  document.budget.accounts = [{ id: 'joint', name: 'Joint', provider: 'Monzo', ownerPersonIds: ['ada', 'ben'] }]
  document.budget.pots = [{ id: 'groceries', name: 'Groceries', accountId: 'joint' }, { id: 'eating', name: 'Eating out', accountId: 'joint' }, { id: 'car', name: 'Car', accountId: 'joint' }, { id: 'bills', name: 'Bills', accountId: 'joint' }, { id: 'buffer', name: 'Buffer', accountId: 'joint' }]
  document.budget.incomeSources = [{ id: 'a', personId: 'ada', name: 'Pay', type: 'employment', baseAmountPence: 300000, changes: {} }, { id: 'b', personId: 'ben', name: 'Pay', type: 'employment', baseAmountPence: 200000, changes: {} }]
  const item = (id: string, potId: string, pence: number) => ({ id, name: id, categoryId: 'c', entryAmountPence: pence, amountPence: pence, frequency: 'monthly' as const, destination: pot(potId), funding: 'proportional' as const })
  document.budget.snapshots['2026-10'] = { items: [item('g', 'groceries', 52000), item('e', 'eating', 15000), item('c', 'car', 8000), item('b', 'bills', 15000)] }
  document.card = {
    ...emptyCardTracker(),
    cards: [{ id: 'amex', name: 'Amex', closeDay: 24, dueDaysAfterClose: 25, payFromAccountId: 'joint', cardholders: [] }],
    pots: { bills: { carriesOver: true } },
    transactions: [tx('2026-10-05', pot('groceries'), 51180), tx('2026-10-10', pot('eating'), 18500), tx('2026-10-12', pot('car'), 3500), tx('2026-10-28', pot('bills'), 4000, 'amex:2026-11-24')],
    imports: [{ at: '2026-11-04T08:00:00.000Z', cardId: 'amex', fileName: 'a.xlsx', statementKey: 'amex:2026-11-24', rows: 1, added: 1, skipped: 0, sortedByRules: 0, latestDate: '2026-10-28', matchesSummary: true }],
  }
  return document
}

function tickPayday(document: BudgetDocument, month: string, count = Infinity): BudgetDocument {
  const ids = document.household.adults.map(person => person.id)
  const instructions = buildTransferInstructions(document, month)
  const plans = paydayPlans(document, month, orderTransferAccounts(budgetTransfers(document.budget, ids, month, resolveBudget(document.budget, month).items).accounts, instructions, document.budget.accounts, ids, new Map()), instructions)
  const steps = paydaySteps(plans).slice(0, count)
  return { ...document, ticks: { ...document.ticks, [month]: Object.fromEntries(steps.map(step => [step.key, { amountPence: step.amountPence, at: 'x' }])) } }
}

describe('month stages', () => {
  it('goes upcoming → funding → funded before the month, then in progress, closing, to settle and settled', () => {
    let document = household()
    // Two fundings, then the four joint pot moves once for the household (D6).
    expect(paydayProgress(document, '2026-12')).toMatchObject({ total: 6, done: 0 })
    expect(monthStage(document, '2026-12', '2026-11-20').stage).toBe('upcoming')
    expect(monthStage(tickPayday(document, '2026-12', 2), '2026-12', '2026-11-28')).toMatchObject({ stage: 'funding', funding: { done: 2, total: 6 } })
    expect(monthStage(tickPayday(document, '2026-12'), '2026-12', '2026-11-28').stage).toBe('funded')
    expect(monthStage(document, '2026-11', '2026-11-12').stage).toBe('in-progress')
    expect(monthStage(document, '2026-10', '2026-11-04')).toMatchObject({ stage: 'closing', statements: ['amex:2026-10-24', 'amex:2026-11-24'] })
    document = closeMonth(document, '2026-10', '2026-11-04', now)
    expect(monthStage(document, '2026-10', '2026-11-04')).toMatchObject({ stage: 'to-settle', unsettled: ['amex:2026-10-24', 'amex:2026-11-24'] })
    for (const key of ['amex:2026-10-24', 'amex:2026-11-24']) {
      document = settleWithoutFinal(document, key, now)
      for (const step of allSettleSteps(settleSteps(document, key)!)) document = setSettleTick(document, key, step.key, step.amountPence, now)
    }
    expect(monthStage(document, '2026-10', '2026-11-26')).toMatchObject({ stage: 'settled', unsettled: [] })
  })
})

describe('closing a month', () => {
  it('closes from the 1st (C7): no late-posting wait, only rows to sort hold it up', () => {
    const document = household()
    document.card!.imports[0]!.at = '2026-10-31T08:00:00.000Z'
    expect(closeMonthPlan(document, '2026-10', '2026-10-31')!.readiness).toMatchObject({ toSort: 0, canClose: false })
    expect(closeMonthPlan(document, '2026-10', '2026-11-01')!.readiness).toEqual({ toSort: 0, waiting: 0, canClose: true })
    document.card!.transactions.push(tx('2026-10-30', null, 100))
    expect(closeMonthPlan(document, '2026-10', '2026-11-04')!.readiness).toMatchObject({ toSort: 1, canClose: false })
    expect(closeMonthPlan(document, '2026-11', '2026-11-20')!.readiness.canClose).toBe(false)
  })

  it('covers an overspend from the buffer by default, or another pot with money left, or next month', () => {
    let document = household()
    const plan = closeMonthPlan(document, '2026-10', '2026-11-04')!
    expect(plan.overspends).toHaveLength(1)
    expect(plan.overspends[0]).toMatchObject({ potId: 'eating', overPence: 3500, cover: { potId: 'eating', amountPence: 3500, source: { kind: 'account', accountId: 'joint' } }, stepKey: 'cover:eating' })
    expect(plan.overspends[0]!.options).toEqual([
      { source: { kind: 'account', accountId: 'joint' } },
      { source: pot('car'), leftPence: 4500 },
      { source: pot('groceries'), leftPence: 820 },
      { source: { kind: 'next-month' } },
    ])
    document = setCover(document, '2026-10', { potId: 'eating', amountPence: 3500, source: pot('car') })
    const fromCar = closeMonthPlan(document, '2026-10', '2026-11-04')!
    expect(fromCar.overspends[0]!.cover.source).toEqual(pot('car'))
    expect(fromCar.leftovers.find(row => row.potId === 'car')!.leftPence).toBe(1000)
    // Ticking the step, then choosing another source, drops the tick.
    document = setCoverTick(document, '2026-10', 'eating', 3500, now)
    expect(coverStepStatus(document.card!.months['2026-10'], fromCar.overspends[0]!).state).toBe('done')
    document = setCover(document, '2026-10', { potId: 'eating', amountPence: 3500, source: { kind: 'next-month' } })
    expect(document.card!.months['2026-10']!.coverTicks).toBeUndefined()
    expect(decodeBudgetDocument(JSON.parse(JSON.stringify(document)))).toEqual(document)
  })

  it('records covers, leftovers and what was spent, and shows changes after closing', () => {
    let document = household()
    document = closeMonth(document, '2026-10', '2026-11-04', now)
    const record = document.card!.months['2026-10']!
    expect(record).toMatchObject({ closedAt: '2026-11-04T09:00:00.000Z', covers: [{ potId: 'eating', amountPence: 3500, source: { kind: 'account', accountId: 'joint' } }], leftovers: { groceries: 820, car: 4500 } })
    expect(record.closedSpent).toEqual({ 'pot:groceries': 51180, 'pot:eating': 18500, 'pot:car': 3500, 'pot:bills': 4000 })
    expect(closeMonthPlan(document, '2026-10', '2026-11-04')!.changedSinceClosed).toEqual([])
    document.card!.transactions.push(tx('2026-10-31', pot('groceries'), 500))
    expect(closeMonthPlan(document, '2026-10', '2026-11-06')!.changedSinceClosed).toEqual([{ key: 'pot:groceries', destination: pot('groceries'), closedPence: 51180, nowPence: 51680 }])
    document = closeMonth(document, '2026-10', '2026-11-06', now)
    expect(document.card!.months['2026-10']!.leftovers).toEqual({ groceries: 320, car: 4500 })
    expect(decodeBudgetDocument(JSON.parse(JSON.stringify(document)))).toEqual(document)
  })

  it('a late row reopens a closed month as changed (C7, D4 extended): it counts once sorted, and Close again settles it', () => {
    let document = closeMonth(household(), '2026-10', '2026-11-01', now, 'ada')
    expect(document.card!.months['2026-10']).toMatchObject({ closedBy: 'ada' })
    // A Tesco row dated 31 Oct posts on 6 Nov. Unsorted, it changes nothing yet; sorted, Groceries shows the difference.
    document.card!.transactions.push(tx('2026-10-31', null, 1820))
    expect(closeMonthPlan(document, '2026-10', '2026-11-06')!.changedSinceClosed).toEqual([])
    document.card!.transactions[document.card!.transactions.length - 1]!.sort = { lines: [{ amountPence: 1820, destination: pot('groceries') }], by: 'person', at: 'x' }
    const changed = closeMonthPlan(document, '2026-10', '2026-11-06')!.changedSinceClosed
    expect(changed).toEqual([{ key: 'pot:groceries', destination: pot('groceries'), closedPence: 51180, nowPence: 53000 }])
    // Money left stays in its pot: Groceries' £8.20 was its leftover; the late row turns it into a £10.00 cover.
    expect(builtUp(document.card!, 'groceries')).toBe(820)
    document = closeMonth(document, '2026-10', '2026-11-06', now)
    expect(document.card!.months['2026-10']!.closedBy).toBeUndefined()
    expect(document.card!.months['2026-10']!.covers!.map(row => [row.potId, row.amountPence])).toEqual([['eating', 3500], ['groceries', 1000]])
    expect(builtUp(document.card!, 'groceries')).toBe(0)
    expect(closeMonthPlan(document, '2026-10', '2026-11-06')!.changedSinceClosed).toEqual([])
    expect(decodeBudgetDocument(JSON.parse(JSON.stringify(document)))).toEqual(document)
  })

  it('leaves Funded only and Saving pots out of Close: no cover for their overspend, no leftover, no build-up (D3)', () => {
    const document = household()
    document.budget.accounts.push({ id: 'ada-own', name: 'Ada', provider: 'Starling', ownerPersonIds: ['ada'] })
    document.budget.pots.push({ id: 'spend', name: 'Spending', accountId: 'ada-own' }, { id: 'holidays', name: 'Holidays', accountId: 'joint' })
    const items = document.budget.snapshots['2026-10']!.items
    items.push({ ...items[0]!, id: 's', name: 's', entryAmountPence: 20000, amountPence: 20000, destination: pot('spend') }, { ...items[0]!, id: 'h', name: 'h', entryAmountPence: 30000, amountPence: 30000, destination: pot('holidays') })
    document.card!.pots.holidays = { kind: 'saving' }
    document.card!.transactions.push(tx('2026-10-06', pot('spend'), 25000), tx('2026-10-07', pot('holidays'), 5000))
    const plan = closeMonthPlan(document, '2026-10', '2026-11-04')!
    // Groceries (£511.80 of £520.00) and Eating out (over) are Tracked; the personal pot is over its £200.00 but not covered.
    expect(plan.overspends.map(row => row.potId)).toEqual(['eating'])
    expect(plan.leftovers.map(row => row.potId)).toEqual(expect.not.arrayContaining(['spend', 'holidays']))
    expect(plan.figures.rows.find(row => row.key === 'pot:spend')).toMatchObject({ kind: 'funded-only', status: 'over', leftPence: -5000 })
    // Made Tracked, the same pot is covered like any other.
    document.card!.pots.spend = { kind: 'tracked' }
    expect(closeMonthPlan(document, '2026-10', '2026-11-04')!.overspends.map(row => row.potId).sort()).toEqual(['eating', 'spend'])
  })

  it('next month’s cover moves no money and takes from next month’s pot', () => {
    let document = setCover(household(), '2026-10', { potId: 'eating', amountPence: 3500, source: { kind: 'next-month' } })
    document = closeMonth(document, '2026-10', '2026-11-04', now)
    expect(closeMonthPlan(document, '2026-11', '2026-11-12')!.figures.rows.find(row => row.key === 'pot:eating')).toMatchObject({ takenPence: 3500, leftPence: 11500 })
  })

  it('lists carry-over pots with what’s free', () => {
    const plan = closeMonthPlan(household(), '2026-10', '2026-11-04')!
    expect(plan.carryOver).toEqual([{ potId: 'bills' }])
    const document = household()
    document.card!.transactions.push(tx('2026-10-02', pot('bills'), 1999))
    document.card!.pots.bills = { carriesOver: true, checkedBalance: { pence: 100000, at: '2026-11-01T00:00:00Z' } }
    expect(closeMonthPlan(document, '2026-10', '2026-11-04')!.carryOver).toEqual([{ potId: 'bills', freePence: 100000 - 1999 - 4000, checkedAt: '2026-11-01T00:00:00Z' }])
  })
})
