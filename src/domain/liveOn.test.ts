import { describe, expect, it } from 'vitest'
import { decodeBudgetDocument, exportV3Document, newBudgetDocument, type BudgetDocument } from './budgetDocument'
import { extraSteps, liveOn, onlyExtraPots, setLiveOn, whereItGoes, type LiveOnRule } from './liveOn'
import { resolveIncomePolicy, updateIncomeAtMonth } from './monthlyBudget'
import { monthPaydayPlans } from './monthStages'
import { confirmPay, undoConfirmPay } from './payConfirmation'
import { checkPotBalance, potBalance } from './potBalances'
import { potReferences, removePot } from './potRemoval'
import { planFit } from './sectionsModel'
import { paydaySteps, setStepTick } from './transferTicks'
import { setMonth } from '../test/months'

const jan = '2027-01', feb = '2027-02', mar = '2027-03', apr = '2027-04', may = '2027-05'
const at = new Date('2026-12-23T09:00:00Z'), today = '2026-12-23'
const rule: LiveOnRule = { restPotId: 'contractor', goal: { potId: 'course', leftPence: 200000, eachPence: 80000, from: jan } }

/** Ada is paid into Barclays and lives on £3,100; Ben is paid £2,000. They split £1,020 of rent by income. */
function household(set: LiveOnRule | null = rule): BudgetDocument {
  const document = newBudgetDocument()
  document.household.adults = [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }]
  document.budget.categories = [{ id: 'home', name: 'Home' }]
  document.budget.accounts = [{ id: 'joint', name: 'Joint', ownerPersonIds: ['ada', 'ben'] }, { id: 'pay', name: 'Barclays', ownerPersonIds: ['ada'] }, { id: 'monzo', name: 'Monzo', ownerPersonIds: ['ada'] }]
  document.budget.pots = [{ id: 'rent', name: 'Rent', accountId: 'joint' }, { id: 'course', name: 'Course fees', accountId: 'monzo' }, { id: 'contractor', name: 'Contractor savings', accountId: 'monzo' }]
  document.budget.incomeSources = [
    { id: 'a', personId: 'ada', name: 'Salary', type: 'employment', baseAmountPence: 310000, changes: {}, payday: { day: 28, ifNotWorkingDay: 'previous' }, landsInAccountId: 'pay' },
    { id: 'b', personId: 'ben', name: 'Salary', type: 'employment', baseAmountPence: 200000, changes: {} },
  ]
  setMonth(document.budget, '2026-12', [{ id: 'rent', name: 'Rent', categoryId: 'home', entryAmountPence: 102000, amountPence: 102000, frequency: 'monthly', funding: 'proportional', destination: { kind: 'pot', potId: 'rent' } }])
  if (set) document.budget = setLiveOn(document.budget, jan, 'ada', set)
  return document
}
const paid = (document: BudgetDocument, month: string, pence: number) => confirmPay(document, month, 'ada', at, 'ada', pence)
const steps = (document: BudgetDocument, month = jan) => extraSteps(document, month, 'ada', today)
const open = (document: BudgetDocument, month = jan) => steps(document, month).filter(step => step.amountPence > 0).map(step => [step.key, step.amountPence])
/** Ticks the step with this key, as Sent it does. */
const tick = (document: BudgetDocument, key: string, month = jan) => { const step = steps(document, month).find(row => row.key === key)!; return setStepTick(document, month, key, step.recordPence, at, 'ada') }
const tickAll = (document: BudgetDocument, month = jan) => open(document, month).reduce((next, [key]) => tick(next, key as string, month), document)

const SEND = 'ada:fund:extra:out:monzo', GOAL = 'ada:move:extra:goal:course', REST = 'ada:move:extra:rest:contractor'
const BACK = 'ada:move:extra:back:contractor', RETURN = 'ada:fund:extra:back:monzo'

