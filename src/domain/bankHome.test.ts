import { describe, expect, it } from 'vitest'
import { bankMove } from '../test/bank'
import { baselineDocument } from '../test/baseline'
import { bankData, JOINT_POTS, paidIn, saidFor, withBank } from '../test/linkedHousehold'
import type { BudgetDocument } from './budgetDocument'
import { SETTLE_PAY_KEY, setSettleTick } from './cardStatements'
import { homeFocus } from './homeFocus'
import { homeSections } from './homeSections'
import { householdState, type TaskKind } from './householdState'
import { monthPaydayPlans } from './monthStages'
import { paydaySteps, setStepTick } from './transferTicks'

const PAYDAY = '2026-11-30', MID = '2026-12-15', LATE = '2026-12-21', OLD = { stalePots: new Set([...JOINT_POTS, 'ada-spend']) }
const readAt = (today: string) => ({ at: `${today}T09:12:00.000Z` })
const taskOf = (document: BudgetDocument, today: string, kind: TaskKind, options = {}) => householdState(document, today, 'ada', options).tasks.find(row => row.kind === kind)

/** Every December payday step ticked but these. */
function sentAllBut(open: string[], document = paidIn()): BudgetDocument {
  return paydaySteps(monthPaydayPlans(document, '2026-12').plans).filter(step => !open.includes(step.key))
    .reduce((next, step) => setStepTick(next, '2026-12', step.key, step.amountPence, new Date('2026-11-30T08:00:00.000Z')), document)
}
const JOINT = ['bills', 'groceries', 'holidays'].map(id => `household:move:${id}`)

describe('payday on Home with linked pots', () => {
  const moves = [['bills', 96558], ['groceries', 32547], ['holidays', 158636]].map(([potId, pence], index) => bankMove(`p${index}`, potId as string, pence as number, `2026-11-30T09:3${index}:00.000Z`))

  it('has nothing left to do once the bank shows every move', () => {
    const document = sentAllBut(JOINT)
    expect(taskOf(withBank(document, bankData([], readAt(PAYDAY)), PAYDAY), PAYDAY, 'joint-moves')).toMatchObject({ meta: '3 moves · £2,877.41' })
    const done = withBank(document, bankData(moves, readAt(PAYDAY)), PAYDAY), state = householdState(done, PAYDAY, 'ada')
    expect(state.tasks.some(row => row.kind === 'joint-moves' || row.kind === 'send')).toBe(false)
    expect(state.month).toBe('2026-12')
  })

  it('keeps a step the bank hasn’t shown until it does', () => {
    const document = sentAllBut(JOINT)
    expect(taskOf(withBank(document, bankData(moves.slice(1), readAt(PAYDAY)), PAYDAY), PAYDAY, 'joint-moves')?.moves).toMatchObject({ count: 1, pence: 96558 })
    const less = withBank(saidFor(JOINT[0]!, ['p0'], document), bankData([bankMove('p0', 'bills', 95558, '2026-11-30T09:30:00.000Z'), ...moves.slice(1)], readAt(PAYDAY)), PAYDAY)
    expect(taskOf(less, PAYDAY, 'joint-moves')?.moves).toMatchObject({ count: 1, pence: 1000 })
  })

  it('asks for none of the bank’s moves while it can’t be reached, only the others', () => {
    const emergency = 'household:move:emergency', document = withBank(sentAllBut([...JOINT, emergency]), bankData([], readAt(PAYDAY)), PAYDAY)
    expect(taskOf(document, PAYDAY, 'joint-moves')?.moves?.count).toBe(4)
    expect(taskOf(document, PAYDAY, 'joint-moves', OLD)?.moves).toMatchObject({ count: 1, pence: 148923 })
    expect(taskOf(withBank(sentAllBut(JOINT), bankData([], readAt(PAYDAY)), PAYDAY), PAYDAY, 'joint-moves', OLD)).toBeUndefined()
  })

  it('never says your moves are done when one is only hidden', () => {
    const own = 'ada:move:ada-spend', document = withBank(sentAllBut([own, ...JOINT]), bankData([], { ...readAt(PAYDAY), pots: [...JOINT_POTS, 'ada-spend'] }), PAYDAY)
    const lead = (options = {}) => homeFocus(householdState(document, PAYDAY, 'ada', options), document, PAYDAY, 'ada').lead
    expect(lead()).toMatchObject({ kind: 'moves', left: { count: 1, pence: 113542 } })
    expect(lead(OLD).kind).not.toBe('moves')
    expect(taskOf(document, PAYDAY, 'send', OLD)).toBeUndefined()
  })
})

