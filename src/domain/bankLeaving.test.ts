import { describe, expect, it } from 'vitest'
import { bankMove, bankPair, linked, reading, without } from '../test/bank'
import { baselineDocument, baselineWithMainPot } from '../test/baseline'
import type { AccountData, BankMove } from './accountData'
import { answerMove, type MoveAnswer } from './bankMoveAnswers'
import { nameMoves, unnamedMoves } from './bankMoveNames'
import { applyBank, keepBankRecords, withoutBank } from './bankRecords'
import { decodeBudgetDocument, type BudgetDocument } from './budgetDocument'
import { SETTLE_PAY_KEY } from './cardStatements'
import type { CardTransaction } from './cardTracker'
import { monthPaydayPlans } from './monthStages'
import type { BudgetDestination } from './monthlyBudget'
import { movesToExplain } from './moveQuestions'
import { potBalance } from './potBalances'
import { amexGap } from './potChecks'
import { paydayMonth } from './sectionsModel'
import { recordMove, toMove } from './setAside'
import { setAsideCheck, shouldHold } from './setAsideCheck'
import { paydaySteps, setStepTick } from './transferTicks'

// Ending some of the links: those pots keep what the bank did as someone's own records, and the rest carry on as they were.

const TODAY = '2026-12-09', NOW = new Date('2026-12-09T20:00:00.000Z'), OPEN = 'amex:2026-12-24', BILL = 'amex:2026-11-24'
const POTS = ['bills', 'groceries', 'holidays', 'ada-spend', 'ben-spend', 'amex-pot']
const pot = (potId: string): BudgetDestination => ({ kind: 'pot', potId })
const on = (day: number, time = '09:00') => `2026-12-${String(day).padStart(2, '0')}T${time}:00.000Z`
const OWN = { 'ada-spend': 'ada-account', 'ben-spend': 'ben-account' } as Record<string, string>
const bank = (moves: BankMove[], pence: Record<string, number> = {}, pots = POTS): AccountData => ({ ...linked(Object.fromEntries(pots.map(id => [id, reading(pence[id] ?? 50000, NOW.toISOString())]))), moves })
const bought = (id: string, date: string, amountPence: number, potId?: string, statementKey = OPEN): CardTransaction => ({
  id, cardId: 'amex', date, description: id, merchant: id.toUpperCase(), amountPence, kind: amountPence < 0 ? 'refund' : 'purchase', cardSuffix: '41001', statementKey, importedAt: `${date}T18:00:00.000Z`,
  ...potId ? { sort: { lines: [{ amountPence, destination: pot(potId) }], by: 'person' as const, at: `${date}T18:00:00.000Z` } } : {},
})
function withCard(rows: CardTransaction[], make: () => BudgetDocument = baselineDocument): BudgetDocument {
  const document = make()
  document.card = { ...document.card!, transactions: rows, statements: {} }
  delete document.card.moves
  return document
}
const withRow = (document: BudgetDocument, ...rows: CardTransaction[]): BudgetDocument => ({ ...document, card: { ...document.card!, transactions: [...document.card!.transactions, ...rows] } })
const say = (document: BudgetDocument, key: string, answer: MoveAnswer) => answerMove(document, { provider: 'made-up', key }, answer)

