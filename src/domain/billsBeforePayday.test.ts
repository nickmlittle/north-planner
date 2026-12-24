import { describe, expect, it } from 'vitest'
import { bankMove } from '../test/bank'
import { baselineDocument } from '../test/baseline'
import { bankData, withBank } from '../test/linkedHousehold'
import { editEveryMonth } from '../test/months'
import type { BudgetDocument } from './budgetDocument'
import { householdState } from './householdState'
import type { BillDay, BudgetItem } from './monthlyBudget'
import { monthPaydayPlans } from './monthStages'
import { checkPotBalance } from './potBalances'
import { potDetail } from './potDetail'
import { billsBeforePayday, nextPayLands } from './recurringBills'
import { paydaySteps, setStepTick } from './transferTicks'

/** January's money, once pay has landed and before the payday moves have put it in the pots that need it. */

const TODAY = '2026-12-24', JANUARY = '2027-01', MOVE = 96558
const bill = (from: BudgetItem, id: string, name: string, pence: number, day: BillDay): BudgetItem => {
  const { contributions: _, ...item } = from
  void _
  return { ...item, id, name, entryAmountPence: pence, amountPence: pence, funding: 'proportional', frequency: 'monthly', destination: { kind: 'pot', potId: 'bills' }, bill: { paidBy: 'direct-debit', day } }
}
/** £965.58 a month into Bills, all of it bills, `held` in the pot on the 24th. Ada was paid on the 23rd, for once, and Ben on the 24th. */
function paidNotMoved(held = 1000, more: (from: BudgetItem) => BudgetItem[] = () => []): BudgetDocument {
  const document = baselineDocument()
  editEveryMonth(document.budget, items => [...items.filter(item => !(item.destination.kind === 'pot' && item.destination.potId === 'bills')),
    bill(items[0]!, 'council', 'Council tax', 40000, 5), bill(items[0]!, 'power', 'Electricity', 30000, 18), bill(items[0]!, 'web', 'Broadband', 26558, 22), ...more(items[0]!)])
  document.payDates = { [JANUARY]: { ada: '2026-12-23', ben: TODAY } }
  document.card!.transactions = []
  return checkPotBalance(document, 'bills', held, new Date('2026-12-24T07:00:00Z'))
}
const late = (from: BudgetItem) => [bill(from, 'water', 'Water', 2000, 28)]
const step = (document: BudgetDocument) => paydaySteps(monthPaydayPlans(document, JANUARY).plans).find(row => row.potId === 'bills')
const moved = (document: BudgetDocument, pence = MOVE) => setStepTick(document, JANUARY, 'household:move:bills', pence, new Date('2026-12-24T12:00:00Z'))
/** What Home shows for Bills, and that its own page adds up to the same. */
function spare(document: BudgetDocument, today = TODAY): number | undefined {
  const detail = potDetail(document, 'bills', today)!, shown = householdState(document, today, 'ada').pots.find(row => row.potId === 'bills')!.answer
  const signed = detail.state === 'short' ? -detail.pence : detail.pence
  expect(signed).toBe(shown.spare)
  expect(detail.sum.reduce((all, row) => all + row.pence, 0)).toBe(shown.spare)
  expect(detail.due.reduce((all, row) => all + row.pence, 0)).toBe(shown.billsDue)
  return shown.spare
}

