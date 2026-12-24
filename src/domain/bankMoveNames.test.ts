import { describe, expect, it } from 'vitest'
import { bankMove, bankPair, linked, reading } from '../test/bank'
import { baselineDocument, baselineWithMainPot } from '../test/baseline'
import type { AccountData, BankMove } from './accountData'
import { answerMove, type MoveAnswer } from './bankMoveAnswers'
import { answersFor, askedOf, nameMoves, unnamedMoves, type NamedMove } from './bankMoveNames'
import { applyBank, withoutBank } from './bankRecords'
import { amexPotKnown } from './billSum'
import { decodeBudgetDocument, type BudgetDocument } from './budgetDocument'
import { SETTLE_PAY_KEY, setSettleTick } from './cardStatements'
import { localDate, type CardTransaction } from './cardTracker'
import { householdState } from './householdState'
import { monthPaydayPlans } from './monthStages'
import type { BudgetDestination } from './monthlyBudget'
import { movesModel } from './moves'
import { confirmPay, setPayDate } from './payConfirmation'
import { checkPotBalance, checkedOf, potBalance } from './potBalances'
import { potSum } from './potSum'
import { payCover, spentOutside } from './sectionsModel'
import { toMove } from './setAside'
import { setAsideCheck } from './setAsideCheck'
import { paydaySteps, setStepTick, stepStatus } from './transferTicks'

// December's pay lands on 27 November for Ada and 30 November for Ben; January's on 24 and 29 December.
const TODAY = '2026-12-09', NOW = '2026-12-09T20:00:00.000Z', BILL = 'amex:2026-11-24', BILL_PENCE = 64923
const pot = (potId: string): BudgetDestination => ({ kind: 'pot', potId })
const on = (date: string, time = '09:00:00') => `${date}T${time}.000Z`
const POTS = ['bills', 'groceries', 'holidays', 'ada-spend', 'amex-pot']

function bank(moves: BankMove[], pots: Record<string, number> = {}, at = NOW): AccountData {
  return { ...linked(Object.fromEntries(POTS.map(potId => [potId, reading(pots[potId] ?? 50000, at)]))), moves }
}
/** A move on one of Ada's own pots, in her own account at the same bank. */
const adas = (id: string, pence: number, at: string, more: Partial<BankMove> = {}, potId = 'ada-spend') => bankMove(id, potId, pence, at, { sourceAccountId: 'ada-account', ...more })
const from = (personId: string) => ({ fromOtherAccount: true, sentBy: personId })
const names = (document: BudgetDocument, moves: BankMove[]) => Object.fromEntries(nameMoves(document, bank(moves)).map(move => [move.key, move.name]))
const asked = (document: BudgetDocument, moves: BankMove[], today = TODAY) => unnamedMoves(document, bank(moves), today).map(move => move.key)
const one = (document: BudgetDocument, data: AccountData, key: string): NamedMove => nameMoves(document, data).find(move => move.key === key)!
const offered = (document: BudgetDocument, moves: BankMove[], key: string, today = TODAY) => {
  const data = bank(moves)
  return answersFor(one(document, data, key), applyBank(document, data, today), data, today)
}
const kinds = (answers: MoveAnswer[]) => answers.map(answer => answer.kind)
const say = (document: BudgetDocument, key: string, answer: MoveAnswer) => answerMove(document, { provider: 'made-up', key }, answer)
const amountOf = (document: BudgetDocument, potId: string, month = '2026-12') => paydaySteps(monthPaydayPlans(document, month).plans).find(step => step.kind === 'move' && step.potId === potId)!.amountPence
const step = (potId: string, month = '2026-12', who = 'household'): MoveAnswer => ({ kind: 'planned', month, stepKey: `${who}:move:${potId}` })

const bought = (id: string, date: string, amountPence: number, destination: BudgetDestination, statementKey = 'amex:2026-12-24'): CardTransaction => ({
  id, cardId: 'amex', date, description: id, merchant: id.toUpperCase(), amountPence, kind: amountPence < 0 ? 'refund' : 'purchase', cardSuffix: '41001', statementKey, importedAt: on(date), sort: { lines: [{ amountPence, destination }], by: 'person', at: on(date) },
})
function withCard(rows: CardTransaction[]): BudgetDocument {
  const document = baselineDocument()
  document.card = { ...document.card!, transactions: rows, statements: {} }
  delete document.card.moves
  return document
}

const withRow = (document: BudgetDocument, row: CardTransaction): BudgetDocument => ({ ...document, card: { ...document.card!, transactions: [...document.card!.transactions, row] } })

describe('paying the card', () => {
  it('is a move out of its pot for exactly what a closed bill came to, whatever the bank calls it', () => {
    const document = baselineDocument()
    for (const label of ['bill', 'person', 'other'] as const) {
      const data = bank([bankMove('paid', 'amex-pot', -BILL_PENCE, on('2026-12-05'), { label })])
      expect(one(document, data, 'paid')).toMatchObject({ name: 'pay-card', planned: { kind: 'planned', statementKey: BILL } })
      expect(applyBank(document, data, TODAY).card!.statements[BILL]!.ticks![SETTLE_PAY_KEY]).toEqual({ amountPence: BILL_PENCE, at: on('2026-12-05'), by: 'bank:made-up' })
    }
    // Not before it closes, not twice, and not into the pot.
    expect(names(document, [bankMove('early', 'amex-pot', -BILL_PENCE, on('2026-11-24'))])).toEqual({ early: undefined })
    expect(names(document, [bankMove('a', 'amex-pot', -BILL_PENCE, on('2026-12-05')), bankMove('b', 'amex-pot', -BILL_PENCE, on('2026-12-06'))])).toEqual({ a: 'pay-card', b: undefined })
  })

  it('asks about another amount, with that bill first', () => {
    const document = withCard([bought('shop', '2026-11-20', 125000, pot('groceries'), BILL)])
    const moves = [bankMove('paid', 'amex-pot', -122500, on('2026-12-05'), { label: 'bill' })]
    expect(asked(document, moves)).toEqual(['paid'])
    expect(offered(document, moves, 'paid')).toEqual([{ kind: 'planned', statementKey: BILL }, { kind: 'refund-back' }, { kind: 'extra-out' }, { kind: 'outside' }, { kind: 'other' }])
    const said = say(document, 'paid', { kind: 'planned', statementKey: BILL })
    expect(asked(said, moves)).toEqual([])
    expect(applyBank(said, bank(moves), TODAY).card!.statements[BILL]!.ticks![SETTLE_PAY_KEY]).toMatchObject({ amountPence: 122500 })
  })

  it('calls the pot short of nothing while money out of it has no name, and asks with that bill first', () => {
    // A row that came late, so the payment isn't what the bill comes to now.
    const paid = bankMove('paid', 'amex-pot', -BILL_PENCE, on('2026-12-08')), late = withRow(baselineDocument(), bought('late', '2026-11-20', 300, pot('groceries'), BILL)), data = bank([paid], { 'amex-pot': 1000 })
    const shown = applyBank(late, data, TODAY), check = setAsideCheck(shown, 'amex', TODAY)!
    expect(names(late, [paid])).toEqual({ paid: undefined })
    expect(check).toMatchObject({ state: 'matches', gapPence: 0, holdsPence: 1000 })
    expect(check.movedAheadPence).toBeUndefined()
    // It isn't checked either: the move could still leave a gap.
    expect(amexPotKnown(shown, 'amex', TODAY)).toBe('worked-out')
    expect(householdState(shown, TODAY, 'ada').tasks.map(task => task.kind)).not.toContain('amex-gap')
    expect(payCover(shown, BILL, TODAY)).toMatchObject({ covered: false, shortPence: 0 })
    expect(withoutBank(late, shown)).toEqual(late)
    expect(offered(late, [paid], 'paid')[0]).toEqual({ kind: 'planned', statementKey: BILL })
    // Answered, whatever is wrong shows.
    const should = (answer: MoveAnswer) => setAsideCheck(applyBank(say(late, 'paid', answer), data, TODAY), 'amex', TODAY)!
    expect(should({ kind: 'extra-out' })).toMatchObject({ state: 'short' })
    expect(should({ kind: 'planned', statementKey: BILL }).shouldHoldPence).toBeLessThan(should({ kind: 'extra-out' }).shouldHoldPence)
    // Money from before the link, already agreed, is never asked about, so it explains nothing.
    expect(setAsideCheck(applyBank(late, bank([{ ...paid, accepted: true }], { 'amex-pot': 1000 }), TODAY), 'amex', TODAY)).toMatchObject({ state: 'short' })
  })

  it('offers an unpaid bill before what the last one like it was', () => {
    const document = say(baselineDocument(), 'before', { kind: 'extra-out' }), moves = [bankMove('before', 'amex-pot', -5000, on('2026-12-02')), bankMove('now', 'amex-pot', -5000, on('2026-12-06'))]
    expect(kinds(offered(document, moves, 'now'))).toEqual(['planned', 'extra-out', 'refund-back', 'outside', 'other'])
  })

  it('knows the payment of a bill already ticked, near its due date or the tick, and adds no tick', () => {
    const ticked = setSettleTick(baselineDocument(), BILL, SETTLE_PAY_KEY, BILL_PENCE, new Date(on('2026-12-05')))
    for (const [date, name] of [['2026-12-03', 'pay-card'], ['2026-12-18', 'pay-card'], ['2026-12-30', undefined]] as const) {
      const moves = [bankMove('paid', 'amex-pot', -BILL_PENCE, on(date))]
      expect([date, names(ticked, moves).paid]).toEqual([date, name])
    }
    expect(applyBank(ticked, bank([bankMove('paid', 'amex-pot', -BILL_PENCE, on('2026-12-03'))]), TODAY).card!.statements).toEqual(ticked.card!.statements)
  })
})

