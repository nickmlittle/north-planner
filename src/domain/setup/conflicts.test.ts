import { describe, expect, it } from 'vitest'
import { bankRows, bought, checked, dataFrom, finishOnServer, inPot, paydayMoves, potMove, potPair, PURCHASES, SETUP_DAY, setupHousehold, STEPS, type Setting, type StepPot } from '../../test/guidedSetup'
import { applyBank } from '../bankRecords'
import { nameMoves } from '../bankMoveNames'
import { movesModel } from '../moves'
import { setAsideCheck } from '../setAsideCheck'
import { recordMove } from '../setAside'
import { lastMoveRound } from '../sortPreview'
import { stepStatus } from '../transferTicks'
import type { Preview } from './preview'
import { answerConflict, answerOneAtATime, canFinish } from './steps'
import { EMPTY_DRAFT } from './setupData'

const ALL: StepPot[] = ['bills', 'holidays', 'ada-holidays', 'tax'], but = (...pots: StepPot[]) => ALL.filter(id => !pots.includes(id))
const change = (shown: Preview, potId: string) => shown.changes.find(row => row.potId === potId)!
const found = (shown: Preview, kind: string) => shown.conflicts.filter(row => row.kind === kind)
const one = (shown: Preview, kind: string) => { const rows = found(shown, kind); expect(rows).toHaveLength(1); return rows[0]! }
/** The same setting with one of its conflicts answered. */
const answer = (setting: Setting, kind: string, choice: string, index = 0): Setting => ({ ...setting, draft: answerConflict(setting.draft ?? EMPTY_DRAFT, found(checked(setting), kind)[index]!, choice) })
const labels = (row: { options: Array<{ label: string; detail: string }> }) => row.options.map(option => [option.label, option.detail])
/** Holidays: £100.00 to move in, not ticked, with what the bank shows. */
const holidays = (moves: ReturnType<typeof potMove>[], held = 51200 + moves.reduce((sum, row) => sum + row.pence, 0)): Setting =>
  ({ document: setupHousehold({ ticked: but('holidays'), balances: { holidays: 51200 } }), found: bankRows({ balances: { holidays: held }, moves: [...paydayMoves(but('holidays')), ...moves] }) })
const into = (pence: number, at = '2026-11-27T10:00:00Z') => potMove('holidays', pence, at)

it('has nothing to ask when everything matches', () => {
  const shown = checked({ document: setupHousehold(), found: bankRows() })
  expect(shown.conflicts).toEqual([])
  expect(shown).toMatchObject({ differ: 0, agree: 10, linkedPots: 10, stillTicked: ['Starling'] })
  expect(shown.changes.filter(row => row.changes)).toEqual([])
  expect(canFinish(shown)).toBe(true)
})

