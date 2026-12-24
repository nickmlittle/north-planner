import { describe, expect, it } from 'vitest'
import { bankMove, bankPair } from '../test/bank'
import { transfer, transfers } from '../test/northMoves'
import { baselineDocument } from '../test/baseline'
import { LIVE_ON_RULE, liveOnExample } from '../test/liveOnExample'
import { bankData, JOINT_POTS, paidIn, saidFor, withBank, withSpare } from '../test/linkedHousehold'
import type { BankMove } from './accountData'
import { answerMove } from './bankMoveAnswers'
import { nameMoves } from './bankMoveNames'
import type { BudgetDocument } from './budgetDocument'
import { seeByHand } from './byHandSeen'
import { paydayByHand } from './movedByHand'
import { householdState } from './householdState'
import { canBeNorths, isPaydayOpen, isTicked, keepPayday, northsPayday, paydayFrom, waitsForSends } from './paydayMoves'
import { setPayDate } from './payConfirmation'
import { HOUSEHOLD } from './personTransfers'
import { paydayMonth, paydayMonths } from './sectionsModel'
import { setStepTick } from './transferTicks'

const MONTH = '2026-12', TODAY = '2026-12-09'
const BILLS = 'household:move:bills', EMERGENCY = 'household:move:emergency'
const sends: Array<[string, number]> = [['ada:fund:joint', 221545], ['ada:fund:saving', 70475], ['ben:fund:joint', 155227], ['ben:fund:saving', 78448], ['ben:fund:ada', 43670], ['ada:fund:ben', 81074]]
/** Every send into a joint account and between the adults ticked, but for these, and any other amounts. */
const sent = (except: string[] = [], other: Record<string, number> = {}): BudgetDocument => sends.filter(([key]) => !except.includes(key))
  .reduce((next, [key, pence]) => setStepTick(next, MONTH, key, other[key] ?? pence, new Date('2026-11-30T09:00:00Z'), key.split(':')[0]), paidIn())
const stepIn = (document: BudgetDocument, id: string) => { const state = paydayMonth(document, MONTH, TODAY); return { state, step: [...state.people.flatMap(row => row.steps), ...state.joint.steps].find(step => step.id === id)! } }
const waits = (document: BudgetDocument, id: string) => { const { state, step } = stepIn(document, id); return waitsForSends(state, step).map(row => `${row.personId} ${row.step.id}`) }

describe('what a move waits for', () => {
  it('is both shares, whichever joint account it’s in', () => {
    expect(waits(sent(), BILLS)).toEqual([])
    expect(waits(paidIn(), BILLS)).toEqual(['ada ada:fund:joint', 'ada ada:fund:saving', 'ben ben:fund:joint', 'ben ben:fund:saving'])
    expect(waits(sent(['ben:fund:joint']), BILLS)).toEqual(['ben ben:fund:joint'])
    expect(waits(sent(['ben:fund:joint']), EMERGENCY)).toEqual(['ben ben:fund:joint'])
  })
  it('is the rest of a share sent for less than is needed now', () => {
    expect(waits(sent([], { 'ben:fund:joint': 150000 }), BILLS)).toEqual(['ben ben:fund:joint'])
  })
  it('agrees with the domain’s own word on whether the joint moves are ready', () => {
    for (const document of [paidIn(), sent(), sent(['ada:fund:saving']), sent([], { 'ben:fund:joint': 150000 }), sent([], { 'ben:fund:joint': 160000 })])
      expect(paydayMonth(document, MONTH, TODAY).joint.ready).toBe(!waits(document, BILLS).length)
  })
  it('is your own send into the account, and someone else’s money it includes', () => {
    expect(waits(sent(), 'ada:move:ada-spend')).toEqual(['ada ada:fund:ada'])
    expect(waits(sent(['ben:fund:ada']), 'ada:move:ada-spend')).toEqual(['ada ada:fund:ada', 'ben ben:fund:ada'])
    expect(waits(setStepTick(sent(), MONTH, 'ada:fund:ada', 69872, new Date(), 'ada'), 'ada:move:ada-spend')).toEqual([])
  })
})

