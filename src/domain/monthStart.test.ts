import { describe, expect, it } from 'vitest'
import { decodeBudgetDocument, newBudgetDocument, type BudgetDocument } from './budgetDocument'
import { emptyCardTracker, setUpToDate, type CardTransaction } from './cardTracker'
import { markWaiting } from './cardSorting'
import { closeMonth } from './monthStages'
import { monthStart, monthStartWindow, potsMatched } from './monthStart'
import { HOUSEHOLD } from './personTransfers'
import { checkPlan } from './planChanges'
import { checkPotBalance } from './potBalances'
import { monthPaydayPlans } from './monthStages'
import { paydaySteps } from './transferTicks'
import type { BudgetItem } from './monthlyBudget'

const pot = (potId: string) => ({ kind: 'pot' as const, potId })
const account = (accountId: string) => ({ kind: 'account' as const, accountId })
const item = (id: string, amountPence: number, destination: BudgetItem['destination'], extra: Partial<BudgetItem> = {}): BudgetItem => ({ id, name: id, categoryId: 'c', entryAmountPence: amountPence, amountPence, frequency: 'monthly', destination, funding: 'proportional', ...extra })

/** Ada and Ben: pay lands in their own accounts on the 28th; a joint account with Groceries and the Amex pot. */
function household(): BudgetDocument {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  document.workflow.setupComplete = true
  document.budget.categories = [{ id: 'c', name: 'Bills' }]
  document.budget.accounts = [
    { id: 'joint', name: 'Joint', provider: 'Monzo', ownerPersonIds: ['ada', 'ben'] },
    { id: 'ada', name: 'Ada', provider: 'Monzo', ownerPersonIds: ['ada'] },
    { id: 'ben', name: 'Ben', provider: 'Monzo', ownerPersonIds: ['ben'] },
  ]
  document.budget.pots = [{ id: 'groceries', name: 'Groceries', accountId: 'joint' }, { id: 'amex-pot', name: 'Amex', accountId: 'joint' }, { id: 'fun', name: 'Fun', accountId: 'ada' }]
  document.budget.incomeSources = [
    { id: 'a', personId: 'ada', name: 'Job', type: 'employment', baseAmountPence: 300000, changes: {}, payday: { day: 28, ifNotWorkingDay: 'previous' }, landsInAccountId: 'ada' },
    { id: 'b', personId: 'ben', name: 'Job', type: 'employment', baseAmountPence: 200000, changes: {}, payday: { day: 28, ifNotWorkingDay: 'next' }, landsInAccountId: 'ben' },
  ]
  document.budget.snapshots['2026-11'] = { items: [item('groceries', 60000, pot('groceries')), item('fun', 10000, pot('fun'), { funding: 'single', singleFunderId: 'ada' })] }
  document.card = {
    ...emptyCardTracker(),
    cards: [{ id: 'amex', name: 'Amex', closeDay: 24, dueDaysAfterClose: 25, payFromAccountId: 'joint', cardholders: [{ suffix: '41001', personId: 'ada' }, { suffix: '41009', personId: 'ben' }], setAside: { potId: 'amex-pot', fromCloseDate: '2026-10-24' } }],
  }
  return document
}

const tx = (id: string, date: string, amountPence: number, overrides: Partial<CardTransaction> = {}): CardTransaction => ({
  id, cardId: 'amex', date, description: id.toUpperCase(), merchant: id.toUpperCase(), amountPence, kind: 'purchase', cardSuffix: '41001', statementKey: date > '2026-11-24' ? 'amex:2026-12-24' : 'amex:2026-11-24', personId: 'ada', importedAt: '2026-11-29T09:00:00.000Z', ...overrides,
})

/** The Amex review is done: brought in on Sun 29 Nov, nothing to sort or move, the Amex pot checked and matching. */
function reviewed(document = household()): BudgetDocument {
  document.card!.imports = [{ at: '2026-11-29T09:00:00.000Z', cardId: 'amex', fileName: 'a.xlsx', statementKey: 'amex:2026-11-24', rows: 0, added: 0, skipped: 0, sortedByRules: 0, latestDate: '2026-11-28', matchesSummary: true }]
  return checkPotBalance(document, 'amex-pot', 0, new Date('2026-11-29T10:00:00.000Z'))
}