describe('the card on Home with its pot linked', () => {
  const document = withBank(baselineDocument(), bankData([], readAt(MID)), MID)

  it('asks for no money while the bank can’t be reached, and says to check the bill', () => {
    expect(taskOf(document, MID, 'card-loop')?.meta).toContain('£140.59 so far')
    expect(taskOf(document, MID, 'card-loop', OLD)?.meta).toBe('Then move them into the Amex pot')
    expect(taskOf(document, MID, 'pay-bill')).toMatchObject({ meta: '£140.59 to move first · due 19 December' })
    expect(taskOf(document, MID, 'pay-bill')).not.toHaveProperty('note')
    expect(taskOf(document, MID, 'pay-bill', OLD)).toMatchObject({ note: 'Can’t check Made-up bank. Check the bill isn’t already paid.' })
    expect(taskOf(document, MID, 'pay-bill', OLD)?.meta).not.toContain('to move first')
    expect(taskOf(document, MID, 'pay-bill', { ...OLD, checkingBank: true })).toMatchObject({ note: 'Checking Made-up bank…' })
  })

  it('gives no amount to move first while only a pot it comes from can’t be checked', () => {
    const meta = taskOf(document, MID, 'pay-bill', { stalePots: new Set(['groceries']) })?.meta
    expect(meta).toBe('Money may still need moving first · due 19 December')
    // One that nothing is to move from changes nothing.
    expect(taskOf(document, MID, 'pay-bill', { stalePots: new Set(['holidays']) })?.meta).toContain('to move first')
  })

  it('has no Move task or gap to put right while the bank can’t be reached', () => {
    const sorted = baselineDocument()
    sorted.card!.transactions = sorted.card!.transactions.filter(row => row.sort)
    const linked = withBank(sorted, bankData([], { ...readAt(MID), pence: 100 }), MID)
    expect(taskOf(linked, MID, 'card-loop')?.title).toBe('Move £140.59 into the Amex pot')
    expect(taskOf(linked, MID, 'card-loop', OLD)).toBeUndefined()
    const gap = withBank(sorted, bankData([], { ...readAt(MID), pence: 900000 }), MID)
    expect(taskOf(gap, MID, 'amex-gap')).toBeDefined()
    expect(taskOf(gap, MID, 'amex-gap', OLD)).toBeUndefined()
  })

  it('says when the bank doesn’t show an overdue bill paid, and stops once it’s paid another way', () => {
    const late = withBank(baselineDocument(), bankData([], readAt(LATE)), LATE), bill = taskOf(late, LATE, 'pay-bill')!
    expect(bill).toMatchObject({ note: 'Made-up bank doesn’t show this payment.' })
    expect(bill.meta).toContain('was due 19 December')
    expect(taskOf(baselineDocument(), LATE, 'pay-bill')).not.toHaveProperty('note')
    const paid = withBank(setSettleTick(baselineDocument(), 'amex:2026-11-24', SETTLE_PAY_KEY, 64962, new Date(`${LATE}T10:00:00.000Z`), 'ada'), bankData([], readAt(LATE)), LATE)
    expect(taskOf(paid, LATE, 'pay-bill')).toBeUndefined()
  })

  it('leaves out what an adult owes from a linked pot', () => {
    const own = withBank(baselineDocument(), bankData([], { ...readAt(MID), pots: ['amex-pot', 'ben-spend'] }), MID)
    const owed = (options = {}) => { const state = householdState(own, MID, 'ben', options); return homeSections(state, own, homeFocus(state, own, MID, 'ben'), MID, 'ben').find(row => row.side === 'ben')?.owes?.sendPence }
    expect([owed(), owed({ stalePots: new Set(['amex-pot']) })]).toEqual([5820, 0])
  })
})