describe('which moves can be North’s', () => {
  const north = (document: BudgetDocument, id: string) => { const linked = withBank(document, bankData(), TODAY); return canBeNorths(linked, stepIn(linked, id).step) }
  it('are those into a linked pot, and never the card’s', () => {
    expect([BILLS, EMERGENCY, 'ada:fund:joint'].map(id => north(sent(), id))).toEqual([true, false, false])
    const linked = withBank(sent(), bankData(), TODAY)
    expect(canBeNorths(linked, { ...stepIn(linked, BILLS).step, to: 'amex-pot' })).toBe(false)
  })
  it('aren’t one someone ticked, whatever has moved since', () => {
    expect([undefined, { by: 'bank:made-up' }, { by: 'ada' }, {}, { by: 'bank:made-up', onLinked: true as const }].map(isTicked)).toEqual([false, false, true, true, true])
  })
})

describe('when a payday’s moves count', () => {
  it('is from three days before the first pay, and no sooner, as the bank’s record has it', () => {
    const unsaid = { ...paidIn(), payConfirmations: {} } as BudgetDocument
    expect(['2026-11-23', '2026-11-24', '2026-12-20', '2026-12-21'].map(day => isPaydayOpen(unsaid, MONTH, 'ada', day))).toEqual([false, true, true, false])
  })
  // January's pay comes on 24 December, so its moves begin on the 21st.
  it('is once the next one’s moves have begun, which is when the bank’s record stops ticking this one’s', () => {
    const SPENDING = 'ada:move:ada-spend', isNamed = (day: string) => nameMoves(paidIn(), bankData([bankMove('m', 'ada-spend', 113542, `${day}T10:00:00.000Z`)], { pots: ['ada-spend'], at: `${day}T12:00:00.000Z` })).some(move => move.name === 'payday' && JSON.stringify(move.planned) === JSON.stringify({ kind: 'planned', month: MONTH, stepKey: SPENDING }))
    for (const [day, over] of [['2026-12-04', false], ['2026-12-20', false], ['2026-12-21', true], ['2027-01-04', true]] as const) {
      expect(!isPaydayOpen(paidIn(), MONTH, 'ada', day)).toBe(over)
      expect(isNamed(day)).toBe(!over)
    }
  })
  it('is always so with no payday set, when the bank’s record ticks nothing', () => {
    const document = paidIn()
    for (const source of document.budget.incomeSources) delete source.payday
    expect(!isPaydayOpen(document, MONTH, 'ada', TODAY)).toBe(true)
  })
})

describe('when a payday starts', () => {
  it('is three days before the first pay, or sooner when it came sooner', () => {
    expect(paydayFrom(baselineDocument(), MONTH, HOUSEHOLD)).toBe('2026-11-24')
    expect(paydayFrom(paidIn(baselineDocument(), MONTH, '2026-11-20T08:00:00.000Z'), MONTH, 'ada')).toBe('2026-11-20')
  })
  it('is unknown with no payday set', () => {
    const none = baselineDocument()
    for (const source of none.budget.incomeSources) delete source.payday
    expect(paydayFrom(none, MONTH, HOUSEHOLD)).toBeUndefined()
  })
})

