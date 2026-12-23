import { describe, expect, it } from 'vitest'
import { decodeBudgetDocument, type BudgetDocument } from './budgetDocument'
import { confirmCame, extraSteps, goalLeft, liveOn, onlyExtraPots, restoreExtra, saveLiveOn, setLiveOn, tickExtra, whereItGoes, type LiveOnRule } from './liveOn'
import { addIncomeSource, updateIncomeAtMonth } from './monthlyBudget'
import { checkPotBalance, potBalance } from './potBalances'
import { setStepTick } from './transferTicks'
import { LIVE_ON_RULE, liveOnExample } from '../test/liveOnExample'

const jan = '2027-01', feb = '2027-02', apr = '2027-04', today = '2026-12-23'
/** Every press a minute after the last, as it is for someone doing them. */
let minutes = 0
const now = () => new Date(Date.parse('2026-12-23T09:00:00Z') + 60000 * ++minutes)
const paid = (document: BudgetDocument, pence: number, month = jan) => confirmCame(document, month, 'ada', now(), 'ada', pence)
const open = (document: BudgetDocument, month = jan) => extraSteps(document, month, 'ada', today).filter(step => step.amountPence)
const asks = (document: BudgetDocument, month = jan) => open(document, month).map(step => [step.key.replace('ada:', ''), step.amountPence])
const makeAll = (document: BudgetDocument, month = jan) => open(document, month).reduce((next, step) => tickExtra(next, month, step, now(), 'ada'), document)
const example = (rule: LiveOnRule | null = LIVE_ON_RULE) => {
  const document = liveOnExample(rule)
  document.budget.pots.push({ id: 'laptop', name: 'Laptop', accountId: 'monzo', kind: 'savings' }, { id: 'other', name: 'Other', accountId: 'monzo', kind: 'savings' })
  return document
}
const pot = (document: BudgetDocument, id: string) => document.budget.pots.find(row => row.id === id)!
const save = (document: BudgetDocument, month: string, rest: string, goal?: [string, number, number]) =>
  saveLiveOn(document, month, 'ada', { rest: { pot: pot(document, rest) }, ...goal ? { goal: { pot: pot(document, goal[0]), leftPence: goal[1], eachPence: goal[2] } } : {} }, now())

describe('changing where it goes after this payday’s moves are made', () => {
  const made = () => makeAll(paid(example({ ...LIVE_ON_RULE, goal: { ...LIVE_ON_RULE.goal!, leftPence: 80000 } }), 560000))
  it.each<[string, (document: BudgetDocument) => BudgetDocument]>([
    ['another goal', document => save(document, jan, 'contractor', ['laptop', 240000, 80000])],
    ['no goal', document => save(document, jan, 'contractor')],
    ['another pot for the rest', document => save(document, jan, 'other', ['course', 80000, 80000])],
    ['more each payday', document => save(document, jan, 'contractor', ['course', 80000, 90000])],
  ])('asks for nothing more with %s', (_, change) => {
    const document = change(made())
    expect(asks(document)).toEqual([])
    // What went where is still listed, so any of it can be undone.
    expect(extraSteps(document, jan, 'ada', today).map(step => step.done?.amountPence)).toEqual([250000, 80000, 170000])
  })
  it('starts the new goal next payday', () => {
    const document = save(made(), jan, 'contractor', ['laptop', 240000, 80000])
    expect(whereItGoes(document, jan, 'ada', 560000, today)).toMatchObject({ goalPence: 0, restPence: 170000, others: [{ potId: 'course', pence: 80000 }] })
    expect(asks(paid(document, 560000, feb), feb)).toEqual([['fund:extra:out:monzo', 250000], ['move:extra:goal:laptop', 80000], ['move:extra:rest:contractor', 170000]])
  })
  it('moves only what a correction adds, or takes it back from where it went', () => {
    const document = save(made(), jan, 'other', ['laptop', 240000, 80000])
    expect(asks(paid(document, 600000))).toEqual([['fund:extra:out:monzo', 40000], ['move:extra:rest:other', 40000]])
    expect(asks(makeAll(paid(document, 600000)))).toEqual([])
    expect(asks(paid(document, 500000))).toEqual([['move:extra:back:contractor', 60000], ['fund:extra:back:monzo', 60000]])
    expect(asks(makeAll(paid(document, 500000)))).toEqual([])
  })
  it('sends a move undone since to where it goes now', () => {
    const document = save(made(), jan, 'other', ['course', 80000, 80000])
    expect(asks(setStepTick(document, jan, 'ada:move:extra:rest:contractor', null))).toEqual([['move:extra:rest:other', 170000]])
  })
})