describe('the amount someone lives on', () => {
  it('is what the plan already counts as their pay, from the month it’s set', () => {
    expect(liveOn(household().budget, 'ada', jan)).toEqual({ liveOnPence: 310000, ...rule })
    expect(liveOn(household().budget, 'ada', '2026-12')).toBeUndefined()
    expect(liveOn(household().budget, 'ben', jan)).toBeUndefined()
  })
  it('follows a change to their pay in the plan, now or from a later month', () => {
    let budget = updateIncomeAtMonth(household().budget, mar, 'a', 330000)
    expect([jan, mar, may].map(month => liveOn(budget, 'ada', month)?.liveOnPence)).toEqual([310000, 330000, 330000])
    budget = updateIncomeAtMonth(budget, jan, 'a', 300000)
    expect([jan, feb, mar].map(month => liveOn(budget, 'ada', month)?.liveOnPence)).toEqual([300000, 300000, 330000])
    expect(updateIncomeAtMonth(budget, jan, 'b', 210000).incomePolicies).toBe(budget.incomePolicies)
  })
  it('keeps to changes of pay already saved for later when it’s set', () => {
    const before = updateIncomeAtMonth(household(null).budget, apr, 'a', 350000)
    const budget = setLiveOn(before, jan, 'ada', rule)
    expect([jan, apr].map(month => liveOn(budget, 'ada', month)?.liveOnPence)).toEqual([310000, 350000])
  })
  it('stops from the month it’s turned off', () => {
    const budget = setLiveOn(household().budget, mar, 'ada', null)
    expect([jan, feb, mar, may].map(month => !!liveOn(budget, 'ada', month))).toEqual([true, true, false, false])
  })
  it('leaves an old saved setting that doesn’t match the plan asleep', () => {
    const document = household(null)
    document.budget.incomePolicies = [{ personId: 'ada', base: { mode: 'live-on', liveOnPence: 250000, surplusDestination: { kind: 'pot', potId: 'contractor' } }, changes: {} }]
    expect(liveOn(document.budget, 'ada', jan)).toBeUndefined()
    expect(steps(paid(document, jan, 560000))).toEqual([])
    document.budget.incomePolicies = [{ personId: 'ada', base: { mode: 'live-on', liveOnPence: 310000 }, changes: {} }]
    expect(liveOn(document.budget, 'ada', jan)).toBeUndefined()
    expect(updateIncomeAtMonth(document.budget, jan, 'a', 1).incomePolicies).toBe(document.budget.incomePolicies)
  })
})

describe('where the pay goes', () => {
  const goes = (pence: number, document = household(), month = jan) => whereItGoes(document, month, 'ada', pence, today)
  it('sends the goal its amount and the pot for the rest what’s over', () => {
    expect(goes(560000)).toEqual({ goalPence: 80000, goalAfter: 2, restPence: 170000, topUpPence: 0, shortPence: 0, goalMissed: false })
    expect(goes(870000)).toMatchObject({ goalPence: 80000, restPence: 480000 })
  })
  it('puts living money first, then the goal', () => {
    expect(goes(350000)).toMatchObject({ goalPence: 40000, goalAfter: 2, restPence: 0, topUpPence: 0 })
    expect(goes(310000)).toMatchObject({ goalPence: 0, restPence: 0, topUpPence: 0, goalMissed: true })
  })
  it('tops up from the pot for the rest when less comes in, or nothing', () => {
    expect(goes(275000)).toMatchObject({ goalPence: 0, restPence: 0, topUpPence: 35000, shortPence: 0, goalMissed: true })
    expect(goes(0)).toMatchObject({ topUpPence: 310000 })
  })
  it('takes only what the pot holds, and says how much is still missing', () => {
    const document = checkPotBalance(household(), 'contractor', 20000, new Date('2026-12-20T09:00:00Z'))
    expect(goes(275000, document)).toMatchObject({ topUpPence: 20000, shortPence: 15000 })
    expect(goes(295000, document)).toMatchObject({ topUpPence: 15000, shortPence: 0 })
  })
  it('makes the last goal payment whatever is left, then none', () => {
    let document = household()
    const seen: unknown[] = []
    for (const month of [jan, feb, mar, apr, may]) {
      document = paid(document, month, 560000)
      const { goalPence, goalAfter, restPence, goalMissed } = goes(560000, document, month)!
      seen.push([goalPence, goalAfter, restPence, goalMissed])
      document = tickAll(document, month)
    }
    expect(seen).toEqual([[80000, 2, 170000, false], [80000, 1, 170000, false], [40000, 0, 210000, false], [0, 0, 250000, false], [0, 0, 250000, false]])
  })
  it('carries on until it’s saved when a payday was too low or the move wasn’t made', () => {
    const document = tickAll(paid(household(), jan, 350000))
    expect(goes(870000, document, feb)).toMatchObject({ goalPence: 80000, goalAfter: 1 })
    expect(goes(870000, tickAll(paid(document, feb, 870000), feb), mar)).toMatchObject({ goalPence: 80000, goalAfter: 0 })
    expect(goes(870000, paid(household(), jan, 560000), feb)).toMatchObject({ goalPence: 80000, goalAfter: 2 })
  })
  it('says the same paydays are left once this one’s move is made', () => {
    expect(goes(560000, tickAll(paid(household(), jan, 560000)))).toMatchObject({ goalPence: 80000, goalAfter: 2 })
  })
  it('has no goal before its first payday, or without one', () => {
    expect(goes(560000, household({ ...rule, goal: { ...rule.goal!, from: feb } }))).toMatchObject({ goalPence: 0, restPence: 250000, goalMissed: false })
    expect(goes(560000, household({ restPotId: 'contractor' }))).toMatchObject({ goalPence: 0, restPence: 250000, goalMissed: false })
  })
})