describe('what was moved by hand around a payday', () => {
  const at = (day: string, time = '10:00') => `${day}T${time}:00.000Z`, SINCE = '2026-11-24', JOINT = ['bills', 'groceries'].map(potId => ({ potId, accountId: 'joint' }))
  const north = (id: string, potId: string, pence: number, day: string) => bankMove(id, potId, pence, at(day), { byNorth: true })
  /** The server says North made each of the bank's moves marked as its own. */
  const listOf = (moves: BankMove[], accountId: string) => moves.filter(move => move.byNorth).map(move => ({ accountId, potId: move.sourcePotId.slice('source-'.length), transfer: { ...transfer(move.providerId, 'bills', move.pence, 'done', move.at, { bankMoves: [move] }), process: 'payday' as const } }))
  const seen = (moves: BankMove[], { saved = withSpare(paidIn()), steps = JOINT, norths = listOf(moves, steps[0]!.accountId) }: { saved?: BudgetDocument; steps?: typeof JOINT; norths?: ReturnType<typeof listOf> } = {}) => {
    const given = bankData(moves, { at: '2026-12-09T20:00:00.000Z', pots: [...JOINT_POTS, 'spare'] }), data = { ...given, links: given.links.map(link => ({ ...link, countsFrom: '2026-08-01T00:00:00.000Z' })) }
    const { moves: rows, ...rest } = paydayByHand(withBank(saved, data, TODAY), data, MONTH, SINCE, steps, norths)
    return { ...rest, rows: rows.map(row => `${row.byNorth ? 'North ' : ''}${row.pence} ${row.from ?? 'in'} > ${row.to ?? 'out'}`) }
  }
  it('is each kind the payday doesn’t count, with nothing asked', () => {
    expect(seen([
      bankMove('counted', 'bills', 96558, at('2026-11-30')), bankMove('early', 'groceries', 5000, at('2026-11-25')), bankMove('late', 'groceries', 6000, at('2026-12-06')),
      bankMove('unclear', 'groceries', 7000, at('2026-11-30'), { label: 'other' }), bankMove('across', 'groceries', 8000, at('2026-12-06'), { fromOtherAccount: true, sentBy: 'ada' }),
      ...bankPair('pair', 'holidays', 'bills', 9000, at('2026-11-30')),
    ])).toEqual({ since: SINCE, isNew: false, rows: ['5000 in > groceries', '9000 holidays > bills', '7000 in > groceries', '8000 in > groceries', '6000 in > groceries'] })
  })
  it('leaves out what came before, went elsewhere, was a bill, or has been explained', () => {
    const said = answerMove(paidIn(), { provider: 'made-up', key: 'said' }, { kind: 'other' })
    expect(seen([bankMove('old', 'groceries', 5000, at('2026-11-22')), bankMove('away', 'holidays', 5000, at('2026-11-25')), bankMove('out', 'groceries', -5000, at('2026-11-25')), bankMove('bill', 'groceries', 100, at('2026-11-25'), { label: 'round-up' }), bankMove('said', 'groceries', 5000, at('2026-11-25'))], { saved: said }).rows).toEqual([])
  })
  it('asks about North’s own that no step counts, until it’s answered, from two weeks before', () => {
    for (const [day, since] of [['2026-12-05', SINCE], ['2026-11-10', '2026-11-10']] as const) {
      const move = north('n', 'spare', 60000, day), other = north('m', 'spare', 100, '2026-12-06'), answered = (process: 'payday' | 'amex') => seeByHand(withSpare(paidIn()), process, [{ key: 'n', at: at(day), byNorth: true }])
      expect(seen([move])).toEqual({ since, isNew: true, rows: ['North 60000 joint > spare'] })
      // It stays as a fact for this payday, and brings the question back only with another.
      expect(seen([move], { saved: answered('payday') })).toMatchObject({ isNew: false, rows: ['North 60000 joint > spare'] })
      expect(seen([move, other], { saved: answered('payday') }).isNew).toBe(true)
      expect(seen([move], { saved: answered('amex') }).isNew).toBe(true)
    }
  })
  it('isn’t North’s moves this payday counted, nor any from more than two weeks before it', () => {
    const counted = [['a', '2026-09-28'], ['b', '2026-10-28'], ['c', '2026-11-30']].map(([id, day]) => north(id!, 'bills', 96558, day!))
    expect(seen([...counted, north('d', 'spare', 5000, '2026-11-09')])).toMatchObject({ isNew: false, rows: [] })
    expect(seen([north('x', 'bills', 96558, '2026-11-30'), north('y', 'bills', 4000, '2026-12-08')], { steps: [{ potId: 'ada-spend', accountId: 'ada' }] })).toMatchObject({ isNew: false, rows: [] })
  })
  it('counts North’s own for its own step, never for pay above a set amount that goes to the same pot', () => {
    const document = liveOnExample({ ...LIVE_ON_RULE, restPotId: 'fun' }), data = bankData([north('n', 'fun', 40000, '2026-12-29')], { at: '2026-12-29T20:00:00.000Z', pots: ['fun'] })
    expect(nameMoves(document, data)[0]!.planned).toMatchObject({ month: '2027-01', stepKey: 'ada:move:fun' })
  })
  it('still is North’s own when someone has said it was for something else', () => {
    const said = answerMove(paidIn(), { provider: 'made-up', key: 'n' }, { kind: 'other' })
    expect(seen([north('n', 'bills', 96558, '2026-11-30')], { saved: said }).isNew).toBe(true)
    expect(seen([north('n', 'bills', 4000, '2026-12-08')], { saved: saidFor(BILLS, ['n'], paidIn()) }).isNew).toBe(false)
  })
})