/** Keeps what rests on `ending`'s links, and checks it could be saved. */
function keep(document: BudgetDocument, data: AccountData, ending: readonly string[]): BudgetDocument {
  const kept = keepBankRecords(document, data, without(data, ending), 'ada', NOW)!
  expect(decodeBudgetDocument(JSON.parse(JSON.stringify(kept)))).toEqual(kept)
  expect(JSON.stringify(kept)).not.toMatch(/bank:|movedAhead|confirmedAt/)
  for (const rows of [kept.card!.moves, kept.card!.potMoves]) expect(new Set(rows?.map(row => row.id)).size).toBe(rows?.length ?? 0)
  return kept
}
const applied = (document: BudgetDocument, data: AccountData) => {
  const next = applyBank(document, data, TODAY)
  expect(withoutBank(document, next)).toStrictEqual(document)
  return next
}
const moving = (document: BudgetDocument) => toMove(document, 'amex', undefined, TODAY).map(row => [row.transaction.id, row.pence, row.changed])
const joint = (document: BudgetDocument, potId: string) => { const { amount, changedFrom, ticked } = paydayMonth(document, '2026-12', TODAY).joint.steps.find(row => row.to === potId)!; return { amount, changedFrom, done: !!ticked && changedFrom === undefined } }
const amountOf = (potId: string, personId = 'household') => paydaySteps(monthPaydayPlans(baselineDocument(), '2026-12').plans).find(step => step.key === `${personId}:move:${potId}`)!.amountPence
const step = (potId: string, personId = 'household'): MoveAnswer => ({ kind: 'planned', month: '2026-12', stepKey: `${personId}:move:${potId}` })
const amex = (document: BudgetDocument) => setAsideCheck(document, 'amex', TODAY)!

describe('pots that stay linked', () => {
  const part = amountOf('groceries') - 1000, first = bankMove('part', 'groceries', part, '2026-11-28T09:00:00.000Z'), rest = bankMove('rest', 'groceries', 1000, on(8))
  const document = say(baselineDocument(), 'part', step('groceries'))

  it.each([['the links of others end', ['ben-spend']], ['their own don’t, after all', ['groceries', 'amex-pot']]])('have the rest of a step made by the bank when %s', (_, ending) => {
    const kept = keep(document, bank([first]), ending), data = bank([first, rest])
    expect(joint(applied(document, data), 'groceries')).toMatchObject({ done: true })
    expect(joint(applied(kept, data), 'groceries')).toEqual(joint(applied(document, data), 'groceries'))
  })

  it('save nothing when only others’ links end', () => {
    const data = bank([first, ...bankPair('card', 'groceries', 'amex-pot', 8000, on(5)), ...bankPair('pair', 'bills', 'holidays', 700, on(5))])
    const start = withRow(document, bought('new', '2026-12-04', 5000, 'groceries')), kept = keep(start, data, ['ben-spend'])
    expect(kept).toEqual({ ...start, card: { ...start.card!, pots: { ...start.card!.pots, 'ben-spend': { ...start.card!.pots['ben-spend'], checkedBalance: { pence: 50000, at: expect.any(String), by: 'ada' } } } } })
  })

  it('carry on as they were when money also came back out of the Amex pot', () => {
    const document = withCard([bought('a', '2026-12-03', 3600, 'groceries'), bought('b', '2026-12-07', 3600, 'groceries')])
    const data = bank([...bankPair('one', 'groceries', 'amex-pot', 5000, on(4)), ...bankPair('back', 'amex-pot', 'groceries', 1400, on(5)), ...bankPair('two', 'groceries', 'amex-pot', 1400, on(6))])
    const before = applied(document, data), after = applied(keep(document, data, ['groceries', 'amex-pot']), data)
    expect(moving(before)).toEqual([['b', 2200, false]])
    expect(moving(after)).toEqual(moving(before))
    expect(amex(after)).toMatchObject({ shouldHoldPence: amex(before).shouldHoldPence, state: amex(before).state })
  })
})

