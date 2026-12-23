import { describe, expect, it } from 'vitest'
import { newBudgetDocument, decodeBudgetDocument, type BudgetDocument } from './budgetDocument'
import { arrivalDate, confirmPay, restorePayRecord, payDateRange, payState, setPayDate, snoozePay, undoConfirmPay, validPayConfirmations, validPayDates, nextPayAsk, NOT_YET_MS } from './payConfirmation'
import { moneyArrives } from './workingDays'

const month = '2027-01'
const usual = moneyArrives(month, { day: 24, ifNotWorkingDay: 'previous' })
const dayBefore = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) - 864e5).toISOString().slice(0, 10)
const dayAfter = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) + 864e5).toISOString().slice(0, 10)

function household(): BudgetDocument {
  const document = newBudgetDocument()
  document.household.adults = [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }]
  document.budget.incomeSources = [
    { id: 'a1', personId: 'ada', name: 'Job', type: 'employment', baseAmountPence: 300000, changes: {}, payday: { day: 24, ifNotWorkingDay: 'previous' } },
    { id: 'a2', personId: 'ada', name: 'Second job', type: 'employment', baseAmountPence: 50000, changes: {}, payday: { day: 28, ifNotWorkingDay: 'previous' } },
    { id: 'b1', personId: 'ben', name: 'Job', type: 'employment', baseAmountPence: 200000, changes: {} },
  ]
  return document
}

describe('arrivalDate', () => {
  it('is the latest of the person’s salary days, and none without a payday', () => {
    const document = household()
    expect(arrivalDate(document, month, 'ada')).toBe(moneyArrives(month, { day: 28, ifNotWorkingDay: 'previous' }))
    expect(arrivalDate(document, month, 'ben')).toBeUndefined()
  })
  it('prefers a one-off date, including one in the previous month', () => {
    const document = setPayDate(household(), month, 'ada', '2026-12-18')
    expect(arrivalDate(document, month, 'ada')).toBe('2026-12-18')
    expect(arrivalDate(document, '2027-02', 'ada')).not.toBe('2026-12-18')
  })
})

describe('payState', () => {
  const document = () => setPayDate(household(), month, 'ada', usual)
  it('is not due without an arrival date', () => expect(payState(household(), month, 'ben', '2027-01-10')).toBe('not-due'))
  it('is not due before the date and asks from the date', () => {
    expect(payState(document(), month, 'ada', dayBefore(usual))).toBe('not-due')
    expect(payState(document(), month, 'ada', usual)).toBe('ask')
  })
  it('keeps asking about a late pay', () => expect(payState(document(), month, 'ada', dayAfter(usual))).toBe('ask'))
  it('is confirmed once confirmed, whatever the date', () => {
    const confirmed = confirmPay(document(), month, 'ada', new Date('2026-12-23T08:00:00Z'))
    expect(payState(confirmed, month, 'ada', usual)).toBe('confirmed')
    expect(payState(confirmed, month, 'ben', usual)).toBe('not-due')
  })
  it('counts a tick made before confirming existed as confirmed, for that person only', () => {
    const ticked = { ...document(), ticks: { [month]: { 'ada:fund:joint': { amountPence: 1000, at: '2026-12-20T09:00:00.000Z' } } } }
    expect(payState(ticked, month, 'ada', usual)).toBe('confirmed')
    const bens = { ...document(), ticks: { [month]: { 'ben:move:holiday': { amountPence: 1000, at: '2026-12-20T09:00:00.000Z' } } } }
    expect(payState(bens, month, 'ada', usual)).toBe('ask')
  })
  it('hides Not yet for an hour, then asks again the same day', () => {
    const said = new Date(`${usual}T09:00:00Z`), later = (minutes: number) => new Date(said.getTime() + minutes * 60_000)
    const snoozed = snoozePay(document(), month, 'ada', usual, said)
    expect(snoozed.payConfirmations?.[month]?.ada).toEqual({ notYetOn: usual, notYetAt: said.toISOString() })
    expect(payState(snoozed, month, 'ada', usual, later(1))).toBe('snoozed')
    expect(payState(snoozed, month, 'ada', usual, later(59))).toBe('snoozed')
    expect(payState(snoozed, month, 'ada', usual, later(60))).toBe('ask')
    expect(payState(snoozed, month, 'ada', dayAfter(usual), later(10))).toBe('ask')
  })
  it('keeps a Not yet saved without a time for its whole day', () => {
    const old = { ...document(), payConfirmations: { [month]: { ada: { notYetOn: usual } } } }
    expect(payState(old, month, 'ada', usual, new Date(`${usual}T23:00:00Z`))).toBe('snoozed')
    expect(payState(old, month, 'ada', dayAfter(usual))).toBe('ask')
  })
  it('says when to ask again: the soonest Not yet still holding today', () => {
    const said = new Date(`${usual}T09:00:00Z`)
    const snoozed = snoozePay(document(), month, 'ada', usual, said)
    expect(nextPayAsk(snoozed, usual, new Date(`${usual}T09:20:00Z`))).toBe(said.getTime() + NOT_YET_MS)
    expect(nextPayAsk(snoozed, usual, new Date(`${usual}T10:00:00Z`))).toBeUndefined()
    expect(nextPayAsk(snoozed, dayAfter(usual), new Date(`${usual}T09:20:00Z`))).toBeUndefined()
    expect(nextPayAsk(document(), usual)).toBeUndefined()
  })
})