it('goes by the bank’s own label for round-ups and bills', () => {
  expect(names(baselineDocument(), [bankMove('up', 'groceries', 37, on('2026-12-05'), { label: 'round-up' }), bankMove('bill', 'bills', -4100, on('2026-12-05'), { label: 'bill' })])).toEqual({ up: 'round-up', bill: 'bill' })
})

describe('payday', () => {
  const document = baselineDocument(), bills = amountOf(document, 'bills')
  const into = (id: string, pence: number, date: string, more: Partial<BankMove> = {}, potId = 'bills') => bankMove(id, potId, pence, on(date), more)
  const status = (from: BudgetDocument, moves: BankMove[]) => stepStatus(applyBank(from, bank(moves), TODAY).ticks?.['2026-12'], 'household:move:bills', amountOf(from, 'bills'))

  it('names every step made by hand on payday, and asks nothing', () => {
    const moves = [...['bills', 'groceries', 'holidays'].map(potId => into(potId, amountOf(document, potId), '2026-11-27', {}, potId)), adas('own', amountOf(document, 'ada-spend'), on('2026-11-27'))]
    expect(names(document, moves)).toEqual({ bills: 'payday', groceries: 'payday', holidays: 'payday', own: 'payday' })
    expect(asked(document, moves, '2026-11-27')).toEqual([])
    const applied = applyBank(document, bank(moves), TODAY)
    // The month Payday shows them in, though the money came in November.
    for (const potId of ['bills', 'groceries', 'holidays']) expect(stepStatus(applied.ticks!['2026-12'], `household:move:${potId}`, amountOf(document, potId)).state).toBe('done')
    expect(Object.keys(applied.ticks!)).toEqual(['2026-12'])
    expect(one(document, bank([into('jan', bills, '2026-12-24')]), 'jan').planned).toEqual(step('bills', '2027-01'))
  })

  it('names a household step from either adult’s payday, and a person’s from their own', () => {
    for (const date of ['2026-11-27', '2026-11-30', '2026-12-03']) expect([date, one(document, bank([into('a', bills, date)]), 'a').planned]).toEqual([date, step('bills')])
    const own = amountOf(document, 'ada-spend')
    expect(names(document, [adas('sorted', own - 500, on('2026-11-30'), { label: 'salary-sorter' })])).toEqual({ sorted: 'payday' })
    expect(names(document, [adas('sorted', own - 500, on('2026-12-01'), { label: 'salary-sorter' })])).toEqual({ sorted: undefined })
  })

  it('takes the salary sorter at any amount, though never into the card’s pot', () => {
    expect(names(document, [into('sorted', 5000, '2026-11-27', { label: 'salary-sorter' }), into('rest', bills - 5000, '2026-12-08')])).toEqual({ sorted: 'payday', rest: 'payday' })
    expect(names(document, [bankMove('sorted', 'amex-pot', 5000, on('2026-11-27'), { label: 'salary-sorter' })])).toEqual({ sorted: 'set-aside' })
  })

  it('counts any amount from payday to three days after the last, and asks for the rest', () => {
    for (const label of ['person', 'salary-sorter'] as const) for (const date of ['2026-11-27', '2026-11-29', '2026-12-03']) {
      const moves = [into('a', bills - 1000, date, { label })]
      expect([date, one(document, bank(moves), 'a').planned]).toEqual([date, step('bills')])
      expect(asked(document, moves, '2026-12-04')).toEqual([])
      expect(status(document, moves)).toMatchObject({ state: 'changed', tickedPence: bills - 1000, differencePence: 1000 })
    }
    expect(names(document, [into('a', bills - 1000, '2026-12-04')])).toEqual({ a: undefined })
    expect(one(document, bank([into('sorted', 5000, '2026-11-30', { label: 'salary-sorter' })]), 'sorted').name).toBe('payday')
  })

  it('counts any amount from when pay was said to be in, if that was earlier', () => {
    const moves = [into('a', bills - 1000, '2026-11-26')]
    expect(names(document, moves)).toEqual({ a: undefined })
    expect(names(confirmPay(document, '2026-12', 'ada', new Date(on('2026-11-26')), 'ada'), moves)).toEqual({ a: 'payday' })
    // Said late, it still counts from the day it was due.
    expect(names(confirmPay(document, '2026-12', 'ada', new Date(on('2026-12-02')), 'ada'), [into('a', bills - 1000, '2026-11-27')])).toEqual({ a: 'payday' })
    expect(names(setPayDate(document, '2026-12', 'ada', '2026-11-26'), moves)).toEqual({ a: 'payday' })
  })

  it('asks about what came before payday once the step’s money is wanted, and offers that step', () => {
    const november = into('november', bills, '2026-11-02')
    for (const [pence, date] of [[bills - 1000, '2026-11-26'], [bills, '2026-11-20']] as const) {
      const moves = [november, into('a', pence, date)]
      expect(names(document, moves)).toEqual({ november: 'payday', a: undefined })
      expect([date, asked(document, moves, '2026-11-26')]).toEqual([date, []])
      expect([date, asked(document, moves, '2026-11-27')]).toEqual([date, ['a']])
      expect(offered(document, moves, 'a')).toContainEqual(step('bills'))
    }
    // An amount that couldn't be next month's isn't kept waiting for it.
    expect(asked(document, [into('a', 2000, '2026-11-15')], '2026-11-16')).toEqual(['a'])
  })

  it('counts several until the step has its money, and asks about any after that', () => {
    const both = [into('a', bills - 4000, '2026-11-27'), into('b', 4000, '2026-11-28')]
    expect(names(document, both)).toEqual({ a: 'payday', b: 'payday' })
    expect(applyBank(document, bank(both), TODAY).ticks!['2026-12']!['household:move:bills']).toMatchObject({ amountPence: bills, at: on('2026-11-28') })
    const short = [into('a', bills - 4000, '2026-11-27'), into('b', 3000, '2026-11-28')]
    expect(names(document, short)).toEqual({ a: 'payday', b: 'payday' })
    expect(status(document, short)).toMatchObject({ state: 'changed', differencePence: 1000 })
    // The rest is known however late it comes.
    expect(names(document, [...short, into('c', 1000, '2026-12-08')])).toMatchObject({ c: 'payday' })
    expect(names(say(document, 'a', step('bills')), [short[0]!, into('b', 4000, '2026-12-08')])).toEqual({ a: 'answered', b: 'payday' })
    const more = [into('a', 2000, '2026-11-27'), into('b', bills, '2026-11-28'), into('c', 500, '2026-11-29')]
    expect(names(document, more)).toEqual({ a: 'payday', b: 'payday', c: undefined })
    expect(status(document, more)).toEqual({ state: 'done', tickedPence: bills + 2000, differencePence: 0 })
    expect(asked(document, more, '2026-11-30')).toEqual(['c'])
  })

  it('asks for only the difference when the plan goes up after payday, and nothing when it comes down', () => {
    const plan = (pence: number) => {
      const next = baselineDocument(), { starts } = next.budget.items.flatMap(item => item.spans).find(span => span.starts.price.frequency === 'monthly' && span.starts.destination.kind === 'pot' && span.starts.destination.potId === 'bills')!
      starts.price = { ...starts.price, entryAmountPence: starts.price.entryAmountPence + pence }
      return next
    }
    const moves = [into('a', bills, '2026-11-30')]
    const up = plan(200), extra = amountOf(up, 'bills') - bills
    expect(extra).toBeGreaterThan(0)
    expect([names(up, moves), asked(up, moves, '2026-12-01')]).toEqual([{ a: 'payday' }, []])
    expect(status(up, moves)).toMatchObject({ state: 'changed', differencePence: extra })
    const rest = [...moves, into('b', extra, '2026-12-08')]
    expect([names(up, rest), status(up, rest).state]).toEqual([{ a: 'payday', b: 'payday' }, 'done'])
    const down = plan(-200)
    expect(amountOf(down, 'bills')).toBeLessThan(bills)
    expect([names(down, moves), status(down, moves).state, asked(down, moves)]).toEqual([{ a: 'payday' }, 'done', []])
  })

  it('counts part of the money towards the month whose payday it is, whatever last month still needs', () => {
    const december = into('december', bills - 1000, '2026-11-27')
    expect(one(document, bank([december, into('a', 1000, '2026-12-28')], {}, on('2026-12-29')), 'a').planned).toEqual(step('bills', '2027-01'))
    expect(one(document, bank([december, into('a', 1000, '2026-12-20')], {}, on('2026-12-29')), 'a').planned).toEqual(step('bills'))
    // From three days before January's payday, December's is over, and only January's exact amount counts.
    expect(one(document, bank([december, into('a', 1000, '2026-12-22')], {}, on('2026-12-29')), 'a').name).toBeUndefined()
  })

  it('counts part of a person’s own step only from their own payday', () => {
    const own = amountOf(document, 'ada-spend')
    for (const [date, name] of [['2026-11-27', 'payday'], ['2026-11-30', 'payday'], ['2026-12-01', undefined]] as const) expect([date, names(document, [adas('a', own - 500, on(date))]).a]).toEqual([date, name])
  })

  it('never counts a round-up, a bill, a pair or what someone has said was something else', () => {
    const moves = [into('up', 40, '2026-11-30', { label: 'round-up' }), into('refund', 900, '2026-11-30', { label: 'bill' }), into('other', 900, '2026-11-30', { label: 'other' }), ...bankPair('pair', 'holidays', 'bills', 800, on('2026-11-30')), into('said', 700, '2026-11-30')]
    const said = say(document, 'said', { kind: 'other' })
    expect(names(said, moves)).toEqual({ up: 'round-up', refund: undefined, other: undefined, pair: 'between-pots', said: 'answered' })
    expect(status(said, moves).state).toBe('todo')
  })

  it('counts money from someone’s own pot towards a joint step, and never a joint pot’s towards their own', () => {
    const across = [adas('out', -2000, on('2026-11-30')), into('in', 2000, '2026-11-30', from('ada'))]
    expect(one(document, bank(across), 'in')).toMatchObject({ name: 'payday', planned: step('bills'), otherPotId: 'bills' })
    const back = [into('out', -2000, '2026-11-30'), adas('in', 2000, on('2026-11-30'), from('ada'))]
    expect(one(document, bank(back), 'in')).toMatchObject({ name: 'between-pots', potId: 'bills', otherPotId: 'ada-spend' })
  })

  it('names the exact amount late, unless the next month’s has begun or two steps fit', () => {
    expect(one(document, bank([into('a', bills, '2026-12-08')]), 'a')).toMatchObject({ name: 'payday', planned: step('bills') })
    expect(one(document, bank([into('a', bills, '2026-12-21')]), 'a').planned).toEqual(step('bills', '2027-01'))
    expect(names(document, [into('a', bills - 1, '2026-12-08')])).toEqual({ a: undefined })
  })

  it('asks when two open steps fit, and knows the second once the first is answered', () => {
    // A month ticked the older way: each adult moves their own half into Bills.
    const old = setStepTick(document, '2026-12', 'ada:move:bills', 1, new Date(on('2026-11-27')))
    const forBills = old.budget.items.filter(item => item.spans.some(span => span.starts.destination.kind === 'pot' && span.starts.destination.potId === 'bills'))
    const span = forBills[0]!.spans[0]!
    const starts = { ...span.starts, price: { entryAmountPence: 10000, frequency: 'monthly' as const }, split: { funding: 'equal' as const } }
    delete starts.bill
    old.budget = { ...old.budget, items: [...old.budget.items.filter(item => !forBills.includes(item)), { ...forBills[0]!, spans: [{ ...span, starts, changes: {} }] }] }
    expect(paydaySteps(monthPaydayPlans(old, '2026-12').plans).filter(row => row.kind === 'move' && row.potId === 'bills').map(row => [row.personId, row.amountPence])).toEqual([['ada', 5000], ['ben', 5000]])
    const moves = [into('a', 5000, '2026-11-30'), into('b', 5000, '2026-12-08')]
    expect(asked(old, moves)).toEqual(['a', 'b'])
    // Nor does part of one say which, until there's only one it could be. It waits while more could follow.
    const parts = [into('a', 2000, '2026-11-30'), into('b', 5000, '2026-11-30')]
    expect([asked(old, parts, '2026-12-03'), asked(old, parts, '2026-12-04')]).toEqual([[], ['a', 'b']])
    expect(nameMoves(say(old, 'b', step('bills', '2026-12', 'ben')), bank(parts)).map(move => move.planned)).toEqual([step('bills', '2026-12', 'ada'), undefined])
    expect(nameMoves(old, bank([parts[0]!, into('b', 5000, '2026-12-01')])).map(move => move.planned)).toEqual([step('bills', '2026-12', 'ada'), step('bills', '2026-12', 'ben')])
    expect(offered(old, moves, 'a')).toEqual(expect.arrayContaining([step('bills', '2026-12', 'ada'), step('bills', '2026-12', 'ben')]))
    expect(one(say(old, 'a', step('bills', '2026-12', 'ada')), bank(moves), 'b')).toMatchObject({ name: 'payday', planned: step('bills', '2026-12', 'ben') })
  })

  it('counts the exact amounts when pay comes early, and leaves last month’s step open', () => {
    const early = into('a', bills, '2026-12-22')
    expect(one(document, bank([early]), 'a').planned).toEqual(step('bills', '2027-01'))
    expect(applyBank(document, bank([early], {}, on('2026-12-23')), '2026-12-23').ticks).not.toHaveProperty('2026-12')
    // Earlier still, once the pay is said to be in.
    const sooner = [into('a', bills, '2026-12-19')]
    expect(one(document, bank(sooner), 'a').planned).toEqual(step('bills'))
    expect(one(confirmPay(document, '2027-01', 'ada', new Date(on('2026-12-19')), 'ada'), bank(sooner), 'a').planned).toEqual(step('bills', '2027-01'))
    expect(one(setPayDate(document, '2027-01', 'ada', '2026-12-18'), bank(sooner), 'a').planned).toEqual(step('bills', '2027-01'))
  })

  it('never takes a move between two pots for payday', () => {
    expect(names(document, [...bankPair('pair', 'holidays', 'bills', bills, on('2026-11-27')), ...bankPair('card', 'holidays', 'amex-pot', bills, on('2026-11-27'))])).toEqual({ pair: 'between-pots', card: 'set-aside' })
  })
})

