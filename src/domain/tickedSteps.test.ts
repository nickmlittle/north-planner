import { describe, expect, it } from 'vitest'
import { bankMove, without } from '../test/bank'
import { baselineDocument } from '../test/baseline'
import { bankData, paidIn, withBank } from '../test/linkedHousehold'
import { liveOnExample } from '../test/liveOnExample'
import { editEveryMonth } from '../test/months'
import type { BankMove } from './accountData'
import { movedApart, movedByStep } from './bankMakes'
import { nameMoves } from './bankMoveNames'
import { keepBankRecords, withoutBank } from './bankRecords'
import { decodeBudgetDocument, type BudgetDocument } from './budgetDocument'
import { confirmCame, extraSteps, restoreExtra, tickExtra } from './liveOn'
import { stepOpen } from './paydayFlow'
import { paydayMonth } from './sectionsModel'
import { tickLinked, undoSteps } from './transfersRun'
import { restoreStepTick, setStepTick, tickedOnLinked } from './transferTicks'

const at = (day: string, time: string) => `${day}T${time}:00.000Z`

describe('a joint move into a linked pot, ticked by hand', () => {
  const DAY = '2026-11-30', MONTH = '2026-12', KEY = 'household:move:bills', PENCE = 96558
  const base = paidIn(baselineDocument())
  const ticked = tickedOnLinked(setStepTick(base, MONTH, KEY, PENCE, new Date(at(DAY, '09:10')), 'ada'), MONTH, [KEY])
  /** The plan asks Bills for this much more. */
  const raised = (saved: BudgetDocument, pence: number) => {
    const next = structuredClone(saved)
    editEveryMonth(next.budget, items => { let done = false; return items.map(item => done || item.destination.kind !== 'pot' || item.destination.potId !== 'bills' || item.frequency !== 'monthly' ? item : (done = true, { ...item, entryAmountPence: item.entryAmountPence + pence, amountPence: item.amountPence + pence })) })
    return next
  }
  const move = (id: string, pence: number, time: string, more: Partial<BankMove> = {}) => bankMove(id, 'bills', pence, at(DAY, time), more)
  const read = (saved: BudgetDocument, moves: BankMove[]) => withBank(saved, bankData(moves, { at: at(DAY, '20:00') }), DAY)
  const stepIn = (document: BudgetDocument) => paydayMonth(document, MONTH, DAY).joint.steps.find(step => step.id === KEY)!
  /** What's left to move, by the row. */
  const left = (saved: BudgetDocument, moves: BankMove[] = []) => { const step = stepIn(read(saved, moves)); return stepOpen(step) ? step.amount - (step.changedFrom ?? 0) : 0 }

  it('asks only for the rest once the plan rises, and for nothing once that’s moved', () => {
    expect(left(ticked)).toBe(0)
    expect(left(raised(ticked, 5000))).toBe(5000)
    expect(left(raised(ticked, 5000), [move('rest', 5000, '09:20')])).toBe(0)
  })
  it.each([
    ['before the tick', [move('own', PENCE, '09:05')]],
    ['after it', [move('own', PENCE, '09:15')]],
    ['in parts, either side of it', [move('one', 50000, '09:05'), move('two', PENCE - 50000, '09:15')]],
  ])('counts the ticked money once when the bank shows it %s', (_, moves) => {
    expect(left(ticked, moves)).toBe(0)
    expect(left(raised(ticked, 5000), moves)).toBe(5000)
    expect(left(raised(ticked, 5000), [...moves, move('rest', 5000, '09:30')])).toBe(0)
  })
  it('asks only for what the plan has added when a move was left at less', () => {
    const part = [move('part', 60000, '09:05')], shown = stepIn(read(base, part))
    const { document } = tickLinked(read(base, part), MONTH, [shown], new Date(at(DAY, '09:10')), 'ada'), saved = withoutBank(base, document)
    expect(left(saved, part)).toBe(0)
    expect(left(raised(saved, 5000), part)).toBe(5000)
  })
  it('stays a person’s tick, saved as it was made', () => {
    const saved = raised(ticked, 5000), seen = read(saved, [move('rest', 5000, '09:20')])
    expect(stepIn(seen).ticked).toEqual({ onLinked: true, by: 'ada', at: at(DAY, '09:10') })
    expect(withoutBank(saved, seen)).toEqual(saved)
    expect(withoutBank(saved, setStepTick(seen, MONTH, KEY, null)).ticks).toBeUndefined()
    expect(decodeBudgetDocument(JSON.parse(JSON.stringify(ticked)))).toEqual(ticked)
  })
  it('says what had moved when it was left, and not what has moved since', () => {
    const apart = (moves: BankMove[], saved = ticked) => { const seen = read(saved, moves), data = bankData(moves, { at: at(DAY, '20:00') }); return movedApart(seen, stepIn(seen), movedByStep(nameMoves(saved, data), MONTH))?.pence }
    expect(apart([move('part', 60000, '09:05')])).toBe(60000)
    // With the tick's own money, that's all the plan asks, or more than it.
    expect(apart([move('more', 5000, '09:20')], raised(ticked, 5000))).toBeUndefined()
    expect(apart([move('more', 5000, '09:20')])).toBe(PENCE + 5000)
  })
  it('is kept with what was added to it once its pot is unlinked', () => {
    const saved = raised(ticked, 5000), data = bankData([move('rest', 5000, '09:20')], { at: at(DAY, '20:00') })
    const kept = keepBankRecords(saved, data, without(data, ['bills']), 'ben', new Date(at(DAY, '21:00')))!
    expect(kept.ticks![MONTH]![KEY]).toEqual({ amountPence: PENCE + 5000, at: at(DAY, '09:10'), by: 'ben', onLinked: true })
  })
  it('goes back to the first tick when a second is undone', () => {
    const saved = raised(raised(ticked, 5000), 2000), seen = read(saved, [move('rest', 5000, '09:20')]), now = new Date(at(DAY, '10:00'))
    const again = tickLinked(seen, MONTH, [stepIn(seen)], now, 'ada')
    expect(again.ticked).toEqual([KEY])
    expect(withoutBank(saved, undoSteps(again.document, MONTH, [KEY], now.toISOString(), again.before))).toEqual(saved)
    expect(withoutBank(saved, restoreStepTick(again.document, MONTH, KEY, again.before[KEY]))).toEqual(saved)
  })
  it('leaves a tick with no mark as it was: the bank’s total takes its place once the plan rises', () => {
    const old = setStepTick(base, MONTH, KEY, PENCE, new Date(at(DAY, '09:10')), 'ada')
    expect(left(old, [move('own', PENCE, '09:05')])).toBe(0)
    expect(left(raised(old, 5000), [move('rest', 5000, '09:20')])).toBe(PENCE)
  })
})

