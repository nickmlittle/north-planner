import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { decodeBudgetDocument, type BudgetDocument } from './budgetDocument'
import { amexPotIds, suggestions } from './cardSorting'
import { monthSpending } from './cardSpending'
import { householdState } from './householdState'
import { closeMonth, markAllIn, monthPaydayPlans } from './monthStages'
import { beforePlan, planStartMonth, resolveBudget } from './monthlyBudget'
import { checkPotBalance, potBalance } from './potBalances'
import { potSum, recentMonths } from './potSum'
import { answerRenewal, billsBeforePayday, monthBills, nextPayLands, planDates } from './recurringBills'
import { paydaySteps } from './transferTicks'

/** The rules North got wrong that survive the redesign (docs/sections-build-plan.md §2.7), on Ada and Ben's baseline. */

const base = () => decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!

describe('§2.7 rule 1 · the Amex pot is never a sort destination', () => {
  it('is absent from every suggestion and every destination list', () => {
    const doc = base()
    expect(amexPotIds(doc)).toEqual(new Set(['amex-pot']))
    // Even when the merchant last went there.
    const [first, second] = doc.card!.transactions.filter(row => row.kind === 'purchase')
    first!.sort = { lines: [{ amountPence: first!.amountPence, destination: { kind: 'pot', potId: 'amex-pot' } }], by: 'person', at: '2026-11-01T09:00:00.000Z' }
    second!.merchant = first!.merchant
    for (const row of doc.card!.transactions) expect(suggestions(doc, row).some(item => item.destination.kind === 'pot' && item.destination.potId === 'amex-pot')).toBe(false)
  })
})

describe('§2.7 rule 2 · last month’s money left is named, not Not explained', () => {
  it('splits a pot’s gap into this month, last month’s left, to move and not explained', () => {
    let doc = base()
    const today = '2026-11-11'
    const before = potSum(doc, 'groceries', '2026-11', today)
    const october = monthSpending(doc, '2026-10', today).rows.find(row => row.key === 'pot:groceries')!.leftPence
    expect(before.lastMonthLeftPence ?? 0).toBe(october)
    // Checked at the parts plus £10.00: only the £10.00 is Not explained.
    const parts = before.leftPence! + (before.lastMonthLeftPence ?? 0) + before.waitingPence + before.carriedOverPence!
    doc = checkPotBalance(doc, 'groceries', parts + 1000, new Date(`${today}T23:00:00`))
    const sum = potSum(doc, 'groceries', '2026-11', today)
    expect(sum.notExplainedPence).toBe(1000)
    expect(sum.inPotPence).toBe(sum.leftPence! + (sum.lastMonthLeftPence ?? 0) + sum.waitingPence + sum.carriedOverPence! + sum.notExplainedPence!)
  })

  it('stops naming it once that month closes: it’s carried over then', () => {
    let doc = base()
    doc = markAllIn(doc, '2026-10', new Date('2026-11-04T08:00:00.000Z'))
    doc = closeMonth(doc, '2026-10', '2026-11-04', new Date('2026-11-04T08:30:00.000Z'))
    expect(potSum(doc, 'groceries', '2026-11', '2026-11-11').lastMonthLeftPence).toBeUndefined()
  })
})