describe('payday money that goes straight back out', () => {
  const document = baselineDocument(), pence = amountOf(document, 'groceries')
  const into = (id: string, at: string, amount = pence) => bankMove(id, 'groceries', amount, at), out = (id: string, at: string, amount = pence) => bankMove(id, 'groceries', -amount, at)
  const made = (from: BudgetDocument, moves: BankMove[]) => stepStatus(applyBank(from, bank(moves), TODAY).ticks?.['2026-12'], 'household:move:groceries', pence).state
  const moves = [into('in', on('2026-11-30')), out('out', on('2026-11-30', '09:05:00'))]

  it('leaves the step to do, and asks only what the money out was, with the step first', () => {
    expect(names(document, moves)).toEqual({ in: undefined, out: undefined })
    expect(made(document, moves)).toBe('todo')
    expect(asked(document, moves)).toEqual(['out'])
    expect(offered(document, moves, 'out')[0]).toEqual(step('groceries'))
  })

  it('leaves it to do once that’s the answer, and has it done after any other', () => {
    const back = say(document, 'out', step('groceries'))
    expect([made(back, moves), asked(back, moves)]).toEqual(['todo', []])
    for (const kind of ['spent', 'outside', 'other'] as const) {
      const said = say(document, 'out', { kind })
      expect([kind, made(said, moves), asked(said, moves)]).toEqual([kind, 'done', []])
    }
  })

  it('takes the money when it’s moved again, once, however it was answered', () => {
    const again = [...moves, into('again', on('2026-12-01'))]
    expect(names(document, again)).toMatchObject({ in: undefined, again: 'payday' })
    for (const from of [document, say(document, 'out', step('groceries'))]) expect(applyBank(from, bank(again), TODAY).ticks!['2026-12']!['household:move:groceries']).toMatchObject({ amountPence: pence, at: on('2026-12-01') })
    expect(made(document, [...again, out('gone', on('2026-12-01', '10:00:00'))])).toBe('todo')
  })

  it('goes for money that arrived in parts, or that someone had said was the step', () => {
    const parts = [into('a', on('2026-11-30'), 1000), into('b', on('2026-11-30', '09:01:00'), pence - 1000)]
    expect([made(document, parts), made(document, [...parts, moves[1]!])]).toEqual(['done', 'todo'])
    expect(asked(document, [...parts, moves[1]!])).toEqual(['out'])
    const late = [into('in', on('2026-12-05'), 2000), out('out', on('2026-12-05', '10:00:00'), 2000)], said = say(document, 'in', step('groceries'))
    expect(made(said, late.slice(0, 1))).not.toBe('todo')
    expect([made(said, late), asked(said, late)]).toEqual(['todo', ['out']])
    expect(made(say(said, 'out', step('groceries')), late)).toBe('todo')
  })

  it('goes for part of the step’s money too, and leaves what else it has had', () => {
    const part = [into('a', on('2026-11-30'), 5000), into('b', on('2026-11-30', '10:00:00'), 2000), out('out', on('2026-11-30', '11:00:00'), 2000)]
    expect(names(document, part)).toEqual({ a: 'payday', b: undefined, out: undefined })
    expect(applyBank(document, bank(part), TODAY).ticks!['2026-12']!['household:move:groceries']).toMatchObject({ amountPence: 5000 })
    expect([asked(document, part), offered(document, part, 'out')[0]]).toEqual([['out'], step('groceries')])
    expect(applyBank(say(document, 'out', { kind: 'spent' }), bank(part), TODAY).ticks!['2026-12']!['household:move:groceries']).toMatchObject({ amountPence: 7000 })
  })

  it('needs no question when it went back to the pot it came from', () => {
    const across = [adas('from', -pence, on('2026-11-30')), into('in', on('2026-11-30', '09:02:00'))].map(move => move.pence > 0 ? { ...move, ...from('ada') } : move)
    expect(made(document, across)).toBe('done')
    const back = [...across, out('out', on('2026-11-30', '10:00:00')), adas('home', pence, on('2026-11-30', '10:01:00'), from('ada'))]
    const data = bank(back)
    expect(one(document, data, 'home')).toMatchObject({ potId: 'groceries', otherPotId: 'ada-spend', name: 'between-pots' })
    expect([made(document, back), asked(document, back)]).toEqual(['todo', []])
  })

  it('leaves the step done for another amount, or money out days later', () => {
    expect(made(document, [moves[0]!, out('out', on('2026-11-30', '09:05:00'), pence - 100)])).toBe('done')
    expect(made(document, [moves[0]!, out('out', on('2026-12-03'))])).toBe('done')
  })
})

