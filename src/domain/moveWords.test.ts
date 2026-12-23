import { expect, it } from 'vitest'
import { bankMove, bankPair } from '../test/bank'
import { baselineDocument } from '../test/baseline'
import { bankData, withBank } from '../test/linkedHousehold'
import type { BankMove } from './accountData'
import { nameMoves } from './bankMoveNames'
import type { MoveAnswer } from './bankMoveAnswers'
import { householdState } from './householdState'
import { homeSections } from './homeSections'
import { homeFocus } from './homeFocus'
import { movesToExplain } from './moveQuestions'
import { answerWords, moveWords } from './moveWords'

const TODAY = '2026-12-16', AT = '2026-12-15T10:00:00.000Z', POTS = ['groceries', 'holidays', 'bills', 'amex-pot', 'ada-spend', 'ben-spend']
const read = (...moves: BankMove[]) => bankData(moves, { at: '2026-12-16T08:00:00.000Z', pots: POTS })
const words = (move: BankMove | BankMove[], viewer = 'ada') => {
  const document = baselineDocument(), named = nameMoves(document, read(...[move].flat()))[0]!
  const { what, where, date } = moveWords(document, named, viewer)
  return `${what} ${where} on ${date}`
}

it.each([
  [bankMove('a', 'groceries', -3000, AT), '£30.00 left Groceries for the joint account on 15 December'],
  [bankMove('a', 'groceries', 3000, AT), '£30.00 went into Groceries from the joint account on 15 December'],
  [bankMove('a', 'ada-spend', -2500, AT), '£25.00 left your Spending for Starling Ada on 15 December'],
  [bankMove('a', 'ben-spend', -2500, AT), '£25.00 left Ben’s Spending for Nationwide Ben on 15 December'],
  [bankMove('a', 'amex-pot', -2500, AT), '£25.00 left the Amex pot for the joint account on 15 December'],
  [bankMove('a', 'groceries', 3000, AT, { fromOtherAccount: true, sentBy: 'ben' }), '£30.00 went into Groceries from Ben’s own account on 15 December'],
  [bankMove('a', 'groceries', 3000, AT, { fromOtherAccount: true }), '£30.00 went into Groceries from another account on 15 December'],
  [bankMove('a', 'groceries', -3000, AT, { pairId: 'p' }), '£30.00 left Groceries for a pot that isn’t linked on 15 December'],
  [bankPair('p', 'groceries', 'holidays', 3000, AT), '£30.00 left Groceries for Holidays on 15 December'],
])('says where the money went', (move, text) => { expect(words(move)).toBe(text) })

const say = (pence: number, answer: MoveAnswer, potId = 'groceries') => {
  const document = baselineDocument(), data = read(bankMove('a', potId, pence, AT))
  return answerWords(withBank(document, data, TODAY), nameMoves(document, data)[0]!, answer, 'ada')
}
it('says what each answer means, with no word of a balance changing', () => {
  expect(say(-3000, { kind: 'spent' })).toEqual({ label: 'I spent it', note: 'Counts as spent outside the Amex', done: '£30.00 counted as spent outside the Amex.' })
  expect(say(-3000, { kind: 'outside' })).toMatchObject({ label: 'It went to an account North can’t see', note: 'No record is needed here' })
  expect(say(3000, { kind: 'outside' })).toMatchObject({ label: 'It came from an account North can’t see' })
  expect(say(-3000, { kind: 'from-carry-over' })).toMatchObject({ label: 'It came from what Groceries carried over', note: '£30.00 from earlier months' })
  expect(say(-3000, { kind: 'other' })).toMatchObject({ label: 'Something else', note: 'North follows Made-up bank’s balance' })
  expect(say(-3000, { kind: 'between-pots', otherPotId: 'holidays' })).toMatchObject({ label: 'Holidays', done: '£30.00 counted as moved from Groceries to Holidays.' })
  expect(say(3000, { kind: 'between-pots', otherPotId: 'holidays' })).toMatchObject({ done: '£30.00 counted as moved from Holidays to Groceries.' })
})
it('says money back out was a payday move taken back, still to make', () => {
  const document = baselineDocument(), answer: MoveAnswer = { kind: 'planned', month: '2026-12', stepKey: 'household:move:groceries' }
  const amount = -200, whole = answerWords(document, nameMoves(document, read(bankMove('out', 'groceries', amount, AT)))[0]!, answer, 'ada')
  expect(whole.label).toMatch(/^December’s £([\d,.]+) for Groceries, moved back$/)
  expect(whole.note).toBe(`The payday move, with £${/£([\d,.]+)/.exec(whole.label)![1]} still to move`)
  expect(whole.done).toBe('£2.00 taken off December’s payday move to Groceries.')
})

it('says what a payday move would leave to move', () => {
  const planned = { kind: 'planned', month: '2026-12', stepKey: 'household:move:groceries' } as const
  const { label, note } = say(1000, planned)
  expect(label).toMatch(/^December’s £[\d,.]+ for Groceries$/)
  expect(note).toMatch(/^The payday move, with £[\d,.]+ still to move$/)
})

const home = (...moves: BankMove[]) => {
  const document = baselineDocument(), data = read(...moves), applied = withBank(document, data, TODAY)
  const state = householdState(applied, TODAY, 'ada', { explain: movesToExplain(document, data, TODAY, 'ada') })
  return { task: state.tasks.find(task => task.kind === 'explain'), sections: homeSections(state, applied, homeFocus(state, applied, TODAY, 'ada'), TODAY, 'ada'), state }
}
const inSection = (made: ReturnType<typeof home>) => made.sections.find(section => section.tasks.some(task => task.kind === 'explain'))?.side
it('names a single move on its row, and gathers several in one', () => {
  const one = home(bankMove('a', 'groceries', -3000, AT))
  expect(one.task).toMatchObject({ title: '£30.00 left Groceries on 15 December', meta: 'say what it was', owner: { kind: 'either' }, target: { view: 'explain', key: 'made-up:a' } })
  expect(inSection(one)).toBe('household')
  const own = home(bankMove('a', 'ada-spend', -3000, AT))
  expect(own.task).toMatchObject({ title: '£30.00 left your Spending on 15 December', owner: { kind: 'person', personId: 'ada' } })
  expect(inSection(own)).toBe('ada')
  const mixed = home(bankMove('a', 'groceries', -3000, AT), bankMove('b', 'ada-spend', -2500, AT), bankMove('c', 'groceries', -100, AT))
  expect(mixed.task).toMatchObject({ title: '3 moves to explain', meta: 'from Groceries and your Spending', owner: { kind: 'either' }, target: { view: 'explain' }, mixed: true })
  expect(inSection(mixed)).toBe('household')
  expect(mixed.state.tasks.filter(task => task.kind === 'explain')).toHaveLength(1)
  expect(home().task).toBeUndefined()
})
