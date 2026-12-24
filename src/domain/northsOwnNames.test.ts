import { expect, it } from 'vitest'
import { bankMove } from '../test/bank'
import { baselineDocument, baselineWithMainPot } from '../test/baseline'
import { bankData } from '../test/linkedHousehold'
import type { BankMove } from './accountData'
import { nameMoves } from './bankMoveNames'
import { applyBank } from './bankRecords'
import { movesToExplain } from './moveQuestions'
import { statementTransactions } from './cardStatements'

const at = (day: string, time = '09:00') => `2026-12-${day}T${time}:00.000Z`, TODAY = '2026-12-09'
const names = (moves: BankMove[], document = baselineDocument()) => nameMoves(document, bankData(moves)).map(move => [move.key, move.name, move.otherPotId])
const asked = (moves: BankMove[], document = baselineDocument()) => { const data = bankData(moves); return movesToExplain(applyBank(document, data, TODAY), data, TODAY, 'both').map(move => move.key) }

it('never asks what North took out for another pot, from either end', () => {
  const byHand = [bankMove('a', 'groceries', -3000, at('01')), bankMove('b', 'amex-pot', -2100, at('02'))]
  expect(asked(byHand)).toEqual(['a', 'b'])
  expect(asked(byHand.map(move => ({ ...move, northHalf: true })))).toEqual([])
})

it('joins one that someone finished by hand within the day', () => {
  expect(names([bankMove('a', 'groceries', -3000, at('01'), { northHalf: true }), bankMove('b', 'amex-pot', 3000, at('01', '10:00'))])).toEqual([['b', 'set-aside', 'amex-pot']])
})

it('knows North’s moves with the main balance were for the Amex pot, either way', () => {
  const document = baselineWithMainPot()
  expect(names([bankMove('a', 'amex-pot', 3000, at('01'), { byNorth: true }), bankMove('b', 'amex-pot', -1000, at('02'), { byNorth: true })], document)).toEqual([['a', 'set-aside', undefined], ['b', 'set-aside', undefined]])
  // Not the other side of someone's own move out of a pot.
  expect(names([bankMove('a', 'holidays', -3000, at('01')), bankMove('b', 'amex-pot', 3000, at('01', '10:00'), { byNorth: true })], document)).toEqual([['a', undefined, undefined], ['b', 'set-aside', undefined]])
})

it('never takes North’s money back for the card’s payment', () => {
  const document = baselineDocument(), bill = statementTransactions(document.card!, 'amex:2026-11-24').reduce((sum, row) => row.kind === 'payment' ? sum : sum + row.amountPence, 0), out = bankMove('a', 'amex-pot', -bill, at('08'))
  expect(names([out])).toEqual([['a', 'pay-card', undefined]])
  expect(names([{ ...out, byNorth: true }])).toEqual([['a', 'set-aside', undefined]])
  expect(names([{ ...out, northHalf: true }])).toEqual([['a', undefined, undefined]])
})