describe('the card’s pot', () => {
  it('takes any money from a pot or the main balance, and still does when another purchase is sorted', () => {
    const rows = [bought('shop', '2026-12-03', 4000, pot('groceries'))]
    const moves = [bankMove('main', 'amex-pot', 1234, on('2026-12-05')), ...bankPair('pair', 'groceries', 'amex-pot', 4100, on('2026-12-05'))]
    for (const document of [withCard(rows), withCard([...rows, bought('more', '2026-12-04', 1234, pot('groceries'))])]) expect(names(document, moves)).toEqual({ main: 'set-aside', pair: 'set-aside' })
  })

  it('names refunds going back to a linked pot, and asks about money out to the main balance', () => {
    const document = withCard([bought('sofa', '2026-12-03', 5000, { kind: 'account', accountId: 'joint' }), bought('refund', '2026-12-06', -1600, { kind: 'account', accountId: 'joint' })])
    expect(names(document, bankPair('back', 'amex-pot', 'groceries', 999, on('2026-12-07')))).toEqual({ back: 'set-aside' })
    const moves = [bankMove('in', 'amex-pot', 5000, on('2026-12-04')), bankMove('out', 'amex-pot', -1600, on('2026-12-07'))], data = bank(moves, { 'amex-pot': 3400 })
    expect(asked(document, moves)).toEqual(['out'])
    expect(kinds(offered(document, moves, 'out'))).toEqual(['refund-back', 'extra-out', 'outside', 'other'])
    const before = applyBank(document, data, TODAY), after = applyBank(say(document, 'out', { kind: 'refund-back' }), data, TODAY)
    expect([movesModel(before, TODAY).backPence, movesModel(after, TODAY).backPence]).toEqual([1600, 0])
    for (const { id } of document.budget.pots) expect(potSum(after, id, '2026-12', TODAY).carriedOverPence).toBe(potSum(before, id, '2026-12', TODAY).carriedOverPence)
  })

  it('knows Ben’s money when it comes through the joint main balance', () => {
    const document = withCard([bought('sofa', '2026-12-03', 8000, { kind: 'account', accountId: 'joint' })])
    const moves = [bankMove('ben', 'amex-pot', 6000, on('2026-12-05'), { sentBy: 'ada', afterPaymentIn: true, paymentInBy: 'ben' })]
    expect(names(document, moves)).toEqual({ ben: 'covered-by-tick' })
    const next = applyBank(document, bank(moves, { 'amex-pot': 6000 }), TODAY)
    expect(setAsideCheck(next, 'amex', TODAY)).toMatchObject({ waitingForTick: [{ personId: 'ben', pence: 6000 }], toMovePence: 8000 })
    // Paid in by nobody North knows: asked.
    const { paymentInBy, ...unknown } = moves[0]!
    expect(paymentInBy).toBe('ben')
    expect(asked(document, [unknown])).toEqual(['ben'])
  })

  it('holds money sent where North can’t see against the adult with nothing linked, whoever moved it', () => {
    const document = say(withCard([]), 'out', { kind: 'outside' })
    const next = applyBank(document, bank([bankMove('out', 'amex-pot', -1600, on('2026-12-07'), { sentBy: 'ada' })], { 'amex-pot': 0 }), TODAY)
    expect(next.card!.movedAhead!.people).toEqual([{ personId: 'ben', pence: -1600 }])
  })
})