describe('a move for pay above or below a set amount, ticked by hand', () => {
  const DAY = '2026-12-23', MONTH = '2027-01', REST = 'ada:move:extra:rest:contractor', BACK = 'ada:move:extra:back:contractor'
  const paid = (pence: number, saved = liveOnExample()) => confirmCame(saved, MONTH, 'ada', new Date(at(DAY, '09:30')), 'ada', pence)
  const read = (saved: BudgetDocument, moves: BankMove[]) => withBank(saved, bankData(moves, { at: at(DAY, '20:00'), pots: ['course', 'contractor'], pence: 190000 }), DAY)
  const stepIn = (document: BudgetDocument, key: string) => extraSteps(document, MONTH, 'ada', DAY).find(step => step.key === key)
  const tick = (saved: BudgetDocument, key: string, time = '09:40') => tickedOnLinked(tickExtra(saved, MONTH, stepIn(saved, key)!, new Date(at(DAY, time)), 'ada'), MONTH, [key])
  const left = (saved: BudgetDocument, key: string, moves: BankMove[] = []) => stepIn(read(saved, moves), key)?.amountPence
  const move = (id: string, pence: number, time: string) => bankMove(id, 'contractor', pence, at(DAY, time))

  it('asks only for the rest once more pay is said, and for nothing once that’s moved', () => {
    const saved = tick(paid(560000), REST), more = paid(580000, saved)
    expect(left(saved, REST)).toBe(0)
    expect(left(more, REST)).toBe(20000)
    expect(left(more, REST, [move('rest', 20000, '10:00')])).toBe(0)
    expect(left(more, REST, [move('own', 170000, '09:35')])).toBe(20000)
    expect(left(more, REST, [move('own', 170000, '09:35'), move('rest', 20000, '10:00')])).toBe(0)
  })
  it('asks for the rest out of a pot that makes pay up, once less pay is said', () => {
    const saved = tick(paid(250000), BACK), less = paid(230000, saved)
    expect(left(saved, BACK)).toBe(0)
    expect(left(less, BACK, [move('own', -60000, '09:35')])).toBe(20000)
    expect(left(less, BACK, [move('own', -60000, '09:35'), move('rest', -20000, '10:00')])).toBe(0)
  })
  it('goes back to the first tick when a second is undone', () => {
    const saved = paid(590000, paid(580000, tick(paid(560000), REST))), seen = read(saved, [move('rest', 20000, '10:00')])
    const before = seen.ticks![MONTH]![REST], again = tickExtra(seen, MONTH, stepIn(seen, REST)!, new Date(at(DAY, '11:00')), 'ada')
    expect(withoutBank(saved, restoreExtra(again, MONTH, REST, before))).toEqual(saved)
  })
})