describe('keeping, and then keeping again', () => {
  it('adds what a move has completed since to the record already kept', () => {
    const data = bank(bankPair('one', 'groceries', 'amex-pot', 8000, on(5)), { 'amex-pot': 8000 }), ending = ['groceries', 'amex-pot']
    const once = keep(withCard([bought('a', '2026-12-04', 5000, 'groceries')]), data, ending)
    expect(once.card!.moves).toMatchObject([{ id: 'kept:made-up:one', transactions: [{ transactionId: 'a' }] }])
    // The links didn't end, so the £30.00 held covers the next purchase.
    const more = withRow(once, bought('b', '2026-12-08', 3000, 'groceries'))
    expect(moving(applied(more, data))).toEqual([])
    const twice = keep(more, data, ending)
    expect(twice.card!.moves).toEqual([{ id: 'kept:made-up:one', cardId: 'amex', by: 'ada', at: on(5), transactions: [
      { transactionId: 'a', lines: [{ destination: pot('groceries'), amountPence: 5000 }] }, { transactionId: 'b', lines: [{ destination: pot('groceries'), amountPence: 3000 }] },
    ] }])
    expect(shouldHold(twice, 'amex')).toBe(8000)
    expect(keep(twice, data, ending)).toEqual(twice)
  })

  it('follows a purchase sorted to another pot since', () => {
    const data = bank(bankPair('one', 'groceries', 'amex-pot', 5000, on(5))), ending = ['groceries', 'amex-pot'], document = withCard([bought('a', '2026-12-04', 5000, 'groceries')])
    const elsewhere = (from: BudgetDocument) => ({ ...from, card: { ...from.card!, transactions: [bought('a', '2026-12-04', 5000, 'holidays')] } })
    const kept = elsewhere(keep(document, data, ending))
    expect(moving(applied(kept, data))).toEqual(moving(applied(elsewhere(document), data)))
    expect(moving(keep(kept, data, ending))).toEqual([['a', 5000, false]])
  })

  it('ticks a step at what has moved by then, once', () => {
    const pence = amountOf('bills'), a = bankMove('a', 'bills', pence - 500, '2026-11-28T09:00:00.000Z'), b = bankMove('b', 'bills', 500, on(3))
    const once = keep(say(baselineDocument(), 'a', step('bills')), bank([a]), ['bills'])
    expect(once.ticks!['2026-12']).toEqual({ 'household:move:bills': { amountPence: pence - 500, at: a.at, by: 'ada' } })
    expect(keep(once, bank([a, b]), ['bills']).ticks!['2026-12']).toEqual({ 'household:move:bills': { amountPence: pence, at: b.at, by: 'ada' } })
    // A tick someone made themselves stands.
    const own = setStepTick(baselineDocument(), '2026-12', 'household:move:bills', 100, new Date(on(1, '10:00')), 'ben')
    expect(keep(say(own, 'a', step('bills')), bank([a]), ['bills']).ticks).toEqual(own.ticks)
  })

  it('gives nothing when what it made couldn’t be saved', () => {
    const document = withCard([bought('a', '2026-12-04', 5000, 'groceries'), bought('a', '2026-12-04', 5000, 'groceries')]), data = bank([])
    expect(keepBankRecords(document, data, without(data, ['groceries']), 'ada', NOW)).toBeNull()
  })
})