describe('money that goes to the card’s pot by way of the main balance', () => {
  const at = (day: number, time = '09:00:00') => on(`2026-12-${String(day).padStart(2, '0')}`, time)
  const out = (id: string, when: string, potId = 'groceries', pence = 5000) => bankMove(id, potId, -pence, when), into = (id: string, when: string, pence = 5000, more: Partial<BankMove> = {}) => bankMove(id, 'amex-pot', pence, when, more)
  const document = withCard([bought('shop', '2026-12-03', 5000, pot('groceries'))])
  const shown = (from: BudgetDocument, moves: BankMove[], today = TODAY) => applyBank(from, bank(moves, { 'amex-pot': 5000 }), today)
  const left = (from: BudgetDocument, moves: BankMove[]) => toMove(shown(from, moves), 'amex', undefined, TODAY).map(row => [row.transaction.id, row.pence])
  const both = [out('out', at(5)), into('in', at(6))]

  it('is one move from that pot, up to 24 hours later', () => {
    for (const second of [at(5), at(5, '09:05:00'), at(6, '08:00:00'), at(6)]) expect(nameMoves(document, bank([out('out', at(5)), into('in', second)]))).toMatchObject([{ key: 'in', name: 'set-aside', potId: 'groceries', otherPotId: 'amex-pot', pence: -5000, at: second }])
    expect([left(document, both), asked(document, both)]).toEqual([[], []])
    expect(setAsideCheck(shown(document, both), 'amex', TODAY)).toMatchObject({ state: 'matches', shouldHoldPence: 5000 })
    expect(shown(document, both).card).not.toHaveProperty('movedAhead')
    // The same as moving it from one pot to the other.
    expect(toMove(shown(document, both), 'amex', undefined, TODAY)).toEqual(toMove(shown(document, bankPair('pair', 'groceries', 'amex-pot', 5000, at(6))), 'amex', undefined, TODAY))
  })

  it.each([
    ['later than that', [out('out', at(5)), into('in', at(6, '09:00:01'))]],
    ['the other way round', [into('in', at(5)), out('out', at(5, '09:01:00'))]],
    ['another amount', [out('out', at(5)), into('in', at(5, '09:05:00'), 4999)]],
    ['another account', [out('out', at(5)), into('in', at(5, '09:05:00'), 5000, { sourceAccountId: 'elsewhere' })]],
    ['after one nobody made', [{ ...out('out', at(5)), label: 'other' as const }, into('in', at(5, '09:05:00'))]],
    ['the salary sorter', [out('out', at(5)), into('in', at(5, '09:05:00'), 5000, { label: 'salary-sorter' })]],
  ])('is two moves when the second is %s, and the main balance’s money is its own', (_, moves) => {
    expect(names(document, moves)).toEqual({ in: 'set-aside', out: undefined })
    expect([left(document, moves), asked(document, moves)]).toEqual([[['shop', 5000]], ['out']])
    expect(shown(document, moves).card!.movedAhead!.from).toMatchObject([{ source: { kind: 'account', accountId: 'joint' } }])
  })

  it('leaves Ben’s money passing through as his', () => {
    const moves = [out('out', at(5)), into('in', at(5, '09:05:00'), 5000, { afterPaymentIn: true, paymentInBy: 'ben' })]
    expect(names(document, moves)).toEqual({ out: undefined, in: 'covered-by-tick' })
  })

  it('leaves what the main balance owed as its own', () => {
    const sofa = withCard([bought('sofa', '2026-12-03', 5000, { kind: 'account', accountId: 'joint' })])
    expect(one(sofa, bank([into('in', at(5))]), 'in')).toMatchObject({ name: 'set-aside', potId: 'amex-pot' })
    expect(left(sofa, [into('in', at(5))])).toEqual([])
  })

  it('asks when more than one could be either half', () => {
    const two = [out('a', at(5)), out('b', at(5, '10:00:00'), 'bills'), into('in', at(6, '08:00:00'))]
    expect([names(document, two), asked(document, two, '2026-12-06')]).toEqual([{ a: undefined, b: undefined, in: 'set-aside' }, ['a', 'b']])
    expect(left(document, two)).toEqual([['shop', 5000]])
    // The card's pot is offered, though the money reached it the next day, and choosing it counts the money once.
    const answer: MoveAnswer = { kind: 'between-pots', otherPotId: 'amex-pot' }, said = say(document, 'a', answer)
    expect(offered(document, two, 'a')).toContainEqual(answer)
    expect([left(said, two), asked(said, two)]).toEqual([[], ['b']])
    expect(shown(said, two).card).not.toHaveProperty('movedAhead')
    // Said to be something else, it isn't in doubt for the other.
    expect(names(say(document, 'b', { kind: 'spent' }), two)).toEqual({ b: 'answered', in: 'set-aside' })
    const again = [out('out', at(5)), into('one', at(5, '09:05:00')), into('two', at(5, '09:10:00'))]
    expect([names(document, again), asked(document, again)]).toEqual([{ out: undefined, one: 'set-aside', two: 'set-aside' }, ['out']])
  })

  it('isn’t a round trip back to the pot', () => {
    const back = bankMove('back', 'groceries', 5000, at(5, '12:00:00'))
    expect(names(document, [out('out', at(5)), back])).toEqual({ out: undefined, back: undefined })
    const main = [out('out', at(5)), back, into('in', at(5, '13:00:00'))]
    expect([names(document, main), left(document, main)]).toEqual([{ out: undefined, back: undefined, in: 'set-aside' }, [['shop', 5000]]])
  })

  it('doesn’t ask what the first was while the second could still come, then asks once', () => {
    const first = [out('out', at(5))], when = (readAt: string, today: string) => unnamedMoves(document, bank(first, {}, readAt), today).map(move => move.key)
    expect([when(at(5, '20:00:00'), '2026-12-05'), when(at(6, '08:59:00'), '2026-12-06'), when(at(6), '2026-12-06')]).toEqual([[], [], ['out']])
    // A bank that hasn't been read since doesn't put it off for good.
    expect([when(at(5, '20:00:00'), '2026-12-06'), when(at(5, '20:00:00'), '2026-12-07')]).toEqual([[], ['out']])
    // Until then the card's money is still to move.
    expect(left(document, first)).toEqual([['shop', 5000]])
    // Money from a pot with nowhere to go on to waits only for the next reading.
    const alone = { ...bank(first, {}, at(5, '09:11:00')) }
    alone.links = alone.links.filter(link => link.potId === 'groceries')
    expect(unnamedMoves(document, alone, '2026-12-05')).toHaveLength(1)
  })

  it('keeps an answer already given, and takes the name over one it had learned', () => {
    const said = say(document, 'out', { kind: 'spent' })
    expect([names(said, both), left(said, both)]).toEqual([{ out: 'answered', in: 'set-aside' }, [['shop', 5000]]])
    const before = [out('one', at(1)), out('two', at(3))], learned = say(say(document, 'one', { kind: 'spent' }), 'two', { kind: 'spent' })
    expect(one(learned, bank([...before, both[0]!]), 'out')).toMatchObject({ name: 'answered', learned: true })
    expect(one(learned, bank([...before, ...both]), 'in')).toMatchObject({ name: 'set-aside', potId: 'groceries' })
  })

  it('stays as it was when another purchase is sorted', () => {
    for (const row of [bought('more', '2026-12-04', 5000, pot('bills')), bought('sofa', '2026-12-04', 5000, { kind: 'account', accountId: 'joint' })]) expect(nameMoves(withRow(document, row), bank(both))).toEqual(nameMoves(document, bank(both)))
  })

  it('leaves a payday step done when some of its money goes on to the card’s pot', () => {
    const moves = [bankMove('pay', 'groceries', amountOf(document, 'groceries'), on('2026-11-30')), out('out', on('2026-11-30', '10:00:00')), into('in', on('2026-11-30', '10:05:00'))]
    expect(names(document, moves)).toEqual({ pay: 'payday', in: 'set-aside' })
  })
})