describe('changing the document', () => {
  it('confirm then undo returns the document to its original value, without mutating it', () => {
    const original = household()
    const before = structuredClone(original)
    const confirmed = confirmPay(original, month, 'ada', new Date('2026-12-23T08:00:00Z'), 'ada', 310000)
    expect(confirmed.payConfirmations?.[month]?.ada).toEqual({ at: '2026-12-23T08:00:00.000Z', by: 'ada', amountPence: 310000 })
    expect(undoConfirmPay(confirmed, month, 'ada')).toStrictEqual(original)
    expect(original).toStrictEqual(before)
  })
  it('undoing one person leaves the other confirmed', () => {
    const both = confirmPay(confirmPay(household(), month, 'ada', new Date()), month, 'ben', new Date())
    expect(Object.keys(undoConfirmPay(both, month, 'ada').payConfirmations![month]!)).toEqual(['ben'])
  })
  it('setPayDate null removes the override and any empty month objects', () => {
    const original = household()
    const set = setPayDate(setPayDate(original, month, 'ada', '2026-12-18'), month, 'ben', '2026-12-19')
    expect(setPayDate(set, month, 'ada', null).payDates).toEqual({ [month]: { ben: '2026-12-19' } })
    expect(setPayDate(setPayDate(original, month, 'ada', '2026-12-18'), month, 'ada', null)).toStrictEqual(original)
  })
})

describe('validators', () => {
  it('accept real records', () => {
    expect(validPayConfirmations({ [month]: { ada: { at: '2026-12-23T08:00:00.000Z', by: 'ada', amountPence: 1 }, ben: { notYetOn: '2026-12-23' } } })).toBe(true)
    expect(validPayDates({ [month]: { ada: '2026-12-18' } })).toBe(true)
  })
  it('reject a bad month key, a bad date and a non-string by', () => {
    expect(validPayConfirmations({ '2027-13': { ada: { at: 'x' } } })).toBe(false)
    expect(validPayConfirmations({ [month]: { ada: { at: 'x', by: 3 } } })).toBe(false)
    expect(validPayConfirmations({ [month]: { ada: { notYetOn: '23 December' } } })).toBe(false)
    expect(validPayConfirmations({ [month]: { ada: { notYetOn: '2026-12-23', notYetAt: '2026-12-23T09:00:00.000Z' } } })).toBe(true)
    expect(validPayConfirmations({ [month]: { ada: { notYetOn: '2026-12-23', notYetAt: 'nine' } } })).toBe(false)
    expect(validPayConfirmations({ [month]: { ada: { at: 'x', amountPence: -1 } } })).toBe(false)
    expect(validPayDates({ 'January': { ada: '2026-12-18' } })).toBe(false)
    expect(validPayDates({ [month]: { ada: '18/12/2026' } })).toBe(false)
    expect(validPayDates({ [month]: { ada: 5 } })).toBe(false)
  })
})

describe('in the document', () => {
  it('round-trips both sections', () => {
    const document = setPayDate(confirmPay(household(), month, 'ada', new Date('2026-12-23T08:00:00Z')), month, 'ben', '2026-12-18')
    expect(decodeBudgetDocument(JSON.parse(JSON.stringify(document)))).toStrictEqual(document)
  })
  it('drops an invalid section rather than refusing the budget', () => {
    const document = household()
    expect(decodeBudgetDocument({ ...document, payConfirmations: { bad: {} } })).toStrictEqual(document)
    expect(decodeBudgetDocument({ ...document, payDates: { [month]: { ada: 'soon' } } })).toStrictEqual(document)
    const good = setPayDate(document, month, 'ada', '2026-12-18')
    expect(decodeBudgetDocument({ ...good, payConfirmations: 'x' })).toStrictEqual(good)
  })
})

describe('payDateRange', () => {
  it('runs from the month before the usual date’s month to its end, and setPayDate holds to it', () => {
    const document = household()
    const range = payDateRange(document, month, 'ada')!
    expect(range).toEqual({ min: '2026-11-01', max: '2026-12-31' })
    expect(setPayDate(document, month, 'ada', range.min).payDates?.[month]?.ada).toBe(range.min)
    expect(setPayDate(document, month, 'ada', range.max).payDates?.[month]?.ada).toBe(range.max)
    expect(setPayDate(document, month, 'ada', dayBefore(range.min))).toBe(document)
    expect(setPayDate(document, month, 'ada', dayAfter(range.max))).toBe(document)
    expect(setPayDate(document, month, 'ada', '2027-02-15')).toBe(document)
    expect(setPayDate(document, month, 'ada', 'tomorrow')).toBe(document)
    expect(payDateRange(document, month, 'ben')).toBeUndefined()
  })

  it('still clears a date that is out of range', () => {
    expect(setPayDate({ ...household(), payDates: { [month]: { ada: '2027-02-15' } } }, month, 'ada', null).payDates).toBeUndefined()
  })
})

describe('restorePayRecord', () => {
  it('puts a person’s record back exactly, or removes it', () => {
    const document = newBudgetDocument()
    const said = new Date('2026-11-27T08:00:00Z'), snoozed = snoozePay(document, '2026-12', 'ada', '2026-11-27', said)
    expect(restorePayRecord(confirmPay(snoozed, '2026-12', 'ada', new Date('2026-11-27T09:00:00Z')), '2026-12', 'ada', { notYetOn: '2026-11-27', notYetAt: said.toISOString() })).toEqual(snoozed)
    expect(restorePayRecord(snoozed, '2026-12', 'ada', undefined)).toEqual(document)
  })
})