describe('North’s payday moves out of an account', () => {
  const account = (id: string) => ({ kind: 'account' as const, sourceId: id }), pot = (id: string) => ({ kind: 'pot' as const, sourceId: id })
  const pots = [{ id: 'b-1', accountId: 'one', northPotId: 'bills' }, { id: 'b-2', accountId: 'one' }, { id: 'b-3', accountId: 'two', northPotId: 'ada-spend' }]
  const move = (id: string, from: { kind: 'account' | 'pot'; sourceId: string }, to: string, process: 'payday' | 'amex' = 'payday') => ({ ...transfer(id, 'bills', 100, 'done', '2026-11-30T09:00:00.000Z'), process, from, to: pot(to) })
  it('go by the bank’s own account, whichever of its pots are still linked', () => {
    const list = [move('linked', account('one'), 'b-1'), move('unlinked', account('one'), 'b-2'), move('from-a-pot', pot('b-2'), 'b-1'), move('elsewhere', account('two'), 'b-3'), move('card', account('one'), 'b-1', 'amex')]
    expect(northsPayday({ pots, transfers: transfers(list) }, [{ potId: 'bills', accountId: 'joint' }]).map(row => [row.transfer.id, row.accountId, row.potId])).toEqual([['linked', 'joint', 'bills'], ['unlinked', 'joint', 'b-2'], ['from-a-pot', 'joint', 'bills']])
    expect(northsPayday({ pots }, [{ potId: 'bills', accountId: 'joint' }])).toEqual([])
  })
})

describe('a payday with something of North’s to see to', () => {
  const DAY = '2026-12-08', data = bankData([], { at: '2026-12-08T09:00:00.000Z' }), rows = (startedAt: string, potId = 'bills') => ({ pots: [{ id: 'source-bills', accountId: 'joint-account', northPotId: 'bills' }, { id: 'source-ben-spend', accountId: 'ben-account', northPotId: 'ben-spend' }], transfers: transfers([{ ...transfer('t', 'bills', 100, 'unsure', startedAt), process: 'payday', from: { kind: 'account', sourceId: potId === 'bills' ? 'joint-account' : 'ben-account' }, to: { kind: 'pot', sourceId: `source-${potId}` } }]) })
  const tasks = (document: BudgetDocument) => householdState(document, DAY, 'ada').tasks.map(task => task.key).filter(key => /^(send|joint):/.test(key))
  it('stays on Home, with its joint moves and your own, and is dropped without it', () => {
    const plain = withBank(sent(), data, DAY), kept = keepPayday(plain, data, rows('2026-12-04T09:00:00.000Z'), DAY)
    expect([paydayMonths(plain, DAY).live.month, tasks(plain)]).toEqual(['2027-01', []])
    expect([paydayMonths(kept, DAY).live.month, tasks(kept)]).toEqual([MONTH, [`send:${MONTH}:ada`, `joint:${MONTH}`]])
  })
  it('is the later one while two have their days, as one of them is paid before the other', () => {
    const both = [['ada', '2026-12-11'], ['ben', '2026-12-20']].reduce((next, [id, date]) => setPayDate(next, '2027-01', id!, date!), sent()), of = (startedAt: string, potId?: string) => keepPayday(both, data, rows(startedAt, potId), DAY).openPayday
    expect([of('2026-12-08T09:00:00.000Z'), of('2026-12-04T09:00:00.000Z', 'ben-spend')]).toEqual(['2027-01', MONTH])
  })
  it('is the budget itself when there’s none, or moving money is off', () => {
    const saved = sent(), { pots, transfers: moving } = rows('2026-12-04T09:00:00.000Z')
    for (const none of [null, { pots }, rows('2026-11-20T09:00:00.000Z'), { pots, transfers: { ...moving, onAdultIds: [] } }, { pots, stopped: { at: DAY }, transfers: moving }]) expect(keepPayday(saved, data, none, DAY)).toBe(saved)
  })
})
