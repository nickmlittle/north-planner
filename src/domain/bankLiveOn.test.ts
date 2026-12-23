import { describe, expect, it } from 'vitest'
import { bankMove, bankPair, linked, reading, without } from '../test/bank'
import { liveOnExample, LIVE_ON_RULE } from '../test/liveOnExample'
import { NO_ACCOUNT_DATA, type AccountData, type BankMove } from './accountData'
import { answerMove, type MoveAnswer } from './bankMoveAnswers'
import { answersFor, nameMoves, unnamedMoves } from './bankMoveNames'
import { sayExtraMoves } from './bankExtra'
import { applyBank, keepBankRecords, withoutBank } from './bankRecords'
import { decodeBudgetDocument, type BudgetDocument } from './budgetDocument'
import { householdState } from './householdState'
import { confirmCame, extraSteps, goalLeft, onlyExtraPots, saveLiveOn, tickExtra, type LiveOnRule } from './liveOn'
import { explainTask, answerWords } from './moveWords'
import { potBalance } from './potBalances'

// Ada lives on £3,100 and is paid on 23 December. £5,600 is £800 to Course fees and £1,700 to Contractor savings; £2,750
// takes £350 back out of it. Both pots are linked, so the bank's own moves make these.

const JAN = '2027-01', FEB = '2027-02', TODAY = '2026-12-23', NOW = '2026-12-23T18:00:00.000Z'
const GOAL = 'ada:move:extra:goal:course', REST = 'ada:move:extra:rest:contractor', TOP_UP = 'ada:move:extra:back:contractor'
const on = (day: number, time = '10:00') => `2026-12-${day}T${time}:00.000Z`
const OWN = { sourceAccountId: 'monzo-account' }
const into = (id: string, potId: string, pence: number, at = on(23), more: Partial<BankMove> = {}) => bankMove(id, potId, pence, at, { ...OWN, ...more })
const bank = (moves: BankMove[], pence: Record<string, number> = {}, pots = ['course', 'contractor'], at = NOW): AccountData =>
  ({ ...linked(Object.fromEntries(pots.map(id => [id, reading(pence[id] ?? 190000, at)]))), moves })
const paid = (pence: number, document = liveOnExample(), month = JAN, at = on(23, '09:30')) => confirmCame(document, month, 'ada', new Date(at), 'ada', pence)
function applied(document: BudgetDocument, data: AccountData, today = TODAY): BudgetDocument {
  const next = applyBank(document, data, today)
  expect(withoutBank(document, next)).toStrictEqual(document)
  // What the names become never changes them.
  expect(nameMoves(next, data)).toEqual(nameMoves(document, data))
  return next
}
const open = (document: BudgetDocument, month = JAN, today = TODAY) => extraSteps(document, month, 'ada', today).flatMap(step => step.amountPence && step.kind === 'move' ? [[step.key, step.amountPence, step.sentPence ?? 0]] : [])
const planned = (stepKey: string, month = JAN): MoveAnswer => ({ kind: 'planned', month, stepKey })
const names = (document: BudgetDocument, data: AccountData) => Object.fromEntries(nameMoves(document, data).map(move => [move.key, move.name === 'payday' ? (move.planned as { stepKey: string }).stepKey : move.name]))
const asked = (document: BudgetDocument, data: AccountData, today = TODAY) => unnamedMoves(document, data, today).map(move => move.key)
const offered = (document: BudgetDocument, data: AccountData, key: string, today = TODAY) => answersFor(nameMoves(document, data).find(move => move.key === key)!, applyBank(document, data, today), data, today)
const say = (document: BudgetDocument, key: string, answer: MoveAnswer) => answerMove(document, { provider: 'made-up', key }, answer)