describe('a payday move already made', () => {
  it('is suggested when it is exactly what the step needs', () => {
    const setting = holidays([into(10000)]), shown = checked(setting), row = one(shown, 'payday')
    expect(row).toMatchObject({ must: false, answer: 'yes', say: '£100.00 went in on 27 November, the same as December’s move.', rows: [{ label: 'In the pot', north: 51200, bank: 61200 }] })
    expect(labels(row)).toEqual([['It was December’s £100.00', 'Nothing more to move in'], ['It was something else', '£100.00 still to move in']])
    expect(change(shown, 'holidays')).toMatchObject({ now: { held: 51200, into: 10000 }, after: { held: 61200 }, moveIn: 0, why: 'December’s £100.00 went in on 27 November' })
    const other = checked(answer(setting, 'payday', 'other'))
    expect(change(other, 'holidays')).toMatchObject({ after: { held: 61200, into: 10000 }, why: '£100.00 went in on 27 November, for something else' })
    expect(other.answers.acceptedMoves).toEqual([])
  })

  it.each([[9999, 'It was part of December’s £100.00', '£0.01 still to move in'], [10001, 'It included December’s £100.00', 'Nothing more to move in']])('of %i pence is asked about, with nothing chosen', (pence, label, detail) => {
    const setting = holidays([into(pence)]), shown = checked(setting), row = one(shown, 'payday-part')
    expect(row.must).toBe(true)
    expect(row.answer).toBeUndefined()
    expect(labels(row)[0]).toEqual([label, detail])
    expect(shown.blocks.balances).toEqual([row.key])
    expect(canFinish(shown)).toBe(false)
    expect(change(checked(answer(setting, 'payday-part', 'yes')), 'holidays').after.into ?? 0).toBe(Math.max(0, 10000 - pence))
  })

  it('counts two that add up to it together', () => {
    const shown = checked(holidays([into(7000), into(3000, '2026-11-28T10:00:00Z')])), row = one(shown, 'payday')
    expect(row.say).toBe('£70.00 and £30.00 went in on 27 and 28 November, the same as December’s move.')
    expect(change(shown, 'holidays').after.into).toBeUndefined()
  })

  it('asks for each of two that don’t, and the second goes by the first', () => {
    const setting = holidays([into(7000), into(2000, '2026-11-28T10:00:00Z')])
    expect(checked(setting).blocks.balances).toHaveLength(2)
    const first = answer(setting, 'payday-part', 'yes'), second = found(checked(first), 'payday-part')[1]!
    expect(second.say).toBe('£20.00 went in on 28 November. December’s move is £100.00, with £30.00 still to move.')
    expect(change(checked(answer(first, 'payday-part', 'yes', 1)), 'holidays').after.into).toBe(1000)
  })

  it.each([['exactly what the step needs', 10000], ['less', 4000], ['more', 13175]])('is never one from another pot, for %s', (_, pence) => {
    const shown = checked(holidays(potPair('bills', 'holidays', pence, '2026-11-27T10:00:00Z'), 51200 + pence))
    expect([...found(shown, 'payday'), ...found(shown, 'payday-part')]).toEqual([])
    expect(shown.blocks.balances).toEqual([])
    expect(shown.answers.acceptedMoves).toEqual([])
    expect(change(shown, 'holidays').after).toMatchObject({ held: 51200 + pence, into: 10000 })
  })

  it('stands when it was ticked by hand and came from another pot', () => {
    const shown = checked({ document: setupHousehold(), found: bankRows({ moves: [...paydayMoves(but('holidays')), ...potPair('bills', 'holidays', 10000, '2026-11-27T10:00:00Z')] }) })
    expect(found(shown, 'ticked')).toEqual([])
    expect(change(shown, 'holidays').after.into).toBeUndefined()
  })

  describe('beside a top-up North has on record', () => {
    const TOPPED = '2026-12-10T10:00:00Z'
    /** North has £23.50 moved from Spending to Holidays, and what the bank shows. */
    const toppedUp = (moves: ReturnType<typeof potMove>[]): Setting => {
      const setting = holidays(moves), card = setting.document.card!
      return { ...setting, document: { ...setting.document, card: { ...card, potMoves: [{ id: 'find:holidays:1', at: '2026-12-10T10:00:03.000Z', from: inPot('spending'), to: inPot('holidays'), pence: 2350 }] } } }
    }
    it('isn’t asked about: it is counted already', () => {
      const shown = checked(toppedUp([into(2350, TOPPED)]))
      expect(shown.conflicts.filter(row => row.potIds.includes('holidays'))).toEqual([])
      expect(change(shown, 'holidays')).toMatchObject({ now: { held: 53550, into: 10000 }, after: { held: 53550, into: 10000 }, changes: false })
    })
    it.each([['another amount', into(2349, TOPPED)], ['another time', into(2350, '2026-12-10T10:10:04Z')]])('asks about %s', (_, move) => {
      expect(found(checked(toppedUp([move])), 'payday-part')).toHaveLength(1)
    })
    it('takes one move of two alike', () => {
      expect(found(checked(toppedUp([into(2350, TOPPED), into(2350, '2026-12-10T10:01:00Z')])), 'payday-part')).toHaveLength(1)
    })
  })

  it.each([
    ['three days before payday', '2026-11-24T00:00:00Z', true], ['a minute earlier', '2026-11-23T23:59:00Z', false],
    ['the last minute before the look-back', '2026-12-17T09:11:59Z', true],
  ])('counts from %s', (_, at, counts) => {
    expect(found(checked(holidays([into(10000, at)])), 'payday')).toHaveLength(counts ? 1 : 0)
  })

  it('isn’t one that went straight back out, or that the bank made by itself', () => {
    expect(checked(holidays([into(10000), into(-10000, '2026-11-27T11:00:00Z')])).conflicts).toEqual([])
    expect(found(checked(holidays([potMove('holidays', 10000, '2026-11-27T10:00:00Z', { label: 'round-up' })])), 'payday')).toEqual([])
  })

  it('is asked about once for a step ticked for less than the plan now has', () => {
    const document = setupHousehold({ balances: { holidays: 61200 } })
    document.ticks!['2026-12']!['household:move:holidays'] = { ...document.ticks!['2026-12']!['household:move:holidays']!, amountPence: 6000 }
    const setting: Setting = { document, found: bankRows({ moves: [...paydayMoves(but('holidays')), into(6000), into(4000, '2026-12-01T10:00:00Z')] }) }, shown = checked(setting)
    expect(one(shown, 'payday').say).toBe('£40.00 went in on 1 December, the same as December’s move.')
    expect(shown.answers.uncountedTicks).toEqual([{ sourceId: 'source-holidays', month: '2026-12', stepKey: 'household:move:holidays' }])
    expect(stepStatus(shown.applied.ticks!['2026-12'], 'household:move:holidays', 10000)).toMatchObject({ state: 'done', tickedPence: 10000 })
  })

  it('is one answer for several alike, which can be taken one at a time', () => {
    const setting: Setting = { document: setupHousehold({ ticked: ['bills'], balances: { holidays: 51200, 'ada-holidays': 9000, tax: 75000 } }), found: bankRows() }, shown = checked(setting), row = one(shown, 'payday')
    expect(row).toMatchObject({ title: '3 payday moves', answer: 'yes', say: '£100.00, £150.00 and £900.00 went in on 27 November, the same as December’s moves.' })
    expect(row.rows.map(line => line.label).sort()).toEqual(['Holidays · Ada', 'Holidays · Joint', 'Tax savings'])
    expect(labels(row)).toEqual([['They were December’s moves', 'Nothing more to move in'], ['They were something else', '£1,150.00 still to move in']])
    expect(checked(answer(setting, 'payday', 'other')).changes.reduce((sum, pot) => sum + (pot.after.into ?? 0), 0)).toBe(115000)
    const apart = { ...setting, draft: answerOneAtATime(EMPTY_DRAFT) }
    expect(found(checked(apart), 'payday')).toHaveLength(3)
    // Given different answers, they stay apart.
    expect(found(checked({ ...answer(apart, 'payday', 'other'), draft: { ...answer(apart, 'payday', 'other').draft!, oneAtATime: undefined } }), 'payday')).toHaveLength(3)
  })
})

