import { afterEach, describe, expect, it, vi } from 'vitest'
import { bankRows, checked, dataFrom, finishOnServer, paydayMoves, potMove, setupHousehold, STEPS, type Setting } from '../../test/guidedSetup'
import { applyBank } from '../bankRecords'
import { addDays } from '../cardTracker'
import { setLiveOn } from '../liveOn'
import { confirmPay, setPayDate } from '../payConfirmation'
import { stepStatus } from '../transferTicks'
import type { Preview } from './preview'
import { EMPTY_DRAFT, lookBackFrom } from './setupData'
import { answerConflict } from './steps'

// Set up on any day, around payday, the end of a month and the clocks changing.

afterEach(() => { vi.unstubAllEnvs() })
const [STEP, PENCE] = STEPS.holidays
const into = (shown: Preview, potId: string) => shown.changes.find(row => row.potId === potId)!.after.into ?? 0
const about = (shown: Preview) => shown.conflicts.filter(row => row.kind.startsWith('payday'))

describe('around payday, 27 November', () => {
  const none = (today: string, moves: ReturnType<typeof potMove>[]): Setting => {
    const document = setupHousehold({ ticked: [] })
    delete document.ticks!['2026-12']
    return { document, today, since: lookBackFrom(document, today), found: bankRows({ at: `${today}T18:00:00Z`, moves }) }
  }
  it('asks for nothing the day before, and counts what was moved early', () => {
    const shown = checked(none('2026-11-26', [potMove('holidays', PENCE, '2026-11-26T09:00:00Z')]))
    expect(stepStatus(shown.applied.ticks?.['2026-12'], STEP, PENCE).state).toBe('done')
    expect(into(shown, 'tax')).toBe(0)
  })
  it.each(['2026-11-27', '2026-11-30', '2026-12-01'])('half done on %s, asks only for the other half', today => {
    const shown = checked(none(today, paydayMoves(['bills', 'holidays'])))
    expect([into(shown, 'bills'), into(shown, 'holidays'), into(shown, 'ada-holidays'), into(shown, 'tax')]).toEqual([0, 0, 15000, 90000])
  })
  it('goes on from a setup reopened the next day', () => {
    const first = none('2026-11-30', paydayMoves(['bills', 'holidays'])), shown = checked(first), later = none('2026-12-01', [...first.found.moves, potMove('tax', 90000, '2026-11-30T20:00:00Z')])
    const draft = { ...EMPTY_DRAFT, answers: Object.fromEntries(shown.conflicts.map(row => [row.key, row.answer ?? 'other'])) }
    expect(into(checked({ ...later, draft }), 'tax')).toBe(0)
    expect(into(checked({ ...later, draft }), 'holidays')).toBe(0)
  })
})

describe.each(['Europe/London', 'America/Los_Angeles', 'Pacific/Auckland'])('in %s', zone => {
  const local = (date: string, time: string) => new Date(`${date}T${time}:00`).toISOString()
  it.each(['2027-03-28', '2027-03-31'])('counts a move to the minute when pay lands on %s', payday => {
    vi.stubEnv('TZ', zone)
    let document = setupHousehold({ purchases: [] })
    for (const id of ['ada', 'ben']) document = setPayDate(document, '2027-04', id, payday)
    const ticks = document.ticks!['2026-11']!
    document.ticks = { ...document.ticks, '2027-01': ticks, '2027-02': ticks, '2027-03': ticks }
    const today = addDays(payday, 9), at = local(today, '12:00')
    const made = (when: string) => {
      const shown = checked({ document, today, since: lookBackFrom(document, today), found: bankRows({ at, moves: [potMove('holidays', PENCE, when)] }) })
      return stepStatus(shown.applied.ticks?.['2027-04'], STEP, PENCE).state === 'done'
    }
    expect([local(addDays(payday, -4), '23:59'), local(addDays(payday, -3), '00:01'), local(payday, '00:01'), local(payday, '23:59'), local(today, '11:59')].map(made)).toEqual([false, true, true, true, true])
  })
})

it.each([['2026-12-17T09:12:00.122Z', false], ['2026-12-17T09:12:00.123Z', true]])('a move at %s counts by itself: %s', (at, counts) => {
  const document = setupHousehold({ ticked: ['bills', 'holidays', 'ada-holidays'], balances: { tax: 75000 } })
  const setting: Setting = { document, found: bankRows({ moves: [...paydayMoves(['bills', 'holidays', 'ada-holidays']), potMove('tax', 90000, at)] }) }, shown = checked(setting)
  // From the moment counting starts nobody has to agree to it. Before, someone does.
  expect(shown.answers.acceptedMoves).toHaveLength(counts ? 0 : 1)
  expect(shown.conflicts).toHaveLength(counts ? 0 : 1)
  expect(into(shown, 'tax')).toBe(0)
})

it('says nothing of a step ticked ahead, before the bank could show it', () => {
  const document = setupHousehold()
  document.ticks!['2027-01'] = { [STEP]: { amountPence: PENCE, at: '2026-12-16T09:00:00.000Z', by: 'ada' } }
  expect(checked({ document, found: bankRows() }).conflicts.filter(row => row.kind === 'ticked')).toEqual([])
})

describe('pay above a set amount', () => {
  const REST = 'ada:move:extra:rest:tax'
  const paid = () => {
    const document = setupHousehold({ ticked: ['bills', 'holidays', 'ada-holidays', 'tax'] })
    document.budget = setLiveOn(document.budget, '2026-12', 'ada', { restPotId: 'tax' })
    return document
  }
  const confirmed = () => confirmPay(paid(), '2026-12', 'ada', new Date('2026-11-27T09:00:00Z'), 'ada', 500000)
  const found = (pence: number) => bankRows({ balances: { tax: 165000 + pence }, moves: [...paydayMoves(), potMove('tax', pence, '2026-11-28T10:00:00Z')] })
  it.each([[100000, 0], [99999, 1]])('moved already, %i pence, leaves %i to move', (pence, left) => {
    const setting: Setting = { document: confirmed(), found: found(pence) }, shown = checked(setting), row = about(shown)
    expect(row).toHaveLength(1)
    const done = checked({ ...setting, draft: answerConflict(EMPTY_DRAFT, row[0]!, 'yes') })
    expect(into(done, 'tax')).toBe(left)
    const after = applyBank(done.document, dataFrom(finishOnServer(setting.found, done.answers, done.document), done.document), '2026-12-17')
    expect(after.ticks!['2026-12']![REST]!.amountPence).toBe(pence)
    expect(into(checked({ ...setting, draft: answerConflict(EMPTY_DRAFT, row[0]!, 'other') }), 'tax')).toBe(100000)
  })
  it('isn’t asked about until someone says what came in', () => {
    const shown = checked({ document: paid(), found: found(100000) })
    expect(about(shown)).toEqual([])
    expect(shown.blocks.balances).toEqual([])
  })
})