describe('pay above the set amount', () => {
  it('is moved once the bank shows it, with no tick saved', () => {
    const document = paid(560000), data = bank([into('a', 'course', 80000), into('b', 'contractor', 170000)])
    expect(open(applied(document, bank([])))).toEqual([[GOAL, 80000, 0], [REST, 170000, 0]])
    expect(names(document, data)).toEqual({ a: GOAL, b: REST })
    const after = applied(document, data)
    expect(open(after)).toEqual([])
    expect(after.ticks![JAN]![REST]).toEqual({ amountPence: 170000, at: on(23), by: 'bank:made-up' })
    expect(goalLeft(after, 'ada', JAN)).toBe(160000)
    expect(asked(document, data)).toEqual([])
  })
  it('asks only for the rest of a move made in part', () => {
    const document = paid(560000), first = into('a', 'contractor', 50000), data = bank([first, into('b', 'contractor', 120000, on(26))])
    expect(open(applied(document, bank([first])))).toEqual([[GOAL, 80000, 0], [REST, 120000, 50000]])
    expect(open(applied(document, data, '2026-12-27'))).toEqual([[GOAL, 80000, 0]])
  })
  it('makes up in the pot for the rest for more moved to the goal', () => {
    expect(open(applied(paid(560000), bank([into('a', 'course', 90000)])))).toEqual([[REST, 160000, 0]])
  })
  it('waits to be named until the amount is said, and is asked about once payday has passed', () => {
    const document = liveOnExample(), data = bank([into('a', 'contractor', 170000, on(23, '08:00'))])
    expect(names(document, data)).toEqual({ a: undefined })
    expect(asked(document, data, '2026-12-24')).toEqual([])
    expect(asked(document, data, '2026-12-27')).toEqual(['a'])
    expect(names(paid(560000), data)).toEqual({ a: REST })
  })
  it('follows a corrected amount, up and back', () => {
    const moves = [into('a', 'course', 80000), into('b', 'contractor', 170000)], more = paid(600000), less = paid(500000)
    expect(open(applied(more, bank(moves)))).toEqual([[REST, 40000, 170000]])
    expect(open(applied(more, bank([...moves, into('c', 'contractor', 40000, on(24))])))).toEqual([])
    expect(open(applied(less, bank(moves)))).toEqual([[TOP_UP, 60000, 0]])
    const back = bank([...moves, into('c', 'contractor', -60000, on(24))])
    expect(names(less, back)).toEqual({ a: GOAL, b: REST, c: TOP_UP })
    expect(open(applied(less, back))).toEqual([])
  })
  it('goes on to the pot for the rest once the bank has filled the goal', () => {
    const rule: LiveOnRule = { ...LIVE_ON_RULE, goal: { ...LIVE_ON_RULE.goal!, leftPence: 80000 } }
    const first = [into('a', 'course', 80000), into('b', 'contractor', 170000)], at = '2027-01-22T10:00:00.000Z', today = '2027-01-22'
    const document = paid(560000, paid(560000, liveOnExample(rule)), FEB, at), data = bank([...first, into('c', 'contractor', 250000, at)], {}, ['course', 'contractor'], at)
    expect(open(applied(document, { ...data, moves: first }, today), FEB, today)).toEqual([[REST, 250000, 0]])
    expect(open(applied(document, data, today), FEB, today)).toEqual([])
    expect(open(applied(document, data, today), JAN, today)).toEqual([])
  })
  it('asks when a planned move into the same pot could be meant instead', () => {
    const document = paid(560000, liveOnExample({ restPotId: 'fun' })), data = bank([into('a', 'fun', 30000)], {}, ['fun'])
    expect(names(document, data)).toEqual({ a: undefined })
    expect(offered(document, data, 'a').slice(0, 2)).toEqual([planned('ada:move:fun'), planned('ada:move:extra:rest:fun')])
    expect(names(document, bank([into('a', 'fun', 40000)], {}, ['fun']))).toEqual({ a: 'ada:move:fun' })
    expect(names(document, bank([into('a', 'fun', 250000)], {}, ['fun']))).toEqual({ a: 'ada:move:extra:rest:fun' })
  })
  it('asks about a skipped move made much later, with that month’s first', () => {
    const at = '2027-02-10T10:00:00.000Z', today = '2027-02-13', document = paid(560000), data = bank([into('a', 'contractor', 170000, at)], {}, undefined, '2027-02-13T18:00:00.000Z')
    expect(asked(document, data, today)).toEqual(['a'])
    expect(offered(document, data, 'a', today)[0]).toEqual(planned(REST))
    expect(open(applied(say(document, 'a', planned(REST)), data, today), JAN, today)).toEqual([[GOAL, 80000, 0]])
  })
  it('isn’t made by money that went straight back', () => {
    const document = paid(560000), data = bank([into('a', 'contractor', 170000), into('b', 'contractor', -170000, on(23, '10:05'))])
    expect(open(applied(document, data))).toEqual([[GOAL, 80000, 0], [REST, 170000, 0]])
    expect(offered(document, data, 'b')[0]).toEqual(planned(REST))
    expect(open(applied(say(document, 'b', planned(REST)), data))).toEqual([[GOAL, 80000, 0], [REST, 170000, 0]])
  })
})