describe('a step ticked but not made', () => {
  const setting: Setting = { document: setupHousehold({ balances: { tax: 255000 } }), found: bankRows({ moves: paydayMoves(but('tax')) }) }

  it('must be answered, and asks again for what never moved', () => {
    const shown = checked(setting), row = one(shown, 'ticked')
    expect(row).toMatchObject({ must: true, say: 'December’s £900.00 is ticked, but Made-up bank doesn’t show it.' })
    expect(labels(row)).toEqual([['It still needs moving', 'North asks you to move £900.00 in'], ['I don’t need to move it', 'North won’t ask you to']])
    expect(shown.blocks.balances).toEqual([row.key])
    const make = checked(answer(setting, 'ticked', 'make'))
    expect(change(make, 'tax')).toMatchObject({ after: { held: 165000, into: 90000 }, moveIn: 90000, why: 'December’s £900.00 was ticked but not moved' })
    const leave = checked(answer(setting, 'ticked', 'other'))
    expect(change(leave, 'tax')).toMatchObject({ after: { held: 165000 }, moveIn: 0, why: 'You don’t need to move December’s £900.00' })
    expect(leave.answers.uncountedTicks).toEqual([])
  })

  it('asks only for the rest when some of it moved', () => {
    const part: Setting = { ...setting, found: bankRows({ moves: [...paydayMoves(but('tax')), potMove('tax', 89999, '2026-11-28T10:00:00Z')], balances: { tax: 254999 } }) }
    expect(one(checked(part), 'ticked').say).toBe('December’s £900.00 is ticked, but only £899.99 went in on 28 November.')
    expect(change(checked(answer(part, 'ticked', 'make')), 'tax').after.into).toBe(1)
  })

  it('isn’t asked about for more than was ticked, or for an earlier payday', () => {
    expect(found(checked({ ...setting, found: bankRows({ moves: [...paydayMoves(but('tax')), potMove('tax', 90001, '2026-11-28T10:00:00Z')], balances: { tax: 255001 } }) }), 'ticked')).toEqual([])
  })
})