describe('a payday that’s finished', () => {
  const short = () => makeAll(paid(checkPotBalance(example(), 'contractor', 20000, new Date('2026-12-20T09:00:00Z')), 275000))
  it('stays finished when the pot that couldn’t make it up fills later', () => {
    expect(asks(short())).toEqual([])
    expect(asks(makeAll(paid(short(), 560000, feb), feb))).toEqual([])
    expect(asks(checkPotBalance(short(), 'contractor', 100000, now()))).toEqual([])
  })
  it('never makes up an earlier payday from a later one’s money', () => {
    const skipped = paid(checkPotBalance(example(), 'contractor', 20000, new Date('2026-12-20T09:00:00Z')), 275000)
    expect(whereItGoes(makeAll(paid(skipped, 560000, feb), feb), jan, 'ada', 275000, today)).toMatchObject({ topUpPence: 20000, shortPence: 15000 })
  })
  it('stays finished when the pay lands somewhere else from now on', () => {
    const document = example()
    document.budget.incomeSources[0]!.landsInAccountId = 'monzo'
    const done = makeAll(paid(makeAll(paid(document, 560000)), 560000, feb), feb)
    done.budget = { ...done.budget, incomeSources: done.budget.incomeSources.map(source => source.id === 'a' ? { ...source, landsInAccountId: 'pay' } : source) }
    expect([asks(done), asks(done, feb)]).toEqual([[], []])
    expect(asks(paid(done, 600000))).toEqual([['move:extra:rest:contractor', 40000]])
    expect(asks(paid(done, 560000, '2027-03'), '2027-03')[0]).toEqual(['fund:extra:out:monzo', 250000])
    expect(decodeBudgetDocument(JSON.parse(JSON.stringify(done)))).toEqual(done)
  })
  it('uses the new account while none of its moves is made', () => {
    const document = paid(example(), 560000)
    document.budget.incomeSources[0]!.landsInAccountId = 'monzo'
    expect(asks(document)).toEqual([['move:extra:goal:course', 80000], ['move:extra:rest:contractor', 170000]])
  })
  it('stays finished when its pots move to another account', () => {
    const document = makeAll(paid(example(), 560000))
    document.budget.accounts.push({ id: 'saver', name: 'Saver', ownerPersonIds: ['ada'] })
    document.budget.pots.forEach(row => { if (row.id === 'contractor') row.accountId = 'saver' })
    expect(asks(document)).toEqual([])
  })
})

describe('a pot checked between two moves into it', () => {
  it('counts only what went in since', () => {
    let document = checkPotBalance(makeAll(paid(example(), 560000)), 'contractor', 360000, now())
    document = makeAll(paid(document, 600000))
    expect(potBalance(document, 'contractor', today).balancePence).toBe(400000)
    document = makeAll(paid(document, 610000))
    expect(potBalance(document, 'contractor', today).balancePence).toBe(410000)
    expect(document.ticks![jan]!['ada:move:extra:rest:contractor']!.amountPence).toBe(220000)
    expect(decodeBudgetDocument(JSON.parse(JSON.stringify(document)))).toEqual(document)
    // Undoing the last puts back what it was, parts and all.
    const before = makeAll(paid(checkPotBalance(makeAll(paid(example(), 560000)), 'contractor', 360000, now()), 600000)), key = 'ada:move:extra:rest:contractor'
    expect(restoreExtra(makeAll(paid(before, 610000)), jan, key, before.ticks![jan]![key]).ticks![jan]![key]).toEqual(before.ticks![jan]![key])
  })
})

it('counts a move whole when its parts can’t be read', () => {
  const document = JSON.parse(JSON.stringify(makeAll(paid(example(), 560000)))) as BudgetDocument
  Object.assign(document.ticks![jan]!['ada:move:extra:rest:contractor']!, { earlier: [null, 'x'] })
  expect(potBalance(decodeBudgetDocument(document)!, 'contractor', today).balancePence).toBe(360000)
})