describe('pay below the set amount', () => {
  it('is made up by the money the bank shows leaving the pot', () => {
    const document = paid(275000), data = bank([into('a', 'contractor', -35000)], { contractor: 155000 })
    expect(open(applied(document, bank([])))).toEqual([[TOP_UP, 35000, 0]])
    expect(names(document, data)).toEqual({ a: TOP_UP })
    const after = applied(document, data)
    expect(open(after)).toEqual([])
    expect(after.ticks![JAN]![TOP_UP]).toEqual({ amountPence: 35000, at: on(23), by: 'bank:made-up' })
    expect(potBalance(after, 'contractor', TODAY).balancePence).toBe(155000)
  })
  it('asks for the rest of one made in part, before and after the link ends', () => {
    const document = paid(275000), data = bank([into('a', 'contractor', -20000)], { contractor: 170000 })
    expect(open(applied(document, data))).toEqual([[TOP_UP, 15000, 20000]])
    const kept = keepBankRecords(document, data, without(data, ['contractor']), 'ada', new Date(NOW))!
    expect(open(kept)).toEqual([[TOP_UP, 15000, 20000]])
    const step = extraSteps(kept, JAN, 'ada', TODAY).find(row => row.key === TOP_UP)!
    expect(open(tickExtra(kept, JAN, step, new Date(on(23, '19:00')), 'ada'))).toEqual([])
  })
  it('is finished once the pot has given all it had, and stays finished when it fills later', () => {
    const document = paid(275000), out = into('a', 'contractor', -20000)
    expect(open(applied(document, bank([out], { contractor: 0 })))).toEqual([])
    const later = bank([out, into('b', 'contractor', 90000, on(30))], { contractor: 90000 }, undefined, on(30, '18:00'))
    expect(open(applied(say(document, 'b', { kind: 'outside' }), later, '2026-12-30'), JAN, '2026-12-30')).toEqual([])
  })
  it('is its own move, though Ada’s share goes to the joint account just after', () => {
    const rent = bankMove('rent', 'rent', 61000, on(23, '10:20'), { sourceAccountId: 'joint-account', afterPaymentIn: true, paymentInBy: 'ada' })
    expect(names(paid(275000), bank([into('a', 'contractor', -35000), rent], {}, ['course', 'contractor', 'rent']))).toMatchObject({ a: TOP_UP })
  })
  it('asks about more than it needed, with it first', () => {
    const document = paid(275000), data = bank([into('a', 'contractor', -90000)], {}, undefined, '2026-12-26T18:00:00.000Z')
    expect(asked(document, data, '2026-12-26')).toEqual(['a'])
    expect(offered(document, data, 'a', '2026-12-26')[0]).toEqual(planned(TOP_UP))
    const move = nameMoves(document, data)[0]!
    expect(answerWords(applyBank(document, data, TODAY), move, planned(TOP_UP), 'ada')).toEqual({ label: 'January’s £350.00 from Contractor savings', note: 'The payday move, £550.00 more than planned', done: '£900.00 counted towards January’s payday move from Contractor savings.' })
  })
})