describe('money already moved to the card’s pot', () => {
  const setting: Setting = { document: setupHousehold({ setAside: 42630, balances: { groceries: 36820 }, purchases: [bought('shop', '2026-12-05', 14420, inPot('groceries'))] }), found: bankRows({ moves: [...paydayMoves(), ...potPair('groceries', 'amex-pot', 6000, '2026-12-14T10:00:00Z')] }) }

  it('is suggested when it explains the pot’s difference', () => {
    const shown = checked(setting), row = one(shown, 'card-money')
    expect(row).toMatchObject({ title: 'Groceries and Amex', must: false, answer: 'yes', say: '£60.00 went from Groceries to the Amex pot on 14 December.', rows: [{ label: 'In Groceries', north: 36820, bank: 30820 }, { label: 'In Amex', north: 42630, bank: 48630 }] })
    expect(labels(row)).toEqual([['It was for purchases still to move', '£84.20 to move, not £144.20'], ['It was something else', '£144.20 still to move. The Amex pot keeps the £60.00 for later purchases']])
    expect(change(shown, 'groceries')).toMatchObject({ now: { out: 14420 }, after: { held: 30820, out: 8420 }, why: '£60.00 went to the Amex pot on 14 December' })
    expect(change(shown, 'amex-pot')).toMatchObject({ after: { held: 48630 }, why: '£60.00 came in from Groceries on 14 December' })
    expect(shown.answers).toMatchObject({ movedBefore: [{ kind: 'pot', sourceId: 'source-groceries', pence: 6000 }], heldAtStart: [] })
  })

  it('is held for later purchases when it was something else', () => {
    const shown = checked(answer(setting, 'card-money', 'other'))
    expect(change(shown, 'groceries').after).toMatchObject({ out: 14420, left: 16400 })
    expect(shown.answers).toMatchObject({ movedBefore: [], heldAtStart: [{ sourceId: 'source-amex-pot', pence: 6000 }] })
    expect(setAsideCheck(shown.applied, 'amex', '2026-12-17')!.state).toBe('matches')
    expect(found(shown, 'card-extra')).toEqual([])
  })

  it('isn’t suggested when the difference isn’t exactly that, and never blocks', () => {
    const shown = checked({ ...setting, found: bankRows({ balances: { 'amex-pot': 48631 }, moves: setting.found.moves }) })
    expect(one(shown, 'card-money').answer).toBeUndefined()
    expect(canFinish(shown)).toBe(true)
  })

  it('covers part of a purchase: £100.00 of £70.00 and £50.00 leaves £20.00', () => {
    const shown = checked({ document: setupHousehold({ balances: { groceries: 40820 }, purchases: [bought('one', '2026-12-05', 7000, inPot('groceries')), bought('two', '2026-12-06', 5000, inPot('groceries'))] }),
      found: bankRows({ balances: { 'amex-pot': 58630 }, moves: [...paydayMoves(), ...potPair('groceries', 'amex-pot', 10000, '2026-12-14T10:00:00Z')] }) })
    expect(change(shown, 'groceries').after.out).toBe(2000)
  })

  it('leaves out what was recorded by hand', () => {
    const { document } = setting, recorded = recordMove(document, 'amex', ['shop'], new Date('2026-12-14T09:00:00Z'), 'by-hand')
    expect(found(checked({ document: recorded, found: bankRows({ balances: { 'amex-pot': 57050, groceries: 22400 }, moves: [...paydayMoves(), ...potPair('groceries', 'amex-pot', 14420, '2026-12-14T10:00:00Z')] }) }), 'card-money')).toEqual([])
  })

  it('is never shown as moved on the day setup is finished', () => {
    const shown = checked(setting), { accounts } = movesModel(shown.applied, SETUP_DAY)
    expect(accounts.flatMap(row => row.rows)).toMatchObject([{ label: 'Groceries', pence: 8420 }])
    expect(accounts[0]!.rows[0]).not.toHaveProperty('moved')
    expect(lastMoveRound(shown.applied, SETUP_DAY)).toBeUndefined()
  })

  it('dates only the money that wasn’t recorded', () => {
    const document = setupHousehold({ setAside: 42630, balances: { groceries: 36820 }, purchases: [bought('early', '2026-12-02', 5000, inPot('groceries')), bought('shop', '2026-12-05', 14420, inPot('groceries'))] })
    const shown = checked({ document: recordMove(document, 'amex', ['early'], new Date('2026-12-08T09:00:00Z'), 'by-hand'), found: bankRows({ balances: { groceries: 25820, 'amex-pot': 53630 }, moves: [...paydayMoves(), ...potPair('groceries', 'amex-pot', 5000, '2026-12-08T10:00:00Z'), ...potPair('groceries', 'amex-pot', 6000, '2026-12-14T10:00:00Z')] }) })
    expect(one(shown, 'card-money')).toMatchObject({ answer: 'yes', say: '£60.00 more went from Groceries to the Amex pot on 14 December.' })
    expect(change(shown, 'amex-pot').why).toBe('£60.00 more came in from Groceries on 14 December')
  })

  it('never says money went back when it was recorded and the bank doesn’t show it', () => {
    const recorded = recordMove(setting.document, 'amex', ['shop'], new Date('2026-12-08T09:00:00Z'), 'by-hand')
    const shown = checked({ document: recorded, found: bankRows({ balances: { groceries: 30820, 'amex-pot': 48630 }, moves: setting.found.moves }) }), said = JSON.stringify([shown.changes.map(row => row.why), shown.conflicts.map(row => row.say)])
    expect(said).not.toMatch(/went back|came back/)
    expect(change(shown, 'amex-pot').why).toContain('North has £84.20 more moved from Groceries than Made-up bank shows')
  })

  it('knows someone’s own main balance by who sent it', () => {
    const document = setupHousehold({ purchases: [bought('book', '2026-12-08', 5820, inPot('ada-spending'))] })
    document.budget.pots = document.budget.pots.map(pot => pot.id === 'ada-spending' ? { ...pot, main: true } : pot)
    const rows = bankRows({ without: ['ada-spending'], balances: { 'amex-pot': 54450 }, moves: [...paydayMoves().filter(row => row.potId !== 'source-ada-spending'), potMove('amex-pot', 5820, '2026-12-14T10:00:00Z', { fromOtherAccount: true, sentBy: 'ada' })] })
    const shown = checked({ document, found: rows })
    expect(one(shown, 'card-money').say).toBe('£58.20 came into the Amex pot from Ada on 14 December. Spending · Ada has £58.20 still to move.')
    expect(shown.answers.movedBefore).toEqual([{ kind: 'account', sourceId: 'source-ada', pence: 5820 }])
    expect(change(shown, 'ada-spending').after.out).toBeUndefined()
  })

  it('counts the main balance’s own for its purchases', () => {
    const shown = checked({ document: setupHousehold({ balances: { spending: 31900 } }), found: bankRows({ balances: { 'amex-pot': 55230, spending: 25300 }, moves: [...paydayMoves(), potMove('amex-pot', 6600, '2026-12-14T10:00:00Z')] }) })
    expect(change(shown, 'spending')).toMatchObject({ now: { out: 6600, left: 25300 }, after: { held: 25300, left: 25300 } })
    expect(change(shown, 'spending').after.out).toBeUndefined()
    expect(one(shown, 'card-extra').say).toBe('Made-up bank shows £66.00 more. £66.00 came in from Spending on 14 December.')
  })
})

