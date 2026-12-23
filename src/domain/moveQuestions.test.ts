import { describe, expect, it } from 'vitest'
import { bankMove, bankPair } from '../test/bank'
import { baselineDocument } from '../test/baseline'
import { bankData, withBank } from '../test/linkedHousehold'
import type { BankMove } from './accountData'
import { answerMove } from './bankMoveAnswers'
import type { BudgetDocument } from './budgetDocument'
import { answerChoices, learnedMoves, movesToExplain, notSpentOutside } from './moveQuestions'
import { householdState } from './householdState'
import { potDetail } from './potDetail'

const TODAY = '2026-12-16', READ = '2026-12-16T17:12:00.000Z'
const day = (date: number, hour = 10) => `2026-12-${String(date).padStart(2, '0')}T${hour}:00:00.000Z`
const out = (id: string, pence = -3000, at = day(15), more: Partial<BankMove> = {}) => bankMove(id, 'groceries', pence, at, more)
const answered = (document: BudgetDocument, key: string, kind: 'spent' | 'other') => answerMove(document, { provider: 'made-up', key }, { kind })
const read = (moves: BankMove[]) => bankData(moves, { at: READ })

describe('movesToExplain', () => {
  it('asks each adult about the joint pots’ moves, and about nobody else’s own', () => {
    const data = bankData([out('a'), bankMove('b', 'ben-spend', -2500, day(14))], { at: READ, pots: ['groceries', 'ben-spend'] })
    const keys = (viewer: string) => movesToExplain(baselineDocument(), data, TODAY, viewer).map(move => move.key)
    expect(keys('ada')).toEqual(['a'])
    expect(keys('ben')).toEqual(['b', 'a'])
    expect(keys('both')).toEqual(['b', 'a'])
  })

  it('leaves out what the bank says is a bill, a round-up or the salary sorter', () => {
    const labels = (['bill', 'round-up', 'salary-sorter'] as const).map((label, index) => out(label, 1234 + index, day(14), { label }))
    expect(movesToExplain(baselineDocument(), read([...labels, out('a')]), TODAY, 'ada').map(move => move.key)).toEqual(['a'])
  })

  it('asks about a bill out of the card’s pot for any amount but its bill’s, with that bill offered first', () => {
    const document = baselineDocument(), data = bankData([bankMove('paid', 'amex-pot', -1234, day(14), { label: 'bill' }), out('gas', -1235, day(14), { label: 'bill' })], { at: READ, pots: ['amex-pot', 'groceries'] })
    const moves = movesToExplain(document, data, TODAY, 'ben')
    expect(moves.map(move => move.key)).toEqual(['paid'])
    expect(answerChoices(moves[0]!, withBank(document, data, TODAY), data, TODAY)[0]).toMatchObject({ kind: 'answer', answer: { kind: 'planned', statementKey: expect.any(String) } })
  })
})

describe('answerChoices', () => {
  it('has one answer for another pot, with every pot that fits behind it', () => {
    const document = baselineDocument(), data = read([out('a'), bankMove('b', 'holidays', 3000, day(15, 11)), bankMove('c', 'bills', 3000, day(15, 12))])
    const move = movesToExplain(document, data, TODAY, 'ada')[0]!
    const choices = answerChoices(move, withBank(document, data, TODAY), data, TODAY)
    expect(choices.map(choice => choice.kind)).toEqual(['answer', 'pots', 'answer', 'answer', 'answer'])
    expect(choices[1]).toMatchObject({ kind: 'pots', pots: [{ potId: 'holidays', at: day(15, 11), pence: 3000 }, { potId: 'bills', at: day(15, 12), pence: 3000 }] })
    expect(choices.at(-1)).toEqual({ kind: 'answer', answer: { kind: 'other' } })
  })
})

describe('learnedMoves', () => {
  it('are the pot’s own this month that took the last two’s answer, and none once undone', () => {
    const data = read([out('a', -3000, day(3)), out('b', -3000, day(8)), out('c')])
    const document = answered(answered(baselineDocument(), 'a', 'spent'), 'b', 'spent')
    expect(learnedMoves(document, data, 'groceries', '2026-12').map(move => move.key)).toEqual(['c'])
    expect(learnedMoves(document, data, 'holidays', '2026-12')).toEqual([])
    expect(learnedMoves(document, data, 'groceries', '2026-11')).toEqual([])
    const undone = answerMove(document, { provider: 'made-up', key: 'c' }, { kind: 'ask' })
    expect(learnedMoves(undone, data, 'groceries', '2026-12')).toEqual([])
    expect(movesToExplain(undone, data, TODAY, 'ada').map(move => move.key)).toEqual(['c'])
  })
})

describe('notSpentOutside', () => {
  it('turns the pot’s spent answers since payday into something else, and no pot’s balance changes', () => {
    const data = read([out('a', -3000, day(14)), out('b', -1000), bankMove('c', 'holidays', -500, day(15))])
    const document = answered(answered(answered(baselineDocument(), 'a', 'spent'), 'b', 'spent'), 'c', 'spent')
    const next = notSpentOutside(document, data, 'groceries', TODAY)
    expect(next.bankMoveAnswers).toEqual({ 'made-up:a': { kind: 'other' }, 'made-up:b': { kind: 'other' }, 'made-up:c': { kind: 'spent' } })
    const pots = (from: BudgetDocument) => householdState(withBank(from, data, TODAY), TODAY, 'ada').pots.find(pot => pot.potId === 'groceries')!
    expect(pots(document).outsidePence).toBe(4000)
    expect(pots(next).outsidePence).toBeUndefined()
    expect(pots(next).monzo).toEqual(pots(document).monzo)
    expect(potDetail(withBank(next, data, TODAY), 'groceries', TODAY, '2026-12')).toBeTruthy()
  })
  it('changes nothing with none', () => {
    const document = baselineDocument()
    expect(notSpentOutside(document, read(bankPair('p', 'groceries', 'holidays', 100, day(15))), 'groceries', TODAY)).toBe(document)
  })
})