describe('the moves for it', () => {
  it('has none until an amount is confirmed, for nobody else, and none for exactly the set amount', () => {
    expect(steps(household())).toEqual([])
    expect(steps(confirmPay(household(), jan, 'ada', at))).toEqual([])
    expect(extraSteps(paid(household(), jan, 560000), jan, 'ben', today)).toEqual([])
    expect(steps(paid(household(), jan, 310000))).toEqual([])
  })
  it('is one send to the pots’ bank, then a move for each pot', () => {
    expect(steps(paid(household(), jan, 560000))).toEqual([
      { key: SEND, kind: 'send', back: false, accountId: 'monzo', amountPence: 250000, recordPence: 250000 },
      { key: GOAL, kind: 'move', back: false, accountId: 'monzo', potId: 'course', amountPence: 80000, recordPence: 80000 },
      { key: REST, kind: 'move', back: false, accountId: 'monzo', potId: 'contractor', amountPence: 170000, recordPence: 170000 },
    ])
  })
  it('has no send when the pay lands where the pots are', () => {
    const document = household()
    document.budget.incomeSources[0]!.landsInAccountId = 'monzo'
    expect(open(paid(document, jan, 560000))).toEqual([[GOAL, 80000], [REST, 170000]])
  })
  it('sends to each bank when the pots are in two', () => {
    const document = household()
    document.budget.accounts.push({ id: 'saver', name: 'Saver', ownerPersonIds: ['ada'] })
    document.budget.pots[1]!.accountId = 'saver'
    expect(open(paid(document, jan, 560000))).toEqual([['ada:fund:extra:out:saver', 80000], [SEND, 170000], [GOAL, 80000], [REST, 170000]])
  })
  it('takes a top-up out of the pot first, then sends it to where the pay lands', () => {
    expect(steps(paid(household(), jan, 275000))).toMatchObject([{ key: BACK, back: true, potId: 'contractor', amountPence: 35000 }, { key: RETURN, kind: 'send', back: true, accountId: 'monzo', amountPence: 35000 }])
  })
  it('is finished once each is ticked, keeping what each was', () => {
    const document = tickAll(paid(household(), jan, 560000))
    expect(open(document)).toEqual([])
    expect(steps(document).map(step => [step.key, step.done?.amountPence])).toEqual([[SEND, 250000], [GOAL, 80000], [REST, 170000]])
    expect(decodeBudgetDocument(JSON.parse(JSON.stringify(document)))).toEqual(document)
  })
  it('caps a top-up by what the pot held before it, so ticking it doesn’t change it', () => {
    const document = tickAll(paid(checkPotBalance(household(), 'contractor', 20000, new Date('2026-12-20T09:00:00Z')), jan, 275000))
    expect(potBalance(document, 'contractor', today).balancePence).toBe(0)
    expect(open(document)).toEqual([])
    expect(whereItGoes(document, jan, 'ada', 275000, today)).toMatchObject({ topUpPence: 20000, shortPence: 15000 })
  })
})

describe('correcting the amount after some moves are made', () => {
  const made = () => tickAll(paid(household(), jan, 560000))
  it('asks only for the difference when more came in', () => {
    const document = paid(made(), jan, 600000)
    expect(open(document)).toEqual([[SEND, 40000], [REST, 40000]])
    expect(steps(document).find(step => step.key === REST)).toMatchObject({ sentPence: 170000, recordPence: 210000 })
    expect(open(tickAll(document))).toEqual([])
  })
  it('brings back what wasn’t there when less came in, and never undoes the goal', () => {
    const document = paid(made(), jan, 500000)
    expect(open(document)).toEqual([[BACK, 60000], [RETURN, 60000]])
    const fixed = tickAll(document)
    expect(open(fixed)).toEqual([])
    // Back to the first amount: what came back goes out again.
    expect(open(paid(fixed, jan, 560000))).toEqual([[SEND, 60000], [REST, 60000]])
    expect(open(tickAll(paid(fixed, jan, 560000)))).toEqual([])
  })
  it('makes up a goal already saved from the pot for the rest', () => {
    const document = paid(tick(tick(paid(household(), jan, 560000), SEND), GOAL), jan, 330000)
    expect(whereItGoes(document, jan, 'ada', 330000, today)).toMatchObject({ goalPence: 80000, topUpPence: 60000 })
    expect(open(document)).toEqual([[BACK, 60000], [RETURN, 230000]])
  })
  it('saves more to a goal that was cut short', () => {
    const document = paid(tickAll(paid(household(), jan, 350000)), jan, 560000)
    expect(open(document)).toEqual([[SEND, 210000], [GOAL, 40000], [REST, 170000]])
  })
  it('keeps what’s ticked, and asks for nothing, when the amount is undone', () => {
    const document = undoConfirmPay(made(), jan, 'ada')
    expect(open(document)).toEqual([])
    expect(steps(document)).toHaveLength(3)
    expect(open(paid(document, jan, 560000))).toEqual([])
  })
  it('asks for a move again once its tick is undone', () => {
    expect(open(setStepTick(made(), jan, GOAL, null))).toEqual([[GOAL, 80000]])
  })
})