describe('the card’s pot, when nothing explains it', () => {
  const plain = { main: false, purchases: PURCHASES.filter(row => row.id !== 'meal') }
  it('holds more as moved ahead, with the other adult’s money under their name', () => {
    const shown = checked({ document: setupHousehold(plain), found: bankRows({ main: false, balances: { 'amex-pot': 55270 }, moves: [...paydayMoves(), potMove('amex-pot', 3140, '2026-12-15T10:00:00Z', { fromOtherAccount: true, sentBy: 'ben' })] }) }), row = one(shown, 'card-extra')
    expect(row.options).toEqual([])
    expect(row.say).toBe('Made-up bank shows £66.40 more. £31.40 came in from Ben on 15 December. North can’t match the other £35.00 to a purchase.')
    expect(row.note).toBe('North will count the £35.00 as moved ahead, waiting for purchases to be sorted. Ben’s £31.40 stays as Ben’s.')
    expect(change(shown, 'amex-pot').why).toBe('£31.40 came in from Ben on 15 December, and £35.00 is waiting for purchases to be sorted')
    expect(setAsideCheck(shown.applied, 'amex', '2026-12-17')).toMatchObject({ state: 'matches', movedAheadPence: 3500, waitingForTick: [{ personId: 'ben', pence: 3140 }] })
    expect(canFinish(shown)).toBe(true)
  })

  it.each([1, 3500])('asks for the %i pence it is short', pence => {
    const shown = checked({ document: setupHousehold(plain), found: bankRows({ main: false, balances: { 'amex-pot': 48630 - pence } }) }), short = pence === 1 ? '£0.01' : '£35.00'
    expect(one(shown, 'card-short')).toMatchObject({ options: [], say: `Made-up bank shows ${short} less than this pot’s purchases need. North can’t tell why.`, note: `The pot is ${short} short, so North will ask you to move that in.` })
    expect(change(shown, 'amex-pot')).toMatchObject({ after: { into: pence }, moveIn: pence })
    expect(canFinish(shown)).toBe(true)
  })

  it('says it counts for the main balance’s purchases when those are still to move', () => {
    const shown = checked({ document: setupHousehold(), found: bankRows({ balances: { 'amex-pot': 52130 } }) })
    expect(one(shown, 'card-extra').note).toBe('North will count £35.00 for Spending’s purchases.')
    expect(change(shown, 'spending').after.out).toBe(3100)
  })

  it('never calls money from a pot that is left out extra', () => {
    const setting: Setting = { document: setupHousehold(plain), found: bankRows({ main: false, balances: { 'amex-pot': 53630 }, extra: [['old', 'Going out', false, 0]], moves: [...paydayMoves(), ...potPair('old', 'amex-pot', 5000, '2026-12-10T10:00:00Z')] }) }
    const shown = checked(setting)
    expect(shown.matching.questions).toMatchObject([{ kind: 'not-in-north', answer: 'leave' }])
    expect(setAsideCheck(shown.applied, 'amex', '2026-12-17')).toMatchObject({ state: 'matches', movedAheadPence: 5000 })
  })
})