describe('money sent from another account', () => {
  const document = baselineDocument()
  it('is one move from Ada’s pot, straight there or by way of the joint main balance', () => {
    const out = adas('out', -4000, on('2026-12-05'), { sentBy: 'ada' })
    for (const more of [from('ada'), { sentBy: 'ada', afterPaymentIn: true, paymentInBy: 'ada' }]) {
      const data = bank([out, bankMove('in', 'groceries', 4000, on('2026-12-05', '09:03:00'), more)])
      expect(nameMoves(document, data)).toMatchObject([{ key: 'in', name: 'between-pots', potId: 'ada-spend', otherPotId: 'groceries', pence: -4000 }])
      expect(unnamedMoves(document, data, TODAY)).toEqual([])
      expect(applyBank(document, data, TODAY).card!.potMoves).toMatchObject([{ from: pot('ada-spend'), to: pot('groceries'), pence: 4000 }])
    }
    // Distracted half way, it's still one.
    expect(names(document, [out, bankMove('in', 'groceries', 4000, on('2026-12-06'), from('ada'))])).toEqual({ in: 'between-pots' })
    // Too long before, or not known to be hers: two moves.
    expect(asked(document, [out, bankMove('in', 'groceries', 4000, on('2026-12-06', '09:00:01'), from('ada'))])).toEqual(['out', 'in'])
    expect(asked(document, [out, bankMove('in', 'groceries', 4000, on('2026-12-05', '09:03:00'))])).toEqual(['out', 'in'])
  })

  it('asks once when it’s asked about, of either adult', () => {
    const moves = [adas('out', -4000, on('2026-12-05')), bankMove('in', 'groceries', 4000, on('2026-12-05', '09:03:00'), from('ada'))]
    const said = say(document, 'in', { kind: 'ask' }), [move] = unnamedMoves(said, bank(moves), TODAY)
    expect(asked(said, moves)).toEqual(['in'])
    expect(askedOf(document, move!)).toEqual(['ada', 'ben'])
    expect(kinds(offered(said, moves, 'in'))).toEqual(expect.arrayContaining(['between-pots', 'other']))
  })

  it('makes a payday step, at the amount that arrived', () => {
    const bills = amountOf(document, 'bills')
    const data = bank([adas('out', 4000 - bills, on('2026-11-27')), bankMove('in', 'bills', bills - 4000, on('2026-11-27', '09:03:00'), from('ada')), bankMove('rest', 'bills', 4000, on('2026-11-28'))])
    expect(applyBank(document, data, TODAY).ticks!['2026-12']!['household:move:bills']).toMatchObject({ amountPence: bills })
  })

  it('stands on Ben’s own tick when it’s his', () => {
    expect(names(document, [bankMove('in', 'groceries', 4000, on('2026-12-05'), from('ben')), bankMove('through', 'groceries', 4100, on('2026-12-05'), { afterPaymentIn: true, paymentInBy: 'ben' })])).toEqual({ in: 'covered-by-tick', through: 'covered-by-tick' })
  })

  it('stands on Ben’s own tick when it left a pot of his that nobody can see', () => {
    const card = withCard([bought('coat', '2026-12-03', 6000, pot('ben-spend'))]), half = (sender: object) => bankMove('half', 'amex-pot', 6000, on('2026-12-05'), { pairId: 'p', ...sender })
    expect([names(card, [half(from('ben'))]), asked(card, [half(from('ben'))])]).toEqual([{ p: 'covered-by-tick' }, []])
    expect(setAsideCheck(applyBank(card, bank([half(from('ben'))], { 'amex-pot': 6000 }), TODAY), 'amex', TODAY)).toMatchObject({ waitingForTick: [{ personId: 'ben', pence: 6000 }], toMovePence: 6000 })
    // Ada's own pot that isn't linked, one in the joint account, and nobody North knows: asked.
    for (const sender of [from('ada'), { sentBy: 'ben' }, { fromOtherAccount: true }]) expect(asked(card, [half(sender)])).toEqual(['p'])
    expect(names(card, bankPair('whole', 'groceries', 'amex-pot', 4100, on('2026-12-05')).map(row => ({ ...row, ...row.pence > 0 ? from('ada') : {} })))).toEqual({ whole: 'set-aside' })
  })

  it('takes in the pots it was gathered from', () => {
    const card = withCard([bought('book', '2026-12-03', 4000, pot('ada-spend')), bought('gift', '2026-12-04', 2500, { kind: 'account', accountId: 'ada' })])
    card.budget.pots.push({ id: 'ada-gifts', name: 'Gifts', accountId: 'ada' })
    const moves = [adas('a', -4000, on('2026-12-05')), adas('b', -2500, on('2026-12-05', '09:01:00'), {}, 'ada-gifts'), bankMove('across', 'amex-pot', 6500, on('2026-12-05', '09:04:00'), from('ada'))]
    const data = bank(moves, { 'amex-pot': 6500 })
    data.links.push({ ...data.links[0]!, potId: 'ada-gifts', sourceId: 'source-ada-gifts' })
    data.readings.push({ sourceId: 'source-ada-gifts', ...reading(100, NOW) })
    expect(nameMoves(card, data)).toMatchObject([{ key: 'across', name: 'set-aside', pence: 6500 }])
    expect(unnamedMoves(card, data, TODAY)).toEqual([])
    const next = applyBank(card, data, TODAY)
    expect(toMove(next, 'amex', undefined, TODAY)).toEqual([])
    expect(setAsideCheck(next, 'amex', TODAY)).toMatchObject({ state: 'matches' })
    // More left the pots than arrived: that isn't what they were for.
    const more = { ...data, moves: [adas('c', -9000, on('2026-12-05')), ...moves.slice(1)] }
    expect(unnamedMoves(card, more, TODAY).map(move => move.key)).toEqual(['c', 'b'])
  })

  it('doesn’t choose between two pots it could have come from', () => {
    const card = withCard([])
    card.budget.pots.push({ id: 'ada-gifts', name: 'Gifts', accountId: 'ada' })
    const data = bank([adas('a', -4000, on('2026-12-05')), adas('b', -4000, on('2026-12-05', '09:01:00'), {}, 'ada-gifts'), bankMove('in', 'groceries', 4000, on('2026-12-05', '09:03:00'), from('ada'))])
    data.links.push({ ...data.links[0]!, potId: 'ada-gifts', sourceId: 'source-ada-gifts' })
    expect(unnamedMoves(card, data, TODAY).map(move => move.key)).toEqual(['a', 'b', 'in'])
  })

  it('doesn’t choose between two it could have become, or take one for part of another', () => {
    const moves = [adas('out', -4000, on('2026-12-05')), bankMove('one', 'groceries', 4000, on('2026-12-05', '09:03:00'), from('ada')), bankMove('two', 'bills', 4000, on('2026-12-05', '09:04:00'), from('ada'))]
    expect(asked(document, moves)).toEqual(['out', 'one', 'two'])
  })
})

