import { describe, expect, it } from 'vitest'
import { baselineDocument, baselineWithMainPot } from '../test/baseline'
import { itemsIn } from '../test/months'
import { NO_ACCOUNT_DATA, type AccountData, type BankReading } from './accountData'
import { applyBank, BANK_MARK, isFromBank, withoutBank } from './bankRecords'
import { recordBillPayment } from './billPayments'
import { accountBalance, bufferBalance } from './buffer'
import { newBudgetDocument, type BudgetDocument } from './budgetDocument'
import type { CardTracker } from './cardTracker'
import { coverNeed } from './coverNeed'
import { checkPotBalance, checkedOf, potBalance } from './potBalances'
import { potChecks } from './potChecks'
import { potDetail } from './potDetail'
import { potSum } from './potSum'
import { lastPayLanded, potLines } from './sectionsModel'
import { setAsideCheck } from './setAsideCheck'

const TODAY = '2026-12-09'
const HOUSEHOLDS = [['an ordinary pot', baselineDocument], ['a main pot', baselineWithMainPot]] as const

const reading = (pence: number, confirmedAt: string, trueAt = confirmedAt): Omit<BankReading, 'sourceId'> => ({ pence, trueAt, confirmedAt })
const linked = (readings: Record<string, Omit<BankReading, 'sourceId'> | undefined>): AccountData => ({
  links: Object.keys(readings).map(potId => ({ potId, provider: 'made-up', sourceId: `source-${potId}`, countsFrom: '2026-11-01T09:00:00.000Z', movedBeforePence: 0, heldAtStartPence: 0, unexplainedPence: 0 })),
  readings: Object.entries(readings).flatMap(([potId, row]) => row ? [{ sourceId: `source-${potId}`, ...row }] : []),
  moves: [],
})

/** Applying never changes the saved budget, and taking the bank's records off again gives it back exactly. */
function applied(document: BudgetDocument, data: AccountData, today = TODAY): BudgetDocument {
  const before = JSON.stringify(document)
  const next = applyBank(document, data, today)
  expect(JSON.stringify(document)).toBe(before)
  expect(withoutBank(document, next)).toStrictEqual(document)
  expect(JSON.stringify(withoutBank(document, next))).toBe(before)
  return next
}

describe('nothing from the bank', () => {
  it.each(HOUSEHOLDS)('gives back the same budget, with %s', (_, household) => {
    const document = household()
    expect(applyBank(document, NO_ACCOUNT_DATA, TODAY)).toBe(document)
    expect(applyBank(document, linked({ groceries: undefined }), TODAY)).toBe(document)
    expect(applyBank(document, linked({ 'not-in-the-plan': reading(100, '2026-12-09T08:00:00.000Z') }), TODAY)).toBe(document)
    expect(withoutBank(document, document)).toBe(document)
  })
})

