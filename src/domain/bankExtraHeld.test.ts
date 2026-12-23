import { describe, expect, it } from 'vitest'
import { bankMove, bankPair } from '../test/bank'
import { baselineDocument } from '../test/baseline'
import { bankData } from '../test/linkedHousehold'
import type { AccountData, BankMove } from './accountData'
import { answerMove, type MoveAnswer } from './bankMoveAnswers'
import { nameMoves } from './bankMoveNames'
import { applyBank, keepBankRecords, withoutBank } from './bankRecords'
import type { BudgetDocument } from './budgetDocument'
import { homeFocus } from './homeFocus'
import { householdState } from './householdState'
import { movesToExplain } from './moveQuestions'
import { potChecks } from './potChecks'
import { setAsideCheck } from './setAsideCheck'

const TODAY = '2026-12-15', at = (day: number, time = '08:00') => `2026-12-${String(day).padStart(2, '0')}T${time}:00.000Z`
/** £50.00 from a pot nobody linked, in the Amex pot. */
const gift = bankMove('gift', 'amex-pot', 5000, at(13), { pairId: 'gift' })
const POTS = ['bills', 'groceries', 'holidays', 'amex-pot']
const say = (key: string, answer: MoveAnswer, document = baselineDocument()) => answerMove(document, { provider: 'made-up', key }, answer)
/** The Amex pot holds `over` more than its records say, before anything here is known of its moves. */
function bank(moves: BankMove[], over: number, readAt = at(15, '09:00')): AccountData {
  const data = bankData(moves, { at: readAt, pots: POTS }), base = applyBank(baselineDocument(), { ...data, moves: [] }, TODAY), should = setAsideCheck(base, 'amex', TODAY)!.shouldHoldPence
  return { ...data, readings: data.readings.map(row => row.sourceId === 'source-amex-pot' ? { ...row, pence: should + over } : row) }
}
/** As Home and Check pots have it: Home's row for the pot, what Check pots says of it, and whether there's a move to explain. */
function shown(document: BudgetDocument, data: AccountData, viewer = 'ada') {
  const applied = applyBank(document, data, TODAY), explain = movesToExplain(applied, data, TODAY, viewer), state = householdState(applied, TODAY, viewer, { explain })
  return {
    gap: state.tasks.find(task => task.kind === 'amex-gap')?.title, row: potChecks(applied, state.pots, TODAY).accounts.flatMap(account => account.rows).find(row => row.kind === 'amex')!.bank!.gapPence,
    explain: state.tasks.some(task => task.kind === 'explain'), upToDate: state.status.upToDate, lead: homeFocus(state, applied, TODAY, viewer).lead.kind,
  }
}
/** Beyond what the bill still to pay could take from it. */
const OVER = 5000 + 300000

describe('extra money in the Amex pot', () => {
  it('isn’t to be moved out while money into the pot is still to explain, and is once it has been', () => {
    const data = bank([gift], OVER)
    expect(shown(baselineDocument(), bank([], OVER))).toMatchObject({ gap: expect.stringMatching(/^Move £.* extra out of the Amex pot$/), row: expect.any(Number) })
    for (const viewer of ['ada', 'ben']) {
      const waiting = shown(baselineDocument(), data, viewer)
      expect(waiting).toMatchObject({ explain: true, upToDate: false })
      expect([waiting.gap, waiting.row]).toEqual([undefined, undefined])
      expect(waiting.lead).not.toBe('quiet')
    }
    for (const answer of [{ kind: 'untracked-pot' }, { kind: 'other' }] as const) expect(shown(say('gift', answer), data)).toMatchObject({ gap: expect.stringMatching(/extra out/), row: expect.any(Number), explain: false })
    // Asked about again, it waits again.
    expect(shown(say('gift', { kind: 'ask' }), data).gap).toBeUndefined()
  })

  it('waits for money out of the pot too', () => {
    const data = bank([bankMove('out', 'amex-pot', -1200, at(13))], OVER)
    expect(shown(baselineDocument(), data)).toMatchObject({ explain: true, gap: undefined })
    expect(shown(say('out', { kind: 'extra-out' }), data)).toMatchObject({ explain: false, gap: expect.stringMatching(/extra out/) })
  })

  it('doesn’t wait for moves of other pots, one agreed when it was linked, or one nobody is asked about', () => {
    for (const move of [bankMove('cash', 'groceries', -3000, at(13)), { ...gift, accepted: true as const }, { ...gift, label: 'salary-sorter' as const }]) expect(shown(baselineDocument(), bank([move], OVER)).gap).toMatch(/extra out/)
  })

  it('has the question there from the start, though a move just made is left for the next reading', () => {
    const now = bankMove('gift', 'amex-pot', 5000, at(15, '08:58'), { pairId: 'gift' })
    expect(shown(baselineDocument(), bank([now], OVER))).toMatchObject({ gap: undefined, explain: true, upToDate: false })
    // With nothing withheld, it's left as before.
    expect(shown(baselineDocument(), bank([now], 0))).toMatchObject({ explain: false })
  })

  it('never hides a pot that’s short', () => {
    expect(shown(baselineDocument(), bank([gift], -2000))).toMatchObject({ gap: 'The Amex pot is £20.00 short', row: -2000, explain: true })
  })

  it('leaves nothing of itself in what’s saved', () => {
    const document = baselineDocument(), data = bank([gift, ...bankPair('p', 'bills', 'holidays', 700, at(12))], OVER), applied = applyBank(document, data, TODAY)
    expect(withoutBank(document, applied)).toStrictEqual(document)
    expect(nameMoves(applied, data)).toEqual(nameMoves(document, data))
    expect(JSON.stringify(keepBankRecords(document, data, { links: [], readings: [], moves: [] }, 'ada', new Date(at(15, '10:00'))))).not.toMatch(/movedAhead|bank:/)
  })
})