describe('asking', () => {
  const document = baselineDocument(), cash = (id: string, date: string, pence = 3000) => bankMove(id, 'groceries', -pence, on(date))

  it('is only for what matches nothing, and offers only what fits', () => {
    const moves = [cash('cash', '2026-12-05'), ...bankPair('pair', 'groceries', 'holidays', 700, on('2026-12-05')), bankMove('up', 'groceries', 5, on('2026-12-05'), { label: 'round-up' })]
    expect(asked(document, moves)).toEqual(['cash'])
    expect(kinds(offered(document, moves, 'cash'))).toEqual(['spent', 'from-carry-over', 'outside', 'other'])
    expect(kinds(offered(document, [bankMove('half', 'groceries', -3000, on('2026-12-05'), { pairId: 'p' })], 'p'))).toEqual(['untracked-pot', 'other'])
    // Bills carries over by itself, so there's nothing carried over to take it from.
    expect(kinds(offered(document, [bankMove('b', 'bills', -3000, on('2026-12-05'))], 'b'))).toEqual(['spent', 'outside', 'other'])
    expect(askedOf(document, one(document, bank(moves), 'cash'))).toEqual(['ada', 'ben'])
    expect(askedOf(document, one(document, bank([adas('own', -100, on('2026-12-05'))]), 'own'))).toEqual(['ada'])
  })

  it('learns from the last two, for the same pot and amount', () => {
    const moves = [cash('a', '2026-12-01'), cash('b', '2026-12-03'), cash('c', '2026-12-05'), cash('d', '2026-12-05', 3500), bankMove('e', 'holidays', -3000, on('2026-12-06'))]
    for (const kind of ['spent', 'other'] as const) {
      const said = say(say(document, 'a', { kind }), 'b', { kind })
      expect(asked(said, moves)).toEqual(['d', 'e'])
      expect(one(said, bank(moves), 'c')).toMatchObject({ name: 'answered', answer: { kind }, learned: true })
      // Undo asks after all.
      expect(asked(say(said, 'c', { kind: 'ask' }), moves)).toEqual(['c', 'd', 'e'])
    }
    expect(asked(say(say(document, 'a', { kind: 'spent' }), 'b', { kind: 'other' }), moves)).toEqual(['c', 'd', 'e'])
    expect(spentOutside(applyBank(say(say(document, 'a', { kind: 'spent' }), 'b', { kind: 'spent' }), bank(moves.slice(0, 3)), TODAY), 'groceries')).toBe(9000)
  })

  it('offers any other answer first the next time', () => {
    const said = say(say(document, 'a', { kind: 'outside' }), 'b', { kind: 'outside' }), moves = [cash('a', '2026-12-01'), cash('b', '2026-12-03'), cash('c', '2026-12-05')]
    expect(asked(said, moves)).toEqual(['c'])
    expect(kinds(offered(said, moves, 'c'))).toEqual(['outside', 'spent', 'from-carry-over', 'other'])
  })

  it('leaves out anything from before the pot was linked', () => {
    expect(asked(document, [cash('before', '2026-10-30'), { ...cash('agreed', '2026-10-31', 200), accepted: true }])).toEqual([])
  })

  it('waits for the bank’s next reading before asking about a move just made', () => {
    const data = bank([bankMove('a', 'groceries', 3000, on(TODAY, '19:55:00'))])
    expect(unnamedMoves(document, data, TODAY)).toEqual([])
    expect(unnamedMoves(document, data, '2026-12-10')).toHaveLength(1)
    expect(unnamedMoves(document, bank(data.moves, {}, on(TODAY, '20:06:00')), TODAY)).toHaveLength(1)
  })

  it('takes one answer for both sides of a move between two pots', () => {
    const moves = [bankMove('out', 'groceries', -900, on('2026-12-05')), bankMove('in', 'holidays', 900, on('2026-12-05', '15:00:00')), bankMove('other-day', 'bills', 900, on('2026-12-06'))]
    expect(asked(document, moves)).toEqual(['out', 'in', 'other-day'])
    const answer: MoveAnswer = { kind: 'between-pots', otherPotId: 'holidays' }
    expect(offered(document, moves, 'out').filter(row => row.kind === 'between-pots')).toEqual([answer])
    const said = say(document, 'out', answer)
    expect(asked(said, moves)).toEqual(['other-day'])
    const expected = [{ from: pot('groceries'), to: pot('holidays'), pence: 900 }]
    expect(applyBank(said, bank(moves), TODAY).card!.potMoves).toMatchObject(expected)
    // Both adults answering makes one move too.
    const twice = applyBank(say(said, 'in', { kind: 'between-pots', otherPotId: 'groceries' }), bank(moves), TODAY).card!.potMoves
    expect(twice).toMatchObject(expected)
    expect(twice).toHaveLength(1)
  })

  it('makes it the card’s money when the other pot is the card’s', () => {
    const card = withCard([bought('shop', '2026-12-03', 4000, pot('groceries'))])
    // It reached the card's pot first, so North can't tell by itself.
    const moves = [bankMove('in', 'amex-pot', 4000, on('2026-12-05')), bankMove('out', 'groceries', -4000, on('2026-12-05', '09:20:00'))], answer: MoveAnswer = { kind: 'between-pots', otherPotId: 'amex-pot' }
    expect(offered(card, moves, 'out')).toContainEqual(answer)
    const next = applyBank(say(card, 'out', answer), bank(moves, { 'amex-pot': 4000 }), TODAY)
    expect(setAsideCheck(next, 'amex', TODAY)).toMatchObject({ state: 'matches', toMovePence: 0 })
    expect(next.card).not.toHaveProperty('movedAhead')
  })
})

describe.each([['ordinary pots', baselineDocument], ['a main pot', () => baselineWithMainPot('bills')]] as const)('answering, with %s', (_, make) => {
  const document = make(), moves = [bankMove('out', 'groceries', -900, on('2026-12-05')), bankMove('in', 'holidays', 900, on('2026-12-05')), bankMove('late', 'holidays', 1000, on('2026-12-08'))]
  const expected = (potId: string) => potSum(applyBank(document, bank([]), TODAY), potId, '2026-12', TODAY).expectedPence!
  const data = bank(moves, { groceries: expected('groceries') - 900, holidays: expected('holidays') + 900 })
  const balances = (from: BudgetDocument) => from.budget.pots.map(row => potBalance(from, row.id, TODAY).balancePence)
  const gap = (from: BudgetDocument, potId: string) => potSum(from, potId, '2026-12', TODAY).notExplainedPence
  const answered = (key: string, answer: MoveAnswer) => applyBank(say(document, key, answer), data, TODAY)

  it('changes no balance, whatever the answer', () => {
    const before = balances(applyBank(document, data, TODAY))
    for (const move of unnamedMoves(document, data, TODAY)) for (const answer of answersFor(move, applyBank(document, data, TODAY), data, TODAY)) expect([answer, balances(answered(move.key, answer))]).toEqual([answer, before])
  })

  it('explains what it can, and shows the rest as explained', () => {
    const before = applyBank(document, data, TODAY)
    expect([gap(before, 'groceries'), gap(before, 'holidays')]).toEqual([-900, 900])
    const between = answered('out', { kind: 'between-pots', otherPotId: 'holidays' })
    expect([gap(between, 'groceries'), gap(between, 'holidays')]).toEqual([0, 0])
    expect(gap(answered('out', { kind: 'from-carry-over' }), 'groceries')).toBe(0)
    for (const [kind, reason] of [['spent', 'spent-outside'], ['other', 'other']] as const) {
      const next = answered('out', { kind }), hand = checkPotBalance(document, 'groceries', expected('groceries') - 900, new Date(NOW), { reason, ...kind === 'spent' ? { short: { pence: 900, alreadyOut: {} } } : {} })
      expect(gap(next, 'groceries')).toBe(-900)
      expect(checkedOf(next, 'groceries')).toMatchObject({ reason })
      expect(potSum(next, 'groceries', '2026-12', TODAY)).toEqual(potSum(hand, 'groceries', '2026-12', TODAY))
      expect(spentOutside(next, 'groceries')).toBe(spentOutside(hand, 'groceries'))
    }
  })

  it('marks a step done at the bank’s amount', () => {
    expect(answered('late', step('holidays')).ticks!['2026-12']!['household:move:holidays']).toEqual({ amountPence: 1000, at: on('2026-12-08'), by: 'bank:made-up' })
  })

  it('is saved with the budget, and nothing else is', () => {
    const said = say(document, 'out', { kind: 'spent' }), back = withoutBank(said, applyBank(said, data, TODAY))
    expect(back).toStrictEqual(said)
    expect(decodeBudgetDocument(JSON.parse(JSON.stringify(back)))).toEqual(said)
  })
})

it('names the same in any order, read twice, and with or without the records it makes', () => {
  const document = say(baselineDocument(), 'cash', { kind: 'spent' }), bills = amountOf(document, 'bills')
  const data = bank([
    bankMove('pay', 'bills', bills, on('2026-11-27')), bankMove('paid', 'amex-pot', -BILL_PENCE, on('2026-12-05')), bankMove('cash', 'groceries', -3000, on('2026-12-05')), bankMove('main', 'amex-pot', 700, on('2026-12-05')),
    ...bankPair('pair', 'groceries', 'holidays', 700, on('2026-12-05')), ...bankPair('card', 'groceries', 'amex-pot', 6240, on('2026-12-06')), adas('out', -400, on('2026-12-06')), bankMove('in', 'groceries', 400, on('2026-12-06', '09:01:00'), from('ada')), bankMove('what', 'bills', -55, on('2026-12-07')),
  ])
  const first = nameMoves(document, data)
  expect(first.filter(move => !move.name).map(move => move.key)).toEqual(['what'])
  expect(nameMoves(document, { ...data, moves: [...data.moves].reverse().concat(data.moves) })).toEqual(first)
  expect(nameMoves(applyBank(document, data, TODAY), data)).toEqual(first)
})