describe('the balance rule', () => {
  it.each(HOUSEHOLDS)('takes the latest reading for %s and leaves the others alone', (_, household) => {
    const document = household()
    const next = applied(document, linked({ groceries: reading(31234, '2026-12-09T08:00:00.000Z') }))
    expect(potBalance(next, 'groceries', TODAY)).toMatchObject({ balancePence: 31234, since: [] })
    for (const pot of document.budget.pots) if (pot.id !== 'groceries') expect(potBalance(next, pot.id, TODAY)).toEqual(potBalance(document, pot.id, TODAY))
  })

  it('counts nothing recorded after the reading, whatever it is', () => {
    const document = baselineWithMainPot('bills')
    document.ticks = { '2026-12': { 'ada:move:bills': { amountPence: 50000, at: '2026-12-09T11:00:00.000Z' } } }
    document.card!.potMoves = [{ id: 'found', at: '2026-12-09T12:00:00.000Z', from: { kind: 'account', accountId: 'joint' }, to: { kind: 'pot', potId: 'holidays' }, pence: 700 }]
    const next = applied(document, linked({ bills: reading(88000, '2026-12-08T09:00:00.000Z', '2026-12-04T09:00:00.000Z') }))
    expect(potBalance(next, 'bills', TODAY).balancePence).toBe(88000)
    expect(accountBalance(next, 'joint')).toBe(88000)
    expect(bufferBalance(next, TODAY)?.balancePence).toBe(88000)
    // Holidays isn't linked, so its side still counts.
    expect(potBalance(next, 'holidays', TODAY)).toEqual(potBalance(document, 'holidays', TODAY))
  })

  it('takes no bill off a reading from last month', () => {
    // Bills leave on 18 and 22 November and 1 December, all assumed.
    for (const document of [baselineDocument(), baselineWithMainPot('bills')]) {
      const next = applied(document, linked({ bills: reading(60000, '2026-11-15T09:00:00.000Z') }), '2026-12-02')
      expect(potBalance(next, 'bills', '2026-12-02')).toMatchObject({ balancePence: 60000, since: [] })
    }
  })

  it('wins over a balance typed since, and over one from before the pot was flagged as main', () => {
    const typed = checkPotBalance(baselineWithMainPot(), 'groceries', 100, new Date('2026-12-09T10:00:00.000Z'))
    typed.card!.pots.groceries = { ...typed.card!.pots.groceries, checkedBalance: { pence: 200, at: '2026-12-09T11:00:00.000Z' } }
    expect(potBalance(applied(typed, linked({ groceries: reading(4500, '2026-12-09T08:00:00.000Z') })), 'groceries', TODAY).balancePence).toBe(4500)
  })

  it('reads a time in the database’s own form', () => {
    const document = baselineDocument()
    document.ticks = { '2026-12': { 'ada:move:groceries': { amountPence: 50000, at: '2026-12-09T08:00:00.000Z' } } }
    const next = applied(document, linked({ groceries: reading(4500, '2026-12-09T10:00:00.123456+02:00') }))
    expect(checkedOf(next, 'groceries')).toMatchObject({ at: '2026-12-09T08:00:00.123Z', confirmedAt: '2026-12-09T08:00:00.123Z' })
    expect(potBalance(next, 'groceries', TODAY).balancePence).toBe(4500)
  })

  it('works for a household with no card and no checks yet', () => {
    const document = newBudgetDocument()
    document.budget.accounts = [{ id: 'joint', name: 'Joint', provider: 'Made-up bank', ownerPersonIds: [] }]
    document.budget.pots = [{ id: 'spending', name: 'Spending', accountId: 'joint', main: true }, { id: 'treats', name: 'Treats', accountId: 'joint' }]
    delete document.card
    const next = applied(document, linked({ spending: reading(0, '2026-12-09T08:00:00.000Z'), treats: reading(-250, '2026-12-09T08:00:00.000Z') }))
    expect(potBalance(next, 'spending', TODAY).balancePence).toBe(0)
    expect(potBalance(next, 'treats', TODAY).balancePence).toBe(-250)
  })

  it('leaves an earlier day as it was saved', () => {
    const document = baselineDocument()
    const data = linked({ groceries: reading(100, '2026-12-09T08:00:00.000Z', '2026-12-01T08:00:00.000Z'), bills: reading(200, '2026-12-08T08:00:00.000Z') })
    expect(applyBank(document, data, '2026-12-07')).toBe(document)
    const next = applied(document, data, '2026-12-08')
    expect(checkedOf(next, 'groceries')).toEqual(checkedOf(document, 'groceries'))
    expect(potBalance(next, 'bills', '2026-12-08').balancePence).toBe(200)
  })

  it('holds for any mix of records made by hand', () => {
    let seed = 20261209
    const random = (below: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 2147483648 * below) }
    const time = () => new Date(Date.UTC(2026, 10, 1) + random(39 * 24 * 60) * 60_000).toISOString()
    const pots = ['bills', 'groceries', 'holidays', 'ada-spend', 'ben-spend', 'emergency', 'amex-pot']
    let counted = 0
    for (let round = 0; round < 150; round++) {
      const main = pots[random(pots.length - 1)]!
      const document = random(2) ? baselineWithMainPot(main) : baselineDocument()
      const card = document.card!
      const place = () => random(4) ? { kind: 'pot' as const, potId: pots[random(pots.length - 1)]! } : { kind: 'account' as const, accountId: ['joint', 'ada', 'ben', 'saving'][random(4)]! }
      const some = <T>(make: (index: number) => T) => Array.from({ length: random(4) }, (_, index) => make(index))
      const pence = () => 1 + random(50000)
      document.ticks = { '2026-12': Object.fromEntries(some(index => [`${index % 2 ? 'ada' : 'ben'}:move:${pots[random(pots.length)]}`, { amountPence: pence(), at: time() }])) }
      card.potMoves = some(index => ({ id: `between-${index}`, at: time(), from: place(), to: place(), pence: pence() }))
      card.gapMoves = some(index => ({ id: `gap-${index}`, cardId: 'amex', at: time(), pence: random(2) ? pence() : -pence(), destination: place() }))
      card.billPayments = ['item-03', 'item-06'].slice(random(3)).map(itemId => ({ itemId, month: '2026-12', date: '2026-12-05', pence: pence(), source: place(), inBalance: !random(2), at: time() }))
      card.moves = [...card.moves ?? [], ...some(index => ({ id: `moved-${index}`, cardId: 'amex', at: time(), transactions: [{ transactionId: card.transactions[random(card.transactions.length)]!.id, lines: [{ amountPence: pence(), destination: place() }] }] }))]
      const statement = card.statements['amex:2026-11-24']!
      if (random(2)) statement.ticks = { 'settle:pay': { amountPence: pence(), at: time() } }
      if (random(2)) card.fronts = [{ id: 'front', cardId: 'amex', statementKey: 'amex:2026-11-24', at: time(), source: place(), transactions: [{ transactionId: card.transactions.find(row => row.statementKey === 'amex:2026-11-24')!.id, pence: pence() }] }]
      const covered = pots[random(pots.length)]!
      card.months['2026-11'] = { covers: [{ potId: covered, amountPence: 100, source: place() }], coverTicks: { [`cover:${covered}`]: { amountPence: pence(), at: time() } } }

      const readings = Object.fromEntries(pots.filter(() => random(3)).map(potId => [potId, reading(random(200000) - 20000, time())]))
      const next = applied(document, linked(readings))
      for (const potId of pots) {
        if (!readings[potId]) { expect(potBalance(next, potId, TODAY)).toEqual(potBalance(document, potId, TODAY)); continue }
        const balance = potBalance(next, potId, TODAY)
        expect([round, potId, balance.balancePence, balance.since]).toEqual([round, potId, readings[potId]!.pence, []])
        const pot = document.budget.pots.find(row => row.id === potId)!
        if (pot.main) expect(accountBalance(next, pot.accountId)).toBe(readings[potId]!.pence)
        if (pot.main && pot.accountId === 'joint') expect(bufferBalance(next, TODAY)?.balancePence).toBe(readings[potId]!.pence)
        // The records are such that the rule has work to do.
        const plain = checkPotBalance(document, potId, readings[potId]!.pence, new Date(readings[potId]!.confirmedAt))
        if (potBalance(plain, potId, TODAY).balancePence !== readings[potId]!.pence) counted++
      }
    }
    expect(counted).toBeGreaterThan(100)
  })
})