describe('changing it with a later change already saved', () => {
  const each = (document: BudgetDocument) => save(document, jan, 'contractor', ['course', 240000, 90000])
  it('keeps it off from the month it was turned off', () => {
    const document = example()
    document.budget = setLiveOn(document.budget, apr, 'ada', null)
    const changed = each(document)
    expect(liveOn(changed.budget, 'ada', feb)?.goal?.eachPence).toBe(90000)
    expect(liveOn(changed.budget, 'ada', apr)).toBeUndefined()
  })
  it('keeps a different pot from a later month, and carries on through a change of pay', () => {
    const changed = each(save({ ...example(), budget: updateIncomeAtMonth(example().budget, feb, 'a', 330000) }, apr, 'other'))
    expect(liveOn(changed.budget, 'ada', feb)).toMatchObject({ liveOnPence: 330000, goal: { eachPence: 90000 } })
    expect(liveOn(changed.budget, 'ada', apr)).toEqual({ liveOnPence: 330000, restPotId: 'other' })
  })
  it('stops for good when it’s turned off', () => {
    const document = save(example(), apr, 'other')
    expect(liveOn(setLiveOn(document.budget, feb, 'ada', null), 'ada', apr)).toBeUndefined()
  })
})

describe('when it’s on', () => {
  it('is only once it’s been set, never from an old saved setting that matches the pay', () => {
    const document = example(null)
    document.budget.incomePolicies = [{ personId: 'ada', base: { mode: 'live-on', liveOnPence: 250000, surplusDestination: { kind: 'pot', potId: 'contractor' } }, changes: {} }]
    expect(liveOn(updateIncomeAtMonth(document.budget, jan, 'a', 250000), 'ada', jan)).toBeUndefined()
    document.budget.incomePolicies[0]!.base.liveOnPence = 310000
    expect(liveOn(document.budget, 'ada', jan)).toBeUndefined()
    expect(onlyExtraPots(document).size).toBe(0)
  })
  it('carries on with a second salary', () => {
    const budget = addIncomeSource(example().budget, '2027-03', { personId: 'ada', name: 'Teaching', type: 'employment', baseAmountPence: 20000 })
    expect([feb, '2027-03', apr].map(month => liveOn(budget, 'ada', month)?.liveOnPence)).toEqual([310000, 330000, 330000])
  })
  it('comes back when pay goes to £0 and back', () => {
    const none = updateIncomeAtMonth(example().budget, feb, 'a', 0)
    expect(liveOn(none, 'ada', feb)).toBeUndefined()
    expect(liveOn(updateIncomeAtMonth(none, feb, 'a', 310000), 'ada', feb)).toEqual({ liveOnPence: 310000, ...LIVE_ON_RULE })
  })
})

it('keeps a pot the extra went into off Home once nothing names it', () => {
  const made = makeAll(paid(example(), 560000))
  expect(onlyExtraPots(save(made, jan, 'contractor', ['laptop', 240000, 80000])).has('course')).toBe(true)
  expect([...onlyExtraPots({ ...made, budget: setLiveOn(made.budget, jan, 'ada', null) })].sort()).toEqual(['contractor', 'course'])
})

it('balances after any mix of amounts, ticks, undos and changes of pot', () => {
  let seed = 7
  const pick = (count: number) => { seed = seed * 1103515245 + 12345 & 0x7fffffff; return Math.floor(seed / 65536) % count }
  let document = example()
  for (let turn = 0; turn < 600; turn += 1) {
    const steps = extraSteps(document, jan, 'ada', today), step = steps[pick(steps.length || 1)]
    const action = pick(5)
    if (action === 0) document = paid(document, [0, 200000, 275000, 310000, 350000, 480000, 560000, 720000][pick(8)]!)
    else if (action === 1 && step?.amountPence) document = tickExtra(document, jan, step, now(), 'ada')
    else if (action === 2 && step) document = setStepTick(document, jan, step.key, null)
    else if (action === 3 && !pick(3)) document = save(document, jan, ['contractor', 'other'][pick(2)]!, pick(2) ? [['course', 'laptop'][pick(2)]!, 240000, 80000] : undefined)
    // The pot can always make it up here: a short one is tested on its own.
    document = checkPotBalance(checkPotBalance(document, 'contractor', 5000000, now()), 'other', 5000000, now())
    const came = document.payConfirmations?.[jan]?.ada?.amountPence
    if (came === undefined) continue
    const all = makeAll(document), ticks = all.ticks?.[jan] ?? {}
    const sum = (part: string) => Object.entries(ticks).filter(([key]) => key.includes(part)).reduce((total, [, tick]) => total + tick.amountPence, 0)
    expect(asks(all)).toEqual([])
    expect(sum(':goal:') + sum(':rest:') - sum('move:extra:back')).toBe(came - 310000)
    expect(sum(':out:') - sum('fund:extra:back')).toBe(came - 310000)
    expect(goalLeft(all, 'ada', jan) ?? 0).toBeGreaterThanOrEqual(0)
  }
})