describe('what the extra never changes', () => {
  const figures = (document: BudgetDocument) => ({ split: paydaySteps(monthPaydayPlans(document, jan).plans), fit: planFit(document, jan) })
  it('leaves the split, everyone’s moves and what’s spare the same, whatever comes in', () => {
    const before = figures(household(null))
    for (const pence of [0, 275000, 310000, 560000, 870000]) {
      const document = paid(household(), jan, pence)
      expect(figures(document)).toEqual(before)
      expect(figures(tickAll(document))).toEqual(before)
    }
  })
  it('counts the moves in the pots’ own balances', () => {
    const checked = checkPotBalance(household(), 'contractor', 100000, new Date('2026-12-20T09:00:00Z'))
    expect(potBalance(tickAll(paid(checked, jan, 560000)), 'contractor', today).balancePence).toBe(270000)
    expect(potBalance(tickAll(paid(checked, jan, 275000)), 'contractor', today).balancePence).toBe(65000)
  })
})

describe('pots only the extra goes into', () => {
  it('are those a live-on amount names and nothing else uses', () => {
    expect([...onlyExtraPots(household())].sort()).toEqual(['contractor', 'course'])
    expect([...onlyExtraPots(tickAll(paid(household(), jan, 560000)))].sort()).toEqual(['contractor', 'course'])
    expect(onlyExtraPots(household(null)).size).toBe(0)
  })
  it('leaves out one the plan also uses', () => {
    const document = household()
    setMonth(document.budget, '2026-12', [{ id: 'saving', name: 'Saving', categoryId: 'home', entryAmountPence: 1000, amountPence: 1000, frequency: 'monthly', funding: 'single', singleFunderId: 'ada', destination: { kind: 'pot', potId: 'contractor' } }])
    expect([...onlyExtraPots(document)]).toEqual(['course'])
  })
  it('stay out of view once the goal is met or the setting is off', () => {
    const document = household()
    document.budget = setLiveOn(document.budget, mar, 'ada', null)
    expect(onlyExtraPots(document).size).toBe(2)
  })
})

describe('saving it', () => {
  const reload = (document: unknown) => decodeBudgetDocument(JSON.parse(JSON.stringify(document)))
  it('keeps the goal, in this format and the one before', () => {
    const document = household()
    expect(resolveIncomePolicy(reload(document)!.budget, 'ada', jan)).toMatchObject({ mode: 'live-on', goal: rule.goal })
    expect(reload(document)).toEqual(document)
    expect(reload(exportV3Document(document))).toEqual(document)
  })
  it('loads a budget without one unchanged', () => {
    const document = household(null)
    document.budget.incomePolicies = [{ personId: 'ada', base: { mode: 'all-income', liveOnPence: 0 }, changes: { [jan]: { mode: 'live-on', liveOnPence: 5000, surplusDestination: { kind: 'account', accountId: 'pay' } } } }]
    expect(reload(document)).toEqual(document)
  })
  it.each([['a missing pot', { potId: 'gone' }], ['a part pence', { leftPence: 1.5 }], ['nothing each payday', { eachPence: 0 }], ['a bad month', { from: 'January' }]])('drops a goal with %s and keeps the rest of the budget', (_, bad) => {
    const document = household()
    const policy = document.budget.incomePolicies[0]!
    policy.changes[jan] = { ...policy.changes[jan]!, goal: { ...rule.goal!, ...bad } }
    expect(reload(document)).toEqual(household({ restPotId: 'contractor' }))
  })
  it('counts the goal’s pot, and the moves into and out of both, before a pot can go', () => {
    expect(potReferences(household(), 'course')).toMatchObject({ planItems: 1, ticks: 0 })
    expect(removePot(household(), 'course').removed).toBe(false)
    const document = paid(tickAll(paid(household(), jan, 560000)), jan, 500000)
    expect(potReferences(document, 'course').ticks).toBe(1)
    expect(potReferences(tickAll(document), 'contractor').ticks).toBe(2)
  })
})