describe('the card’s bill', () => {
  const purchases = PURCHASES.filter(row => row.id !== 'meal')
  const setting: Setting = { document: setupHousehold({ purchases }), found: bankRows({ balances: { 'amex-pot': 0 }, moves: [...paydayMoves(), potMove('amex-pot', -48630, '2026-12-16T07:00:00Z')] }) }
  it('paid at the bank isn’t asked for again', () => {
    const shown = checked(setting)
    expect(one(shown, 'card-bill')).toMatchObject({ answer: 'yes', say: '£486.30 left the Amex pot on 16 December, the same as the November Amex bill.' })
    expect(shown.applied.card!.statements['amex:2026-11-24']!.ticks).toBeDefined()
    expect(change(shown, 'amex-pot').after.into).toBeUndefined()
    expect(change(checked(answer(setting, 'card-bill', 'other')), 'amex-pot').after.into).toBe(48630)
  })
  it('not paid yet stays to pay', () => expect(checked({ document: setupHousehold(), found: bankRows() }).applied.card!.statements['amex:2026-11-24']?.ticks).toBeUndefined())
})

describe('a balance that differs', () => {
  it('is only an amount when nothing explains it', () => {
    const shown = checked({ document: setupHousehold(), found: bankRows({ balances: { spending: 30060 } }) }), row = one(shown, 'unexplained')
    expect(row).toMatchObject({ rows: [{ label: 'Main balance', north: 31900, bank: 30060 }], options: [], say: 'Made-up bank shows £18.40 less. North can’t tell why.', note: 'North will use Made-up bank’s balance, so £234.60 is left to spend, not £253.00.' })
    expect(change(shown, 'spending')).toMatchObject({ now: { left: 25300 }, after: { left: 23460 }, why: 'Made-up bank shows £18.40 less. North can’t tell why.' })
  })
  it('is said last, after what is known', () => {
    const shown = checked({ document: setupHousehold(), found: bankRows({ balances: { spending: 30060, 'amex-pot': 49760 } }) })
    expect(change(shown, 'spending').why).toBe('£11.30 in the Amex pot counts for its purchases, and Made-up bank shows £18.40 less. North can’t tell why.')
  })
  it('says why less is left to spend when only that changes', () => {
    const shown = checked({ document: setupHousehold({ balances: { 'ada-spending': 3000 } }), found: bankRows({ balances: { 'ada-spending': 3000 } }) })
    expect(change(shown, 'ada-spending')).toMatchObject({ now: { held: 3000, left: 12000 }, after: { held: 3000, out: 5820, left: 0 }, why: 'Made-up bank shows £30.00 in it, with £58.20 to move to the Amex pot' })
  })
  it('names a move only when it is exactly the difference', () => {
    const show = (pence: number) => one(checked({ document: setupHousehold(), found: bankRows({ balances: { rent: pence }, moves: [...paydayMoves(), potMove('rent', 2000, '2026-12-12T10:00:00Z')] }) }), 'unexplained').say
    expect(show(2000)).toBe('Made-up bank shows £20.00 more. £20.00 went in on 12 December.')
    expect(show(2001)).toBe('Made-up bank shows £20.01 more. North can’t tell why.')
  })
  it('isn’t a difference when North never had one', () => {
    const shown = checked({ document: setupHousehold({ balances: { rent: undefined } }), found: bankRows({ balances: { rent: 500 } }) })
    expect(shown.conflicts).toEqual([])
    expect(change(shown, 'rent')).toMatchObject({ lines: [{ key: 'held', after: 500 }], why: 'Made-up bank’s balance, which North didn’t have' })
  })
})