/** Tick every December payday step, at `at`. */
function paid(document: BudgetDocument, at = '2026-11-30T12:00:00.000Z', month = '2026-12'): BudgetDocument {
  const steps = paydaySteps(monthPaydayPlans(document, month).plans)
  return { ...document, ticks: { ...document.ticks, [month]: Object.fromEntries(steps.map(step => [step.key, { amountPence: step.amountPence, at }])) } }
}

describe('the month-start window (D2)', () => {
  it('opens 3 days before the month ends, or on the first payday if that is earlier', () => {
    const document = household()
    // Ada's December pay lands Fri 27 Nov (the 28th is a Saturday): the same day as 3 days before the 30th.
    expect(monthStartWindow(document, '2026-11-26')).toBeNull()
    expect(monthStartWindow(document, '2026-11-27')).toEqual({ month: '2026-12', from: '2026-11-27', until: '2026-12-07' })
    // An earlier payday opens it earlier.
    document.budget.incomeSources[0]!.payday = { day: 20, ifNotWorkingDay: 'previous' }
    expect(monthStartWindow(document, '2026-11-20')).toEqual({ month: '2026-12', from: '2026-11-20', until: '2026-12-07' })
    // With no payday at all, it still opens on the fixed days (F1, D3).
    document.budget.incomeSources.forEach(source => { delete source.payday })
    expect(monthStartWindow(document, '2026-11-26')).toBeNull()
    expect(monthStartWindow(document, '2026-11-27')?.from).toBe('2026-11-27')
  })

  it('lasts until the 7th', () => {
    const document = household()
    expect(monthStartWindow(document, '2026-12-07')?.month).toBe('2026-12')
    expect(monthStartWindow(document, '2026-12-08')).toBeNull()
    expect(monthStart(document, '2026-12-07')?.month).toBe('2026-12')
    expect(monthStart(document, '2026-12-08')).toBeNull()
  })

  it('goes once all four lines, Close and Settle are done', () => {
    let document = reviewed()
    document = checkPlan(document, '2026-12', new Date('2026-11-30T09:00:00.000Z'))
    document = paid(document)
    document = checkPotBalance(document, 'amex-pot', 0, new Date('2026-11-30T13:00:00.000Z'))
    const start = monthStart(document, '2026-11-30')!
    expect(start.ready).toBe(true)
    expect(start.toDo).toBe(0)
    // November can't close before it ends: the card stays, shrunk to its ready line and Later.
    expect(start.later.close).toMatchObject({ month: '2026-11', closed: false, canClose: false, from: '2026-12-03' })
    // Brought in again on Thu 3 Dec, once November's late spending is in; then November closes.
    const broughtIn = { ...document, card: { ...document.card!, imports: [...document.card!.imports, { ...document.card!.imports[0]!, at: '2026-12-03T09:00:00.000Z' }] } }
    expect(monthStart(broughtIn, '2026-12-04')!.later.close).toMatchObject({ canClose: true, closed: false })
    const closed = closeMonth(broughtIn, '2026-11', '2026-12-04', new Date('2026-12-04T09:00:00.000Z'))
    expect(monthStart(closed, '2026-12-04')).toBeNull()
  })

  it('waits for a plan', () => {
    const document = household()
    document.budget.snapshots = {}
    expect(monthStart(document, '2026-11-30')).toBeNull()
  })
})

