import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { decodeBudgetDocument, type BudgetDocument } from './budgetDocument'
import { amexPotIds, suggestions } from './cardSorting'
import { monthSpending } from './cardSpending'
import { householdState } from './householdState'
import { confirmPay } from './payConfirmation'
import { monthPaydayPlans } from './monthStages'
import { planStartMonth, resolveBudget } from './monthlyBudget'
import { checkPotBalance, potBalance } from './potBalances'
import { potSum } from './potSum'
import { billsBeforePayday, monthBills, nextPayLands } from './recurringBills'
import { paydaySteps, setStepTick } from './transferTicks'
import { dropMonth, editEveryMonth, setMonth } from '../test/months'

/** The rules North got wrong that survive the redesign, on Ada and Ben's baseline. */

const base = () => decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!

describe('the Amex pot is never a sort destination', () => {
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

describe('Automatic month end', () => {
  it('keeps the prior month’s Left in the expectation used to calculate the current gap', () => {
    let doc = base()
    const today = '2026-11-11'
    const before = potSum(doc, 'groceries', '2026-11', today)
    const october = monthSpending(doc, '2026-10', today).rows.find(row => row.key === 'pot:groceries')!.leftPence
    expect(before.carriedOverPence).toBe(october)
    // Checked at the parts plus £10.00: only the £10.00 is Not explained.
    const parts = before.leftPence! + before.waitingPence + before.carriedOverPence!
    doc = checkPotBalance(doc, 'groceries', parts + 1000, new Date(`${today}T23:00:00`))
    const sum = potSum(doc, 'groceries', '2026-11', today)
    expect(sum.notExplainedPence).toBe(1000)
    expect(sum.inPotPence).toBe(sum.leftPence! + sum.waitingPence + sum.carriedOverPence! + sum.notExplainedPence!)
  })

  it('uses a stored Close record’s leftover for that month', () => {
    const doc = base()
    doc.card!.months['2026-10'] = { closedAt: '2026-11-04T08:30:00.000Z', leftovers: { groceries: 1200 }, closedSpent: {} }
    expect(potSum(doc, 'groceries', '2026-11', '2026-11-11').carriedOverPence).toBe(1200)
  })
})

describe('spare runs to the next payday', () => {
  const withBills = () => {
    const doc = base()
    // A veg box on the 20th and a gym on the 28th, both by direct debit from the Bills pot.
    editEveryMonth(doc.budget, items => [...items,
      { ...items[0]!, id: 'veg', name: 'Veg box', entryAmountPence: 3000, amountPence: 3000, funding: 'equal', destination: { kind: 'pot', potId: 'bills' }, bill: { paidBy: 'direct-debit', day: 20 } },
      { ...items[0]!, id: 'gym', name: 'Gym', entryAmountPence: 3600, amountPence: 3600, funding: 'equal', destination: { kind: 'pot', potId: 'bills' }, bill: { paidBy: 'direct-debit', day: 28 } }])
    return doc
  }
  const due = (doc: BudgetDocument, months: string[], today: string, before: string) => months.flatMap(month => monthBills(doc, month, today))
    .filter(bill => bill.state === 'due' && !bill.tracked && bill.destination.kind === 'pot' && bill.destination.potId === 'bills' && bill.date < before).reduce((sum, bill) => sum + bill.amountPence, 0)

  it('leaves out a bill after payday', () => {
    const doc = withBills()
    // January's money lands Thu 24 Dec (the 28th is the Boxing Day holiday): the gym on the 28th comes after it.
    expect(nextPayLands(doc, '2026-12-08')).toBe('2026-12-24')
    const result = billsBeforePayday(doc, 'bills', '2026-12-08')
    expect(result).toMatchObject({ pence: due(doc, ['2026-12'], '2026-12-08', '2026-12-24'), payday: '2026-12-24' })
    expect(result.bills.map(bill => bill.itemId)).not.toContain('gym')
    expect(monthBills(doc, '2026-12', '2026-12-08').some(bill => bill.itemId === 'gym' && bill.date === '2026-12-28')).toBe(true)
    expect(due(doc, ['2026-12'], '2026-12-08', '2027-01-01') - result.pence).toBe(3600)
    expect(potBalance(doc, 'bills', '2026-12-08').billsDuePence).toBe(result.pence)
  })

  it('takes in the next month’s early bills after a payday, once the move that pays for them is made', () => {
    const unmoved = withBills()
    // January's money is still to go into the pot, so its bills wait for it.
    expect(billsBeforePayday(unmoved, 'bills', '2026-12-31').bills).toEqual([])
    const move = paydaySteps(monthPaydayPlans(unmoved, '2027-01').plans).find(step => step.potId === 'bills')!
    const doc = setStepTick(unmoved, '2027-01', move.key, move.amountPence, new Date('2026-12-30T09:00:00Z'))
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

describe('the plan’s first month', () => {
  it('is the first month with planned items', () => {
    const doc = base()
    expect(planStartMonth(doc.budget)).toBe('2026-10')
    dropMonth(doc.budget, '2026-10')
    setMonth(doc.budget, '2026-11', resolveBudget(base().budget, '2026-11').items)
    expect(planStartMonth(doc.budget)).toBe('2026-11')
  })
})

describe('Home’s payday preview names every remaining step', () => {
  it('lists each step after the next one, with the send to the other person', () => {
    const doc = confirmPay(base(), '2026-11', 'ben', new Date('2026-10-28T09:00:00.000Z'), 'ben')
    const today = '2026-10-28'
    const result = householdState(doc, today, 'ben')
    const send = result.tasks.find(task => task.key === 'send:2026-11:ben')!
    const steps = paydaySteps(monthPaydayPlans(doc, '2026-11').plans).filter(step => step.personId === 'ben')
    const after = steps.length - 1
    expect(send.meta).toMatch(new RegExp(`then ${after} more: `))
    expect(send.meta.split('then ')[1]!.split(': ')[1]!.split(' · ')).toHaveLength(after)
  })
})