it('settles three kinds at once in the same household, one of them twice in one pot', () => {
  const setting: Setting = { document: setupHousehold({ ticked: but('holidays'), setAside: 42630, balances: { holidays: 51200, groceries: 36820, tax: 255000 }, purchases: [bought('shop', '2026-12-05', 14420, inPot('groceries'))] }),
    found: bankRows({ balances: { holidays: 61100, spending: 30060 }, moves: [...paydayMoves(but('tax')), ...potPair('groceries', 'amex-pot', 6000, '2026-12-14T10:00:00Z')] }) }
  const shown = checked(answer(setting, 'ticked', 'make'))
  expect(shown.conflicts.map(row => `${row.kind} ${row.title}`).sort()).toEqual(['card-money Groceries and Amex', 'payday Holidays', 'ticked Tax savings', 'unexplained Holidays', 'unexplained Spending'])
  expect(shown.conflicts[0]!.kind).toBe('ticked')
  expect(change(shown, 'holidays').why).toBe('December’s £100.00 went in on 27 November, and Made-up bank shows £1.00 less than that. North can’t tell why.')
  // One question about two pots is gone back to from the first alone.
  expect(shown.changes.filter(row => row.conflict).map(row => row.potId).sort()).toEqual(['groceries', 'holidays', 'tax'])
  expect(shown).toMatchObject({ differ: 5, agree: 5, blocks: { match: [], balances: [] } })
  expect(Object.fromEntries(shown.changes.map(row => [row.potId, row.after.into ?? 0]).filter(([, pence]) => pence))).toEqual({ tax: 90000 })
})

it('asks again when what an answer was about has changed', () => {
  const setting = answer(holidays([into(9000)]), 'payday-part', 'yes')
  expect(canFinish(checked(setting))).toBe(true)
  const edited = structuredClone(setting.document)
  edited.budget.items = JSON.parse(JSON.stringify(edited.budget.items).replaceAll('10000', '12000')) as typeof edited.budget.items
  expect(checked({ ...setting, document: edited }).blocks.balances).toHaveLength(1)
})

it('misses no move made while setup is open, however late Finish is pressed', () => {
  const document = setupHousehold({ ticked: ['bills'], balances: { holidays: 51200, 'ada-holidays': 9000, tax: 75000 } }), late = potMove('tax', 90000, '2026-12-17T09:31:00Z')
  const first = bankRows({ balances: { tax: 75000 }, moves: paydayMoves(but('tax')) }), shown = checked({ document, found: first })
  const server = finishOnServer(first, shown.answers, document), after = { ...server, moves: [...server.moves, late], readings: server.readings.map(row => row.sourceId === 'source-tax' ? { ...row, pence: 165000, confirmedAt: '2026-12-18T08:00:00Z' } : row) }
  const next = applyBank(document, dataFrom(after, document), '2026-12-18')
  for (const id of ALL) expect(stepStatus(next.ticks!['2026-12'], STEPS[id][0], STEPS[id][1]).state, id).toBe('done')
  expect(nameMoves(document, dataFrom(after, document)).every(move => move.name)).toBe(true)
  // And when the refresh at Finish brings it.
  const again = checked({ document, found: bankRows({ at: '2026-12-17T09:32:00Z', moves: [...first.moves, late] }) })
  expect(again.changes.some(row => row.after.into)).toBe(false)
})