it('keeps every move once, and names the same, for any mix of them', () => {
  let seed = 41226
  const random = (below: number) => { seed = seed * 48271 % 2147483647; return Math.floor(seed / 2147483647 * below) }
  const answers: MoveAnswer[] = [{ kind: 'spent' }, { kind: 'other' }, { kind: 'ask' }, { kind: 'outside' }, { kind: 'from-carry-over' }, { kind: 'between-pots', otherPotId: 'holidays' }, { kind: 'between-pots', otherPotId: 'amex-pot' }, step('bills')]
  const seen = new Set<string | undefined>()
  for (let round = 0; round < 40; round++) {
    let document = round % 2 ? baselineDocument() : baselineWithMainPot('bills')
    const moves = Array.from({ length: 14 }, (_, index) => {
      // Few days and amounts, so that many could be the same thing.
      const id = `m${index}`, at = new Date(Date.parse(on('2026-11-25')) + random(9) * 86_400_000 + random(6) * 240_000).toISOString(), pence = [3000, 4000, amountOf(baselineDocument(), 'bills'), BILL_PENCE][random(4)]!, potId = POTS[random(5)]!, kind = random(6)
      if (!random(3)) document = say(document, id, answers[random(answers.length)]!)
      const label = (['person', 'person', 'salary-sorter', 'bill'] as const)[random(4)]!
      if (!kind) return bankPair(id, 'groceries', ['holidays', 'amex-pot'][random(2)]!, pence, at)
      if (kind < 3) return [adas(id, -pence, at)]
      return [bankMove(id, potId, kind === 3 ? -pence : pence, at, { label, sourceAccountId: potId === 'ada-spend' ? 'ada-account' : 'account', ...kind === 4 ? from(random(3) ? 'ada' : 'ben') : kind === 5 && random(2) ? { afterPaymentIn: true, paymentInBy: 'ada' } : {} })]
    }).flat()
    const data = bank(moves), first = nameMoves(document, data)
    for (const move of first) seen.add(move.name)
    expect(first.flatMap(move => move.moves.map(row => row.providerId)).sort()).toEqual(moves.map(row => row.providerId).sort())
    expect(nameMoves(document, { ...data, moves: [...moves].reverse().concat(moves) })).toEqual(first)
    const applied = applyBank(document, data, TODAY)
    expect([round, nameMoves(applied, data)]).toEqual([round, first])
    expect(withoutBank(document, applied)).toStrictEqual(document)
  }
  expect([...seen].sort()).toEqual(['answered', 'between-pots', 'bill', 'covered-by-tick', 'pay-card', 'payday', 'set-aside', undefined])
})

// One run of 150, in batches that each start where the last one ends, so a slow CI runner stays well inside Vitest's 5 seconds for each.
const seen = { joined: 0, doubted: 0, part: 0, over: 0 }
it.each([23122, 880012499, 1408928182, 1365717292, 1790812915])('counts payday money and money by way of the main balance once each, for any mix of them (from %i)', from => {
  let seed = from
  const random = (below: number) => { seed = seed * 48271 % 2147483647; return Math.floor(seed / 2147483647 * below) }
  const DAY = 86_400_000, INTO = ['bills', 'groceries', 'holidays']
  for (let round = 0; round < 30; round++) {
    const document = withCard([0, 1, 2, 3].map(index => bought(`t${index}`, `2026-12-0${index + 1}`, [3000, 4000, 700][random(3)]!, random(4) ? pot(INTO[random(3)]!) : { kind: 'account', accountId: 'joint' })))
    const moves = Array.from({ length: 1 + random(9) }, (_, index): BankMove[] => {
      const id = `m${index}`, start = Date.parse(on('2026-11-25')) + random(13 * 24 * 60) * 60_000, time = (after = 0) => new Date(start + after).toISOString(), pence = [3000, 4000][random(2)]!, potId = INTO[random(3)]!
      switch (random(5)) {
        case 0: return [bankMove(`${id}-out`, potId, -pence, time()), bankMove(id, 'amex-pot', pence, time(random(26) * 3_600_000))]
        case 1: return [bankMove(id, 'amex-pot', pence, time())]
        case 2: return [bankMove(id, potId, -pence, time())]
        default: return [bankMove(id, potId, random(3) ? pence : amountOf(document, potId) - 1000, time())]
      }
    }).flat().filter(move => Date.parse(move.at) <= Date.parse(NOW))
    const data = bank(moves), found = nameMoves(document, data), next = applyBank(document, data, TODAY), ms = (move: BankMove) => Date.parse(move.at)
    expect(nameMoves(document, { ...data, moves: [...moves].reverse().concat(moves) })).toEqual(found)
    expect(nameMoves(withRow(withRow(document, bought('more', '2026-12-02', 3000, pot(INTO[random(3)]!))), bought('sofa', '2026-12-02', 4000, { kind: 'account', accountId: 'joint' })), data)).toEqual(found)

    // The two halves are one move when, and only when, each fits nothing else.
    const cameBack = (out: BankMove, by: number) => moves.some(row => row.sourcePotId === out.sourcePotId && row.pence === -out.pence && ms(row) >= ms(out) && ms(row) <= Math.min(by, ms(out) + DAY))
    const fits = (out: BankMove, into: BankMove) => out.pence < 0 && into.sourcePotId === 'source-amex-pot' && into.pence === -out.pence && ms(into) >= ms(out) && ms(into) - ms(out) <= DAY && !cameBack(out, ms(into))
    const pairs = moves.flatMap(out => { const ends = moves.filter(into => fits(out, into)); return ends.length === 1 && moves.filter(other => fits(other, ends[0]!)).length === 1 ? [`${out.providerId} ${ends[0]!.providerId}`] : [] })
    expect(found.filter(move => move.otherPotId).map(move => move.moves.map(row => row.providerId).join(' ')).sort()).toEqual(pairs.sort())
    seen.joined += pairs.length
    seen.doubted += moves.filter(out => !pairs.some(pair => pair.startsWith(`${out.providerId} `)) && moves.some(into => fits(out, into))).length

    // Every penny that reached the card's pot is on a purchase or held for one, whichever pot it's from.
    const reached = moves.filter(move => move.sourcePotId === 'source-amex-pot').reduce((sum, move) => sum + move.pence, 0)
    const recorded = (next.card!.moves ?? []).flatMap(move => move.transactions).flatMap(row => row.lines).reduce((sum, line) => sum + line.amountPence, 0)
    expect(recorded + (next.card!.movedAhead?.from ?? []).reduce((sum, row) => sum + row.pence, 0)).toBe(reached)
    for (const { id } of document.budget.pots) if (POTS.includes(id)) expect(potBalance(next, id, TODAY).balancePence).toBe(50000)

    // A step has all that went in on payday, up to what fills it, less what went straight back out.
    for (const potId of INTO) {
      const isOn = (move: BankMove) => move.sourcePotId === `source-${potId}` && move.pence > 0 && localDate(new Date(move.at)) >= '2026-11-27' && localDate(new Date(move.at)) <= '2026-12-03'
      const status = stepStatus(next.ticks?.['2026-12'], `household:move:${potId}`, amountOf(document, potId))
      if (moves.some(move => move.sourcePotId === `source-${potId}` && move.pence < 0)) continue
      const open = found.filter(move => move.moves.some(isOn) && !move.name)
      if (status.state !== 'done') expect(open).toEqual([])
      if (status.state === 'changed') { seen.part++; expect(status.tickedPence).toBeGreaterThanOrEqual(moves.filter(isOn).reduce((sum, move) => sum + move.pence, 0)) }
      if (status.state === 'done' && status.tickedPence! > amountOf(document, potId)) seen.over++
    }
    expect(withoutBank(document, next)).toStrictEqual(document)
  }
})
it('met enough of each', () => {
  expect(Object.entries(seen).filter(([, count]) => count < 3)).toEqual([])
})

describe('saved answers', () => {
  const read = (value: unknown) => decodeBudgetDocument({ ...JSON.parse(JSON.stringify(baselineDocument())), bankMoveAnswers: value })
  it('keeps the good ones and drops the rest, never the budget', () => {
    const good = { 'made-up:a': { kind: 'spent' }, 'made-up:b': { kind: 'between-pots', otherPotId: 'gone' }, 'made-up:c': step('bills'), 'made-up:d': { kind: 'planned', statementKey: BILL } }
    const bad = { 'made-up:e': { kind: 'dream' }, 'made-up:f': { kind: 'between-pots' }, 'made-up:g': { kind: 'planned', month: '2026-13', stepKey: 'ada:move:bills' }, 'made-up:h': { kind: 'planned', month: '2026-12', stepKey: 'bills' }, 'made-up:i': { kind: 'planned', statementKey: 'amex' }, 'made-up:j': null, nokey: { kind: 'spent' } }
    expect(read({ ...good, ...bad })!.bankMoveAnswers).toEqual(good)
    for (const value of [bad, 'x', null, [], {}, 5]) {
      const document = read(value)
      expect(document).not.toBeNull()
      expect(document).not.toHaveProperty('bankMoveAnswers')
    }
  })
})