describe('when it was last confirmed', () => {
  const today = '2026-12-02'
  const row = (document: BudgetDocument) => potChecks(document, potLines(document, '2026-12', today), today).accounts.flatMap(account => account.rows).find(item => item.key === 'groceries')!

  it.each(HOUSEHOLDS)('counts as checked since payday though the balance last changed before it, with %s', (_, household) => {
    const document = household()
    expect(lastPayLanded(document, today)).toBe('2026-11-30')
    const next = applied(document, linked({ groceries: reading(30000, '2026-12-02T08:00:00.000Z', '2026-11-29T08:00:00.000Z') }), today)
    expect(row(document).since).toBe(false)
    expect(row(next).since).toBe(true)
    expect(potLines(next, '2026-12', today).find(line => line.potId === 'groceries')).toMatchObject({ checkedSincePayday: true, lastCheck: { at: '2026-12-02T08:00:00.000Z' } })
  })

  it.each(HOUSEHOLDS)('isn’t made newer by a record made since, with %s', (_, household) => {
    const document = household()
    document.ticks = { '2026-12': { 'ada:move:groceries': { amountPence: 40000, at: '2026-12-01T18:00:00.000Z' } } }
    const next = applied(document, linked({ groceries: reading(30000, '2026-11-29T08:00:00.000Z') }), today)
    expect(potBalance(next, 'groceries', today).balancePence).toBe(30000)
    expect(row(next).since).toBe(false)
    expect(potLines(next, '2026-12', today).find(line => line.potId === 'groceries')).toMatchObject({ checkedSincePayday: false, lastCheck: { at: '2026-11-29T08:00:00.000Z' } })
    expect(potSum(next, 'groceries', '2026-12', today).checkedAt).toBe('2026-11-29T08:00:00.000Z')
    expect(potDetail(next, 'groceries', today)?.checkedAt).toBe('2026-11-29T08:00:00.000Z')
  })

  it('dates the Amex pot’s check the same way', () => {
    const document = baselineDocument()
    document.card!.gapMoves = [{ id: 'top-up', cardId: 'amex', at: '2026-12-01T18:00:00.000Z', pence: -500, destination: { kind: 'account', accountId: 'joint' } }]
    const next = applied(document, linked({ 'amex-pot': reading(30000, '2026-11-29T08:00:00.000Z') }), today)
    expect(setAsideCheck(next, 'amex', today)).toMatchObject({ holdsPence: 30000, checkedAt: '2026-11-29T08:00:00.000Z' })
  })
})