describe('bills the payday move will pay for', () => {
  it('don’t make the pot short once pay has landed and before the move is made', () => {
    const document = paidNotMoved()
    expect(step(document)).toMatchObject({ key: 'household:move:bills', amountPence: MOVE })
    expect(nextPayLands(document, TODAY)! > '2027-01-22').toBe(true)
    expect(spare(document)).toBe(1000)
    expect(potDetail(document, 'bills', TODAY)).toMatchObject({ state: 'spare', due: [], deadline: undefined })
  })

  it('count once it’s made, as the money for them is there', () => {
    const document = moved(paidNotMoved())
    expect(billsBeforePayday(document, 'bills', TODAY).pence).toBe(MOVE)
    expect(spare(document)).toBe(1000)
    expect(potDetail(document, 'bills', TODAY)).toMatchObject({ state: 'covered' })
  })

  it('count once the bank shows it’s made', () => {
    const bank = (pence: number, moves = [] as ReturnType<typeof bankMove>[]) => withBank(paidNotMoved(), bankData(moves, { at: '2026-12-24T12:00:00.000Z', pence }), TODAY)
    expect(spare(bank(1000))).toBe(1000)
    const made = bank(1000 + MOVE, [bankMove('in', 'bills', MOVE, '2026-12-24T11:00:00.000Z')])
    expect(made.ticks![JANUARY]!['household:move:bills']).toMatchObject({ amountPence: MOVE })
    expect(billsBeforePayday(made, 'bills', TODAY).pence).toBe(MOVE)
    expect(spare(made)).toBe(1000)
  })

  it('leave this month’s own bills counting, so a pot that is short says so', () => {
    const document = paidNotMoved(1000, late)
    expect(spare(document)).toBe(-1000)
    expect(potDetail(document, 'bills', TODAY)).toMatchObject({ state: 'short', deadline: '2026-12-28', due: [{ name: 'Water' }] })
  })

  it('count again from the 1st when the move still isn’t made', () => {
    expect(spare(paidNotMoved(), '2026-12-31')).toBe(1000)
    expect(spare(paidNotMoved(), '2027-01-01')).toBe(1000 - MOVE)
    expect(potDetail(paidNotMoved(), 'bills', '2027-01-01')).toMatchObject({ state: 'short', deadline: '2027-01-05' })
  })

  it('count once part of the move is made, so the pot is short by the rest', () => {
    expect(spare(moved(paidNotMoved(), 50000))).toBe(1000 + 50000 - MOVE)
  })

  it('stay out while only one adult’s pay is in: the other’s is the next payday', () => {
    const document = { ...paidNotMoved(), payDates: { [JANUARY]: { ada: '2026-12-23', ben: '2026-12-29' } } }
    expect(billsBeforePayday(document, 'bills', TODAY)).toEqual({ pence: 0, payday: '2026-12-29', bills: [] })
  })

  it('still count when they leave before that month’s pay lands, as its move can’t pay for them', () => {
    const early = { ...paidNotMoved(), payDates: { [JANUARY]: { ada: '2026-12-23', ben: '2027-01-07' } } }
    expect(billsBeforePayday(early, 'bills', '2026-12-28')).toMatchObject({ pence: 40000, payday: '2027-01-07' })
    expect(spare(early, '2026-12-28')).toBe(1000 - 40000)
  })

  it('wait for both moves when two people each move their own part', () => {
    // A month ticked the old way, by person, keeps a move each.
    const one = setStepTick(paidNotMoved(), JANUARY, 'ada:move:bills', 50000, new Date('2026-12-24T12:00:00Z'))
    const mine = paydaySteps(monthPaydayPlans(one, JANUARY).plans).filter(row => row.potId === 'bills')
    expect(mine.map(row => row.key)).toEqual(['ada:move:bills', 'ben:move:bills'])
    expect(billsBeforePayday(one, 'bills', TODAY).pence).toBe(0)
    expect(billsBeforePayday(setStepTick(one, JANUARY, 'ben:move:bills', 46558, new Date('2026-12-24T12:00:00Z')), 'bills', TODAY).pence).toBe(MOVE)
  })

  it('count as before in a pot with no payday move, such as an account’s main balance', () => {
    const document = paidNotMoved()
    document.budget.pots.find(pot => pot.id === 'bills')!.main = true
    expect(step(document)).toBeUndefined()
    expect(billsBeforePayday(document, 'bills', TODAY).pence).toBe(MOVE)
  })

  it('change nothing before payday', () => {
    expect(billsBeforePayday(paidNotMoved(1000, late), 'bills', '2026-12-20')).toMatchObject({ pence: 26558, payday: '2026-12-23' })
  })
})