describe('a move between a link that ends and one that stays', () => {
  const asked = (document: BudgetDocument, data: AccountData) => unnamedMoves(document, data, TODAY).map(move => move.key)

  it.each([['groceries'], ['amex-pot']])('keeps card money moved once when %s goes', going => {
    const document = withCard([bought('a', '2026-12-04', 5000, 'groceries')]), data = bank(bankPair('one', 'groceries', 'amex-pot', 5000, on(5)), { 'amex-pot': 5000 })
    const kept = keep(document, data, [going]), left = without(data, [going]), after = applied(kept, left)
    expect(moving(after)).toEqual([])
    expect(amex(after)).toMatchObject({ state: 'matches', shouldHoldPence: 5000 })
    expect(asked(kept, left)).toEqual([])
    // And if the link doesn't end, it's still one move.
    expect(amex(applied(kept, data))).toMatchObject({ state: 'matches', shouldHoldPence: 5000 })
    expect(moving(applied(withRow(kept, bought('b', '2026-12-08', 700, 'groceries')), data))).toEqual([['b', 700, false]])
  })

  it.each([['groceries'], ['amex-pot']])('keeps card money that went by way of the main balance once when %s goes', going => {
    const document = withCard([bought('a', '2026-12-04', 5000, 'groceries')]), data = bank([bankMove('out', 'groceries', -5000, on(5)), bankMove('in', 'amex-pot', 5000, on(6, '08:00'))], { 'amex-pot': 5000 })
    const kept = keep(document, data, [going]), left = without(data, [going])
    for (const rows of [left, data]) {
      expect([moving(applied(kept, rows)), asked(kept, rows)]).toEqual([[], []])
      expect(amex(applied(kept, rows))).toMatchObject({ state: 'matches', shouldHoldPence: 5000 })
    }
    expect(moving(applied(keep(kept, data, [going]), data))).toEqual([])
  })

  it('goes on asking which pot it was when one of the two goes', () => {
    const document = withCard([bought('a', '2026-12-04', 5000, 'groceries')])
    const data = bank([bankMove('out', 'groceries', -5000, on(5)), bankMove('other', 'bills', -5000, on(5, '10:00')), bankMove('in', 'amex-pot', 5000, on(5, '11:00'))]), kept = keep(document, data, ['bills']), left = without(data, ['bills'])
    expect([moving(applied(document, data)), asked(document, data)]).toEqual([[['a', 5000, false]], ['out', 'other']])
    expect([moving(applied(kept, left)), asked(kept, left)]).toEqual([[['a', 5000, false]], ['out']])
    expect(moving(applied(kept, data))).toEqual([['a', 5000, false]])
  })

  it.each([['bills'], ['holidays']])('keeps money between two pots once when %s goes', going => {
    const document = withCard([]), data = bank(bankPair('pair', 'bills', 'holidays', 700, on(5))), kept = keep(document, data, [going]), left = without(data, [going])
    for (const [from, rows] of [[kept, left], [kept, data], [keep(kept, data, [going]), left]] as const) {
      const after = applied(from, rows)
      expect(after.card!.potMoves).toMatchObject([{ from: pot('bills'), to: pot('holidays'), pence: 700 }])
      expect(asked(from, rows)).toEqual([])
      for (const id of ['bills', 'holidays']) expect(potBalance(after, id, TODAY).balancePence).toBe(50000)
    }
  })

  it.each([['ada-spend'], ['holidays']])('keeps money sent across two accounts once when %s goes', going => {
    const out = bankMove('out', 'ada-spend', -4000, on(5), { sourceAccountId: OWN['ada-spend'] }), into = bankMove('in', 'holidays', 4000, on(5, '09:03'), { fromOtherAccount: true, sentBy: 'ada' })
    const document = withCard([]), data = bank([out, into]), kept = keep(document, data, [going]), left = without(data, [going])
    for (const rows of [left, data]) {
      expect(applied(kept, rows).card!.potMoves).toMatchObject([{ from: pot('ada-spend'), to: pot('holidays'), pence: 4000 }])
      expect(asked(kept, rows)).toEqual([])
    }
  })

  it.each([['ada-spend'], ['bills']])('keeps a payday step made from Ada’s own pot when %s goes', going => {
    const pence = amountOf('bills'), out = bankMove('out', 'ada-spend', -pence, '2026-11-28T09:00:00.000Z', { sourceAccountId: OWN['ada-spend'] }), into = bankMove('in', 'bills', pence, '2026-11-28T09:03:00.000Z', { fromOtherAccount: true, sentBy: 'ada' })
    const document = withCard([]), data = bank([out, into]), kept = keep(document, data, [going]), left = without(data, [going])
    expect(joint(applied(document, data), 'bills')).toMatchObject({ done: true })
    for (const rows of [left, data]) {
      expect(joint(applied(kept, rows), 'bills')).toMatchObject({ done: true })
      expect(applied(kept, rows).card!.potMoves).toBeUndefined()
      expect(asked(kept, rows)).toEqual([])
    }
  })

  it.each([[['ada-spend']], [['amex-pot']]])('keeps what one payment from Ada’s account covered when %j goes', going => {
    const own = { sourceAccountId: OWN['ada-spend'] }, document = withCard([bought('book', '2026-12-03', 4000, 'ada-spend')])
    const data = bank([bankMove('out', 'ada-spend', -4000, on(5), own), bankMove('in', 'amex-pot', 6500, on(5, '09:03'), { fromOtherAccount: true, sentBy: 'ada' })], { 'amex-pot': 6500 })
    const kept = keep(document, data, going), left = without(data, going)
    expect(moving(applied(kept, left))).toEqual([])
    expect(asked(kept, left)).toEqual([])
    expect(amex(applied(kept, data))).toMatchObject({ state: 'matches', movedAheadPence: 2500 })
  })
})