describe('a payment after the reading, with something else recorded since', () => {
  // The reading is from the 7th; the tick on the 9th makes the check's own date later than the payment.
  const document = baselineDocument()
  document.ticks = { '2026-12': { 'ada:move:bills': { amountPence: 100, at: '2026-12-09T09:00:00.000Z' } } }
  const data = linked({ bills: reading(3000, '2026-12-07T08:00:00.000Z') })

  it('keeps the time it was first recorded when it’s corrected', () => {
    const payment = { itemId: 'item-08', month: '2026-12', date: '2026-12-08', pence: 9000, source: { kind: 'pot' as const, potId: 'bills' }, inBalance: false }
    const paid = recordBillPayment(applyBank(document, data, TODAY), payment, new Date('2026-12-08T10:00:00.000Z'))
    const corrected = recordBillPayment(paid, { ...payment, pence: 9100 }, new Date('2026-12-09T10:00:00.000Z'))
    expect(corrected.card!.billPayments).toEqual([{ ...payment, pence: 9100, at: '2026-12-08T10:00:00.000Z' }])
  })

  it('isn’t taken as already out of the balance when it’s added to the plan', () => {
    const before = applyBank(document, data, TODAY)
    const item = { ...itemsIn(document.budget, '2026-12').find(row => row.id === 'item-08')!, id: 'new', entryAmountPence: 5000, amountPence: 5000 }
    expect(coverNeed(before, before, item, '2026-12-08', TODAY)).toMatchObject({ potId: 'bills', known: true })
    expect(coverNeed(before, before, item, '2026-12-06', TODAY)).toBeNull()
  })
})

describe('taking the bank’s records off an edited budget', () => {
  const data = linked({ groceries: reading(31234, '2026-12-09T08:00:00.000Z'), bills: reading(500, '2026-12-09T08:00:00.000Z') })

  it('marks what it makes', () => {
    const check = checkedOf(applyBank(baselineDocument(), data, TODAY), 'groceries')!
    expect(check.by).toBe(`${BANK_MARK}made-up`)
    expect(isFromBank(check)).toBe(true)
    expect(isFromBank({ id: 'bank:made-up:1' })).toBe(true)
    expect(isFromBank({ id: 'move-1', by: 'ada' })).toBe(false)
    expect(isFromBank({})).toBe(false)
  })

  it.each(HOUSEHOLDS)('keeps the edits and a balance someone typed, with %s', (_, household) => {
    const saved = household()
    const edited = checkPotBalance(applyBank(saved, data, TODAY), 'groceries', 777, new Date('2026-12-09T10:00:00.000Z'), { by: 'ada' })
    edited.card!.pots.bills = { ...edited.card!.pots.bills, pace: 'steady' }
    edited.budget = { ...edited.budget, pots: edited.budget.pots.map(pot => pot.id === 'bills' ? { ...pot, name: 'House bills' } : pot) }
    const back = withoutBank(saved, edited)
    expect(checkedOf(back, 'groceries')).toEqual({ pence: 777, at: '2026-12-09T10:00:00.000Z', by: 'ada' })
    expect(back.card!.pots.bills).toEqual({ ...saved.card!.pots.bills, pace: 'steady' })
    expect(back.budget.pots.find(pot => pot.id === 'bills')?.name).toBe('House bills')
    expect(JSON.stringify(back)).not.toContain(BANK_MARK)
    expect(JSON.stringify(back)).not.toContain('confirmedAt')
  })

  it('keeps what was added to a pot that had nothing saved, and doesn’t bring a removed pot back', () => {
    const saved = baselineDocument()
    const next = applyBank(saved, linked({ holidays: reading(500, '2026-12-09T08:00:00.000Z'), groceries: reading(500, '2026-12-09T08:00:00.000Z') }), TODAY)
    const pots: CardTracker['pots'] = { ...next.card!.pots, holidays: { ...next.card!.pots.holidays, kind: 'saving' as const } }
    delete pots.groceries
    const back = withoutBank(saved, { ...next, card: { ...next.card!, pots } })
    expect(back.card!.pots.holidays).toStrictEqual({ kind: 'saving' })
    expect(back.card!.pots).not.toHaveProperty('groceries')
  })
})
