import { describe, expect, it } from 'vitest'
import { bankMove, without } from '../test/bank'
import { baselineDocument } from '../test/baseline'
import { bankData, paidIn, withBank } from '../test/linkedHousehold'
import { editEveryMonth } from '../test/months'
import type { BankMove } from './accountData'
import { movedApart, movedByStep } from './bankMakes'
import { nameMoves } from './bankMoveNames'
import { keepBankRecords, withoutBank } from './bankRecords'
import { decodeBudgetDocument, type BudgetDocument } from './budgetDocument'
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