describe('line 1: last month’s Amex', () => {
  it('is done once the review has nothing to sort, check or move and the pot is checked, waiting rows aside', () => {
    expect(monthStart(household(), '2026-11-30')!.lines.amex).toMatchObject({ done: false, potChecked: false })
    let document = reviewed()
    document.card!.transactions = [tx('zara', '2026-11-20', 6800, { personId: 'ada' }), tx('boots', '2026-11-21', 2345, { personId: 'ben', cardSuffix: '41009' })]
    document = markWaiting(document, 'zara', { kind: 'person', personId: 'ben' }, undefined, new Date('2026-11-29T11:00:00.000Z'))
    let line = monthStart(document, '2026-11-30')!.lines.amex!
    expect(line).toMatchObject({ done: false, toSort: 1 })
    document = markWaiting(document, 'boots', { kind: 'person', personId: 'ada' }, undefined, new Date('2026-11-29T11:00:00.000Z'))
    line = monthStart(document, '2026-11-30')!.lines.amex!
    expect(line.done).toBe(true)
    expect(line.waiting.map(group => [group.key, group.rows.length])).toEqual([['person:ada', 1], ['person:ben', 1]])
  })

  it('counts a bring-in from the last 3 days (D8)', () => {
    const document = reviewed()
    expect(monthStart(document, '2026-12-01')!.lines.amex!.done).toBe(true)
    expect(monthStart(document, '2026-12-02')!.lines.amex!.done).toBe(false)
    expect(monthStart(document, '2026-12-02')!.lines.amex!.flow.landing).toBe('bring-in')
    // "Nothing new: Amex is up to date" counts the same.
    expect(monthStart(setUpToDate(document, 'amex', new Date('2026-12-01T09:00:00.000Z')), '2026-12-03')!.lines.amex!.done).toBe(true)
  })

  it('says what’s left to move into the Amex pot', () => {
    const document = reviewed()
    document.card!.transactions = [tx('tesco', '2026-11-27', 4510, { sort: { lines: [{ amountPence: 4510, destination: pot('groceries') }], by: 'person', at: '2026-11-29T09:30:00.000Z' } })]
    expect(monthStart(document, '2026-11-30')!.lines.amex).toMatchObject({ done: false, toSort: 0, toMove: 1, toMovePence: 4510 })
  })
})

describe('line 2: next month’s plan', () => {
  it('is done once Looks right is pressed, and reopens when the month’s items change (MP1)', () => {
    let document = household()
    expect(monthStart(document, '2026-11-30')!.lines.plan).toMatchObject({ done: false, state: 'unchecked', changes: 0 })
    document = checkPlan(document, '2026-12', new Date('2026-11-30T09:00:00.000Z'))
    expect(monthStart(document, '2026-11-30')!.lines.plan).toMatchObject({ done: true, state: 'checked', checkedAt: '2026-11-30T09:00:00.000Z' })
    // An edit to a later month doesn't reopen it.
    const later = { ...document, budget: { ...document.budget, snapshots: { ...document.budget.snapshots, '2027-02': { items: [item('groceries', 70000, pot('groceries'))] } } } }
    expect(monthStart(later, '2026-11-30')!.lines.plan.state).toBe('checked')
    // December's own change does.
    const changed = { ...document, budget: { ...document.budget, snapshots: { ...document.budget.snapshots, '2026-12': { items: [item('groceries', 65000, pot('groceries'))] } } } }
    expect(monthStart(changed, '2026-11-30')!.lines.plan).toMatchObject({ done: false, state: 'changed', changes: 2 })
    expect(decodeBudgetDocument(JSON.parse(JSON.stringify(document)))).toEqual(document)
  })

  it('lists the yearly bills renewing in the month, and the balance', () => {
    const document = household()
    document.budget.snapshots['2026-11']!.items.push(item('insurance', 3000, pot('groceries'), { name: 'House insurance', frequency: 'annually', entryAmountPence: 36000, bill: { paidBy: 'direct-debit', day: 20, month: 12 } }))
    const plan = monthStart(document, '2026-11-30')!.lines.plan
    expect(plan.renewals).toEqual([{ itemId: 'insurance', name: 'House insurance', date: '2026-12-20', answered: false }])
    expect(plan.balancePence).toBe(500000 - 73000)
  })
})