describe('moves made by hand before the pot was linked', () => {
  const from = (data: AccountData, countsFrom: string): AccountData => ({ ...data, links: data.links.map(link => ({ ...link, countsFrom })) })
  const made = (document: BudgetDocument) => extraSteps(document, JAN, 'ada', TODAY).reduce((next, step) => tickExtra(next, JAN, step, new Date(on(23, '09:40')), 'ada'), document)
  it('still count, and the bank adds to them', () => {
    const document = made(paid(560000)), more = paid(600000, document)
    expect(open(applied(document, from(bank([]), on(23, '09:50'))))).toEqual([])
    const data = from(bank([into('a', 'contractor', 40000, on(24))]), on(23, '09:50')), after = applied(more, data)
    expect(open(after)).toEqual([])
    expect(after.ticks![JAN]![REST]).toMatchObject({ amountPence: 210000, by: 'bank:made-up' })
  })
  it('count once when the bank shows them too', () => {
    const accepted = [into('a', 'course', 80000, on(23, '09:38'), { accepted: true }), into('b', 'contractor', 170000, on(23, '09:39'), { accepted: true })]
    for (const data of [bank(accepted), from(bank(accepted), on(23, '09:50'))]) expect(open(applied(made(paid(560000)), data))).toEqual([])
  })
})

describe('changing where it goes', () => {
  const add = (document: BudgetDocument) => { document.budget.pots.push({ id: 'other', name: 'Other', accountId: 'monzo', kind: 'savings' }); return document }
  it('starts with the next payday, once this one’s moves are said', () => {
    const data = bank([into('a', 'course', 80000), into('b', 'contractor', 170000)]), document = paid(560000, add(liveOnExample()))
    const next = saveLiveOn(sayExtraMoves(document, data, 'ada', JAN), JAN, 'ada', { rest: { pot: document.budget.pots.find(pot => pot.id === 'other')! } }, new Date(NOW))
    expect(open(applied(next, data))).toEqual([])
    expect(asked(next, data)).toEqual([])
  })
  it('says nothing for a household with none', () => {
    const document = liveOnExample(null)
    expect(sayExtraMoves(document, bank([into('a', 'contractor', 100)]), 'ada', JAN)).toBe(document)
  })
})

describe('what Home shows', () => {
  const tasks = (document: BudgetDocument, stale: string[] = []) => householdState(document, TODAY, 'ada', { stalePots: new Set(stale) }).tasks.filter(task => task.kind === 'extra-moves').map(task => task.meta)
  it('has only the moves still to make, and none while the bank can’t be checked', () => {
    let document = applied(paid(275000), bank([]))
    expect(tasks(document)).toEqual(['2 moves to make'])
    expect(tasks(document, ['contractor', 'course'])).toEqual([])
    document = applied(paid(560000), bank([into('a', 'course', 80000)]))
    expect(tasks(document)).toEqual(['2 moves left'])
    // The send is a payment, ticked by hand, and its amount is the plan's.
    expect(tasks(document, ['contractor', 'course'])).toEqual(['1 move left'])
  })
  it('never names a pot used only for it, or its amount, in a move to explain', () => {
    const document = paid(275000), data = bank([into('a', 'contractor', -90000)]), after = applied(document, data), move = nameMoves(document, data)[0]!
    expect(JSON.stringify(explainTask(after, [move], 'ada'))).not.toMatch(/Contractor|900/)
    expect(explainTask(after, [move], 'ada').title).toBe('1 move to explain')
  })
  it('keeps those pots hidden when the bank shows money going between them', () => {
    const document = paid(560000), data = bank(bankPair('p', 'contractor', 'course', 5000, on(20)))
    const after = applied(document, data)
    expect(after.card!.potMoves).toHaveLength(1)
    expect([...onlyExtraPots(after)].sort()).toEqual(['contractor', 'course'])
    expect([...onlyExtraPots(keepBankRecords(document, data, without(data, ['contractor', 'course']), 'ada', new Date(NOW))!)].sort()).toEqual(['contractor', 'course'])
  })
})

