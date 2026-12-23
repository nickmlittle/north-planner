import { afterEach, describe, expect, it, vi } from 'vitest'
import { bankMove, linked, reading } from '../test/bank'
import { baselineDocument } from '../test/baseline'
import type { AccountData, BankMove } from './accountData'
import { answerMove } from './bankMoveAnswers'
import { nameMoves, unnamedMoves } from './bankMoveNames'
import { paydayWindows, type PaydayStepWindow } from './bankPayday'
import { applyBank, withoutBank } from './bankRecords'
import { SETTLE_PAY_KEY } from './cardStatements'
import { addDays, localDate } from './cardTracker'
import { setPayDate } from './payConfirmation'

// The bank gives its times in UTC, and North counts days where the person is.

afterEach(() => { vi.unstubAllEnvs() })
const POTS = ['bills', 'groceries', 'amex-pot'], STEP = 'household:move:bills'
/** This clock time on this day, where the person is. */
const local = (date: string, time: string) => new Date(`${date}T${time}:00`).toISOString()
function bank(moves: BankMove[], at: string): AccountData {
  const { links, readings } = linked(Object.fromEntries(POTS.map(potId => [potId, reading(400000, at)])))
  return { links: links.map(link => ({ ...link, countsFrom: '2026-09-01T00:00:00.000Z' })), readings, moves }
}
const zone = (name: string) => { vi.stubEnv('TZ', name); expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(name) }

describe.each(['Europe/London', 'America/Los_Angeles', 'Pacific/Auckland'])('in %s', place => {
  // Pay lands around the day the clocks go back in 2026, and the day they go forward in 2027.
  it.each([['2026-11', '2026-10-25'], ['2026-11', '2026-10-24'], ['2027-04', '2027-03-28'], ['2027-04', '2027-03-27'], ['2026-11', '2026-10-30'], ['2027-04', '2027-03-30']])('knows a payday move for %s when pay lands on %s, to the minute at either end', (month, payday) => {
    zone(place)
    const document = ['ada', 'ben'].reduce((next, personId) => setPayDate(next, month, personId, payday), baselineDocument())
    const steps = paydayWindows(document, new Set(['bills']), month, month), step = steps.find(row => row.stepKey === STEP) as PaydayStepWindow
    expect(step).toMatchObject({ from: addDays(payday, -3), settledAfter: addDays(payday, 3) })
    const seen = (at: string) => nameMoves(document, bank([bankMove('a', 'bills', step.amountPence, at)], local(addDays(payday, 20), '12:00')))[0]!
    const isMade = (at: string) => { const { planned } = seen(at); return !!planned && 'stepKey' in planned && planned.month === month && planned.stepKey === STEP }
    const days = [-3, 0, 1, 3].map(day => addDays(payday, day))
    for (const day of days) for (const time of ['00:01', '01:30', '12:00', '23:59']) expect([day, time, isMade(local(day, time))]).toEqual([day, time, true])
    expect(isMade(local(addDays(payday, -4), '23:59'))).toBe(false)

    // Part of it counts from the first minute of payday to the last of the third day after.
    const part = (at: string) => nameMoves(document, bank([bankMove('a', 'bills', step.amountPence - 100, at)], local(addDays(payday, 20), '12:00')))[0]!.name
    expect([part(local(addDays(payday, -1), '23:59')), part(local(payday, '00:01')), part(local(addDays(payday, 3), '23:59')), part(local(addDays(payday, 4), '00:01'))]).toEqual([undefined, 'payday', 'payday', undefined])
    // What came before is asked about from payday, not a minute before.
    const early = bank([bankMove('a', 'bills', step.amountPence - 100, local(addDays(payday, -2), '00:01'))], local(addDays(payday, 5), '12:00'))
    const asked = (at: string) => unnamedMoves(document, early, localDate(new Date(at))).length
    expect([asked(local(addDays(payday, -1), '23:59')), asked(local(payday, '00:01'))]).toEqual([0, 1])
  })

  it('knows the card’s payment around either end of summer time, and takes it off again', () => {
    zone(place)
    for (const closeDate of ['2026-10-24', '2027-03-27']) {
      const document = baselineDocument(), key = `amex:${closeDate}`, bought = addDays(closeDate, -3), paid = local(addDays(closeDate, 1), '00:01')
      document.card = { ...document.card!, cards: document.card!.cards.map(card => ({ ...card, ...card.setAside ? { setAside: { ...card.setAside, fromCloseDate: '2026-09-01' } } : {} })), statements: {}, transactions: [{ id: 'shop', cardId: 'amex', date: bought, description: 'SHOP', merchant: 'SHOP', amountPence: 5000, kind: 'purchase', cardSuffix: '41001', statementKey: key, importedAt: local(bought, '18:00'), sort: { lines: [{ amountPence: 5000, destination: { kind: 'pot', potId: 'groceries' } }], by: 'person', at: local(bought, '18:00') } }] }
      const data = bank([bankMove('paid', 'amex-pot', -5000, paid)], local(addDays(closeDate, 2), '09:00'))
      const shown = applyBank(document, data, addDays(closeDate, 2))
      expect(shown.card!.statements[key]!.ticks![SETTLE_PAY_KEY]).toMatchObject({ amountPence: 5000, at: paid })
      expect(withoutBank(document, shown)).toStrictEqual(document)
      // Before midnight it was still open, so that wasn't it.
      expect(nameMoves(document, { ...data, moves: [bankMove('paid', 'amex-pot', -5000, local(closeDate, '23:59'))] })[0]!.name).toBeUndefined()
    }
  })

  it('takes in the other side of a move someone said was between two pots, across midnight', () => {
    zone(place)
    const sides = [bankMove('out', 'groceries', -4000, local('2026-10-25', '23:58')), bankMove('in', 'bills', 4000, local('2026-10-26', '00:03'))], data = bank(sides, local('2026-10-27', '09:00'))
    const said = answerMove(baselineDocument(), { provider: 'made-up', key: 'out' }, { kind: 'between-pots', otherPotId: 'bills' })
    expect(nameMoves(said, data).map(move => [move.key, move.moves.length, move.name])).toEqual([['out', 2, 'answered']])
  })
})