describe('line 3: payday, and the people', () => {
  it('counts each person’s steps and Either of you’s, and is done when every step is ticked', () => {
    let document = household()
    let start = monthStart(document, '2026-11-30')!
    expect(start.lines.payday).toMatchObject({ done: false, doneSteps: 0, missingPayday: [] })
    expect(start.lines.payday.progress.map(row => row.personId)).toEqual(['ada', 'ben', HOUSEHOLD])
    expect(start.lines.payday.arrivals.map(row => [row.personId, row.date, row.landed])).toEqual([['ada', '2026-11-27', true], ['ben', '2026-11-30', true]])
    expect(start.people.find(row => row.personId === HOUSEHOLD)).toMatchObject({ done: 0, waitsForSends: true, complete: false })
    document = paid(document)
    start = monthStart(document, '2026-11-30')!
    expect(start.lines.payday).toMatchObject({ done: true })
    expect(start.people.every(row => row.complete)).toBe(true)
    expect(start.people.find(row => row.personId === HOUSEHOLD)).toMatchObject({ waitsForSends: false })
  })

  it('leaves out steps for pay already where it lands, and transfers netted to nothing', () => {
    const document = household()
    const before = monthStart(document, '2026-11-30')!.people
    // Ada's Fun pot is in her own account, where her pay lands: a move, but no transfer ("Already in").
    const ada = monthPaydayPlans(document, '2026-12').plans.people.find(plan => plan.personId === 'ada')!
    expect(ada.rows.find(row => row.accountId === 'ada')).toMatchObject({ alreadyThere: true })
    expect(before.find(row => row.personId === 'ada')!.total).toBe(paydaySteps(monthPaydayPlans(document, '2026-12').plans).filter(step => step.personId === 'ada').length)
    // Each funds an item in the other's account: one net transfer, so the side that owes less has no transfer step.
    document.budget.snapshots['2026-11']!.items.push(item('to-ben', 5000, account('ben'), { funding: 'single', singleFunderId: 'ada' }), item('to-ada', 2000, account('ada'), { funding: 'single', singleFunderId: 'ben' }))
    const plans = monthPaydayPlans(document, '2026-12').plans
    const ben = plans.people.find(plan => plan.personId === 'ben')!
    expect(ben.rows.find(row => row.accountId === 'ada')?.net).toMatchObject({ sendPence: 0 })
    const people = monthStart(document, '2026-11-30')!.people
    expect(people.find(row => row.personId === 'ada')!.total).toBe(before.find(row => row.personId === 'ada')!.total + 1)
    expect(people.find(row => row.personId === 'ben')!.total).toBe(before.find(row => row.personId === 'ben')!.total)
  })

  it('names the people a salary has no payday for (D3), and counts Amex questions per person', () => {
    let document = reviewed()
    delete document.budget.incomeSources[1]!.payday
    document.card!.transactions = [tx('zara', '2026-11-20', 6800), tx('pizza', '2026-11-21', 2000)]
    document = markWaiting(document, 'zara', { kind: 'person', personId: 'ben' }, undefined, new Date('2026-11-29T11:00:00.000Z'))
    document = markWaiting(document, 'pizza', { kind: 'discuss' }, undefined, new Date('2026-11-29T11:00:00.000Z'))
    document = paid(document)
    const start = monthStart(document, '2026-11-30')!
    expect(start.lines.payday.missingPayday).toEqual(['ben'])
    expect(start.people.map(row => [row.personId, row.questions, row.complete])).toEqual([['ada', 0, true], ['ben', 1, false], [HOUSEHOLD, 1, false]])
  })
})