describe('any household, kept, edited and kept again', () => {
  let seed = 20261223
  const random = (below: number) => { seed = seed * 48271 % 2147483647; return Math.floor(seed / 2147483647 * below) }
  const pick = <T>(from: readonly T[]) => from[random(from.length)]!
  const some = <T>(most: number, make: (index: number) => T) => Array.from({ length: random(most + 1) }, (_, index) => make(index))
  const time = (from = 0) => new Date(Date.UTC(2026, 10, 25) + (from + random((14 - from / 1440) * 24 * 60)) * 60_000).toISOString()
  const PLACES = POTS.slice(0, 5), ANSWERS: MoveAnswer[] = [{ kind: 'spent' }, { kind: 'other' }, { kind: 'from-carry-over' }, { kind: 'outside' }]

  const purchase = (id: string) => { const at = time(); return bought(id, at.slice(0, 10), random(4) ? 100 + random(9000) : -100 - random(3000), pick(PLACES), random(3) ? OPEN : BILL) }
  function change(id: string): BankMove[] {
    const at = time(), pence = 100 + random(9000), from = pick(PLACES), own = (potId: string) => OWN[potId] ? { sourceAccountId: OWN[potId] } : {}
    switch (random(9)) {
      case 0: case 1: return bankPair(id, from, 'amex-pot', pence, at)
      case 2: return bankPair(id, 'amex-pot', from, pence, at)
      case 3: return bankPair(id, from, pick(PLACES.filter(other => other !== from)), pence, at)
      case 4: return [bankMove(id, 'amex-pot', pence, at)]
      case 5: return [bankMove(`${id}-out`, 'ada-spend', -pence, at, own('ada-spend')), bankMove(id, pick(['bills', 'groceries', 'amex-pot']), pence, new Date(Date.parse(at) + 60_000).toISOString(), { fromOtherAccount: true, sentBy: 'ada' })]
      // By way of the main balance, to the card's pot or back again. There are few amounts, so sometimes more than one could be either half.
      case 6: case 7: {
        const amount = pick([3000, 4500]), later = (minutes: number) => new Date(Date.parse(at) + minutes * 60_000).toISOString(), first = bankMove(`${id}-out`, pick(['bills', 'groceries', 'holidays']), -amount, at)
        return random(5) ? [first, bankMove(id, 'amex-pot', amount, later(random(25 * 60)))] : [first, bankMove(id, POTS.find(potId => first.sourcePotId === `source-${potId}`)!, amount, later(random(600)))]
      }
      default: { const potId = pick(['bills', 'groceries', 'holidays']); return [bankMove(id, potId, random(2) ? -pence : random(2) ? amountOf(potId) : pence, at)] }
    }
  }
  /** What a person could do between, and what the bank could show. */
  function edit(document: BudgetDocument, data: AccountData, round: string): [BudgetDocument, AccountData] {
    let next = withRow(document, ...some(2, index => purchase(`${round}-t${index}`)))
    for (const move of unnamedMoves(next, data, TODAY)) if (random(2)) next = answerMove(next, move, move.pence < 0 ? pick(ANSWERS) : { kind: 'other' })
    if (!random(3) && next.card!.transactions.length) {
      const chosen = random(next.card!.transactions.length)
      next = { ...next, card: { ...next.card!, transactions: next.card!.transactions.map((row, index) => index === chosen ? { ...row, sort: { ...row.sort!, lines: [{ amountPence: row.amountPence, destination: pot(pick(PLACES)) }] } } : row) } }
    }
    if (!random(3)) next = recordMove(next, 'amex', next.card!.transactions.slice(0, 1).map(row => row.id), new Date(time()), `hand-${round}`)
    return [next, { ...data, moves: [...data.moves, ...some(2, index => change(`${round}-m${index}`)).flat()] }]
  }
  /** What doesn't depend on who recorded it. Money held ahead has nowhere to be kept, so it's left out. */
  const figures = (document: BudgetDocument) => ({
    moving: moving(document).map(row => row.slice(0, 2)), should: shouldHold(document, 'amex'), balances: document.budget.pots.map(row => potBalance(document, row.id, TODAY).balancePence),
    ticks: Object.entries(document.ticks ?? {}).flatMap(([month, steps]) => Object.entries(steps).map(([key, tick]) => `${month} ${key} ${tick.amountPence} ${tick.at}`)).sort(),
    between: (document.card!.potMoves ?? []).map(row => JSON.stringify([row.at, row.from, row.to, row.pence])).sort(), paid: Object.entries(document.card!.statements).flatMap(([key, row]) => row.ticks?.[SETTLE_PAY_KEY] ? [key] : []),
  })

  it('can always be saved, and changes nothing the bank or a person did', () => {
    let ended = 0, stayed = 0, merged = 0, held = 0
    for (let round = 0; round < 70; round++) {
      let document = withCard(some(7, index => purchase(`t${index}`)), random(2) ? baselineDocument : () => baselineWithMainPot(pick(['bills', 'groceries', 'holidays'])))
      let data = bank(some(8, index => change(`m${index}`)).flat(), Object.fromEntries(POTS.map(id => [id, random(90000)])))
      for (let time = 0; time < 3; time++) {
        const ending = POTS.filter(id => data.links.some(link => link.potId === id) && random(id === 'amex-pot' ? 4 : 2)), before = applied(document, data), kept = keep(document, data, ending), left = without(data, ending)
        // Whether or not the links then end, and however often it's done.
        expect([round, time, ending, figures(applied(kept, data))]).toEqual([round, time, ending, figures(before)])
        expect([round, time, ending, figures(applied(kept, left))]).toEqual([round, time, ending, figures(before)])
        expect(applied(kept, data).card!.movedAhead).toEqual(before.card!.movedAhead)
        // Extra in the Amex pot is never to be moved out with a move of the pot's to explain.
        if (movesToExplain(before, data, TODAY, 'both').some(move => [move.potId, move.otherPotId].includes('amex-pot'))) { held++; expect(amexGap(before, 'amex', setAsideCheck(before, 'amex', TODAY)!.gapPence, TODAY)).toBeLessThanOrEqual(0) }
        expect(keep(kept, data, ending)).toEqual(kept)
        // A question is never asked twice, and none is new but for one half of what nobody had explained.
        const open = new Set(nameMoves(document, data).filter(move => !move.name).flatMap(move => move.moves.map(row => row.providerId)))
        for (const move of unnamedMoves(kept, left, TODAY)) expect([round, move.moves.every(row => open.has(row.providerId))]).toEqual([round, true])
        if (kept.card!.moves?.some(row => row.id.startsWith('kept:') && document.card!.moves?.some(old => old.id === row.id && old !== row))) merged++
        const ends = !random(3)
        if (ends) ended++; else stayed++
        ;[document, data] = edit(kept, ends ? left : data, `${time}`)
      }
      keep(document, data, data.links.map(link => link.potId))
    }
    expect([ended, stayed].every(count => count > 30)).toBe(true)
    expect(merged).toBeGreaterThan(2)
    expect(held).toBeGreaterThan(1)
  }, 20_000)
})