describe('§2.7 rule 3 · spare runs to the next payday', () => {
  const withBills = () => {
    const doc = base()
    // A veg box on the 20th and a gym on the 29th, both by direct debit from the Bills pot.
    for (const snapshot of Object.values(doc.budget.snapshots)) snapshot.items = [...snapshot.items,
      { ...snapshot.items[0]!, id: 'veg', name: 'Veg box', entryAmountPence: 3000, amountPence: 3000, funding: 'equal', destination: { kind: 'pot', potId: 'bills' }, bill: { paidBy: 'direct-debit', day: 20 } },
      { ...snapshot.items[0]!, id: 'gym', name: 'Gym', entryAmountPence: 3600, amountPence: 3600, funding: 'equal', destination: { kind: 'pot', potId: 'bills' }, bill: { paidBy: 'direct-debit', day: 29 } }]
    return doc
  }
  const due = (doc: BudgetDocument, months: string[], today: string, before: string) => months.flatMap(month => monthBills(doc, month, today))
    .filter(bill => bill.state === 'due' && !bill.tracked && bill.destination.kind === 'pot' && bill.destination.potId === 'bills' && bill.date < before).reduce((sum, bill) => sum + bill.amountPence, 0)

  it('leaves out a bill after payday', () => {
    const doc = withBills()
    // January's money lands Thu 24 Dec (the 28th is the Boxing Day holiday): the gym on the 29th comes after it.
    expect(nextPayLands(doc, '2026-12-08')).toBe('2026-12-24')
    const result = billsBeforePayday(doc, 'bills', '2026-12-08')
    expect(result).toEqual({ pence: due(doc, ['2026-12'], '2026-12-08', '2026-12-24'), payday: '2026-12-24' })
    expect(monthBills(doc, '2026-12', '2026-12-08').some(bill => bill.itemId === 'gym' && bill.date === '2026-12-29')).toBe(true)
    expect(due(doc, ['2026-12'], '2026-12-08', '2027-01-01') - result.pence).toBe(3600)
    expect(potBalance(doc, 'bills', '2026-12-08').billsDuePence).toBe(result.pence)
  })

  it('takes in the next month’s early bills after a payday', () => {
    const doc = withBills()
    // Both pays for January are in by New Year's Eve: the next lands in late January, for February.
    const payday = nextPayLands(doc, '2026-12-31')!
    expect(payday > '2027-01-20' && payday < '2027-02-01').toBe(true)
    const result = billsBeforePayday(doc, 'bills', '2026-12-31')
    expect(result.pence).toBe(due(doc, ['2027-01'], '2026-12-31', payday))
    // January's Council tax on the 1st counts, though it's next month's.
    expect(monthBills(doc, '2027-01', '2026-12-31').some(bill => bill.name === 'Council tax' && bill.date === '2027-01-01')).toBe(true)
    expect(result.pence).toBeGreaterThan(0)
  })
})

describe('§2.7 rule 4 · months before the plan show spend only', () => {
  it('knows when the plan started, and flags the months before it', () => {
    const doc = base()
    expect(planStartMonth(doc.budget)).toBe('2026-10')
    expect(beforePlan(doc.budget, '2026-09')).toBe(true)
    expect(beforePlan(doc.budget, '2026-10')).toBe(false)
    // Start the plan in November: October's spend is "before the plan", never "over" against £0.00.
    delete doc.budget.snapshots['2026-10']
    doc.budget.snapshots['2026-11'] = { items: resolveBudget(base().budget, '2026-11').items }
    expect(planStartMonth(doc.budget)).toBe('2026-11')
    const october = recentMonths(doc, 'groceries', '2026-12', '2026-12-02').find(row => row.month === '2026-10')
    expect(october).toMatchObject({ plannedPence: 0, beforePlan: true })
    expect(recentMonths(doc, 'groceries', '2026-12', '2026-12-02').find(row => row.month === '2026-11')?.beforePlan).toBeUndefined()
  })
})

describe('§2.7 rule 7 · Home’s payday preview names every remaining step', () => {
  it('lists each step after the next one, with the send to the other person', () => {
    const doc = base()
    const today = '2026-10-28'
    const result = householdState(doc, today, 'ben')
    const send = result.tasks.find(task => task.key === 'send:2026-11:ben')!
    const steps = paydaySteps(monthPaydayPlans(doc, '2026-11').plans).filter(step => step.personId === 'ben')
    const after = steps.length - 1
    expect(send.meta).toMatch(new RegExp(`then ${after} more: `))
    expect(send.meta.split('then ')[1]!.split(': ')[1]!.split(' · ')).toHaveLength(after)
  })
})

describe('§2.7 rule 8 · Dates’ reminder tells the truth', () => {
  it('is asked on Home while open, then checked, with when and the price', () => {
    const doc = base()
    const items = resolveBudget(doc.budget, '2026-11').items
    const open = planDates(doc, items, '2026-11-13').yearly.find(row => row.item.name === 'Breakdown cover')!
    expect(open).toMatchObject({ renews: '2026-12-06', remindFrom: '2026-11-08' })
    expect(open.answered).toBeUndefined()
    const answered = answerRenewal(doc, open.item.id, '2026-12-06', undefined, new Date('2026-12-02T10:00:00.000Z'))
    expect(planDates(answered, items, '2026-12-02').yearly.find(row => row.item.name === 'Breakdown cover')).toMatchObject({ answered: true, answer: { at: '2026-12-02T10:00:00.000Z', same: true } })
  })
})