describe('any household living on a set amount', () => {
  let seed = 20261224
  const random = (below: number) => { seed = seed * 48271 % 2147483647; return Math.floor(seed / 2147483647 * below) }
  const MONTHS = [[JAN, '2026-12-23'], [FEB, '2027-01-22'], ['2027-03', '2027-02-23']] as const
  /** What there is to do and what has been done, whoever recorded it. */
  const figures = (document: BudgetDocument, today: string) => ({
    steps: MONTHS.map(([month]) => extraSteps(document, month, 'ada', today).map(step => [step.key, step.amountPence, step.recordPence, step.sentPence, step.done?.amountPence])),
    left: goalLeft(document, 'ada', JAN), balances: ['course', 'contractor'].map(id => potBalance(document, id, today).balancePence),
  })

  it('has the same to do whether the bank shows its moves or someone ticks them, linked or not', () => {
    let corrected = 0, below = 0, parts = 0, unlinked = 0
    for (let round = 0; round < 120; round++) {
      const goal = random(3) ? { potId: 'course', leftPence: 5000 + random(200000), eachPence: 1000 + random(90000), from: JAN } : undefined
      const start = liveOnExample({ restPotId: 'contractor', ...goal ? { goal } : {} }), held: Record<string, number> = { course: 0, contractor: 190000 }
      let hand = start, saved = start, data = bank([], held, undefined, '2026-12-22T12:00:00.000Z'), count = 0
      expect(applyBank(start, NO_ACCOUNT_DATA, TODAY)).toBe(start)
      for (const [month, day] of MONTHS) {
        let minute = 9 * 60
        const time = () => new Date(Date.parse(`${day}T00:00:00.000Z`) + 60_000 * ++minute)
        for (let turn = 0; turn < 1 + random(3); turn++) {
          const pence = 270000 + random(300000), at = time()
          if (turn) corrected++
          if (pence < 310000) below++
          // The app says what's been moved so far before it takes a new amount.
          ;[hand, saved] = [hand, sayExtraMoves(saved, data, 'ada', month)].map(document => confirmCame(document, month, 'ada', at, 'ada', pence)) as [BudgetDocument, BudgetDocument]
          for (const step of extraSteps(hand, month, 'ada', day).filter(row => row.amountPence)) {
            // Some are skipped, and stay to do.
            if (!random(5)) continue
            const went = time()
            hand = tickExtra(hand, month, step, went, 'ada')
            if (step.kind === 'send') { saved = tickExtra(saved, month, extraSteps(applyBank(saved, data, day), month, 'ada', day).find(row => row.key === step.key)!, went, 'ada'); continue }
            const sign = step.back ? -1 : 1, first = random(3) || step.amountPence < 2 ? step.amountPence : 1 + random(step.amountPence - 1)
            held[step.potId!]! += sign * step.amountPence
            if (first < step.amountPence) parts++
            const moves = [first, step.amountPence - first].flatMap((part, index) => part ? [into(`m${count++}`, step.potId!, sign * part, new Date(went.getTime() + index * 1000).toISOString())] : [])
            data = bank([...data.moves, ...moves], held, undefined, time().toISOString())
          }
          const shown = applied(saved, data, day)
          const want = figures(hand, day), have = figures(shown, day)
          expect([round, month, have.steps, have.left]).toEqual([round, month, want.steps, want.left])
          const left = without(data, [['contractor'], ['course'], ['course', 'contractor']][random(3)]!)
          const kept = keepBankRecords(saved, data, left, 'ada', new Date(time()))!
          expect(decodeBudgetDocument(JSON.parse(JSON.stringify(kept)))).toEqual(kept)
          expect(JSON.stringify(kept)).not.toMatch(/bank:|movedAhead|confirmedAt/)
          for (const rows of [left, data]) expect([round, month, figures(applied(kept, rows, day), day)]).toEqual([round, month, have])
          unlinked++
        }
      }
    }
    expect([corrected, below, parts, unlinked].every(times => times > 40)).toBe(true)
  }, 20_000)
})