describe('line 4: pots match Monzo (D7)', () => {
  it('waits for payday, then needs every pot that counts checked since the last payday tick', () => {
    let document = reviewed()
    document = checkPotBalance(document, 'groceries', 50000, new Date('2026-11-16T09:00:00.000Z'))
    let line = monthStart(document, '2026-11-30')!.lines.pots
    expect(line).toMatchObject({ locked: true, done: false, lastCheckedAt: '2026-11-29T10:00:00.000Z' })
    // Fun was never checked: it shows, but doesn't block (MP3).
    expect(line.notChecked).toEqual(['fun'])
    expect(line.pots.map(row => row.potId)).toEqual(['groceries', 'amex-pot'])
    document = paid(document, '2026-11-30T12:00:00.000Z')
    line = monthStart(document, '2026-11-30')!.lines.pots
    expect(line).toMatchObject({ locked: false, done: false, since: '2026-11-30T12:00:00.000Z' })
    expect(line.pots.map(row => row.sincePayday)).toEqual([false, false])
    document = checkPotBalance(document, 'groceries', 110000, new Date('2026-11-30T13:00:00.000Z'))
    document = checkPotBalance(document, 'amex-pot', 0, new Date('2026-11-30T13:00:00.000Z'))
    line = monthStart(document, '2026-11-30')!.lines.pots
    expect(line.pots.map(row => [row.potId, row.sincePayday, row.state])).toEqual([['groceries', true, 'matches'], ['amex-pot', true, 'matches']])
    expect(line.done).toBe(true)
  })

  it('reads a pot below its bills and spend as short, until it’s explained', () => {
    let document = paid(reviewed())
    document.card!.transactions = [tx('tesco', '2026-11-27', 4510, { sort: { lines: [{ amountPence: 4510, destination: pot('groceries') }], by: 'person', at: '2026-11-29T09:30:00.000Z' } })]
    document = checkPotBalance(document, 'groceries', 1000, new Date('2026-11-30T13:00:00.000Z'))
    let groceries = potsMatched(document, '2026-12', '2026-11-30').pots.find(row => row.potId === 'groceries')!
    expect(groceries).toMatchObject({ state: 'short', gapPence: 1000 - 4510, sincePayday: true })
    document = checkPotBalance(document, 'groceries', 1000, new Date('2026-11-30T13:05:00.000Z'), { reason: 'spent-outside', note: ' Market ' })
    groceries = potsMatched(document, '2026-12', '2026-11-30').pots.find(row => row.potId === 'groceries')!
    expect(groceries).toMatchObject({ state: 'explained', checked: { reason: 'spent-outside', note: 'Market' } })
    expect(decodeBudgetDocument(JSON.parse(JSON.stringify(document)))).toEqual(document)
    const bad = JSON.parse(JSON.stringify(document))
    bad.card.pots.groceries.checkedBalance.reason = 'lost'
    expect(decodeBudgetDocument(bad)).toBeNull()
  })

  it('reads the Amex pot against what it should hold', () => {
    const document = paid(checkPotBalance(reviewed(), 'amex-pot', 2500, new Date('2026-11-30T13:00:00.000Z')))
    expect(potsMatched(document, '2026-12', '2026-11-30').pots.find(row => row.setAside)).toMatchObject({ potId: 'amex-pot', state: 'extra', gapPence: 2500 })
  })
})

describe('Later (D10)', () => {
  it('dates Close from the late postings and lists the month’s closed bills to settle', () => {
    const document = reviewed()
    document.card!.transactions = [tx('tesco', '2026-11-10', 70000, { sort: { lines: [{ amountPence: 70000, destination: pot('groceries') }], by: 'person', at: '2026-11-11T09:00:00.000Z' } }), tx('late', '2026-11-28', 1000, { sort: { lines: [{ amountPence: 1000, destination: pot('groceries') }], by: 'person', at: '2026-11-29T09:00:00.000Z' } })]
    const start = monthStart(document, '2026-11-30')!
    expect(start.later.close).toMatchObject({ month: '2026-11', from: '2026-12-03', canClose: false, overspends: [{ potId: 'groceries', overPence: 11000 }] })
    // The open December statement isn't one to settle yet.
    expect(start.later.settle).toEqual([{ statementKey: 'amex:2026-11-24', closeDate: '2026-11-24', dueDate: '2026-12-19', totalPence: 70000, ready: false, settled: false }])
  })
})
