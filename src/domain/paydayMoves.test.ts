import { describe, expect, it } from 'vitest'
import { bankMove, bankPair } from '../test/bank'
import { baselineDocument } from '../test/baseline'
import { bankData, paidIn, saidFor, withBank } from '../test/linkedHousehold'
import { LIVE_ON_RULE, liveOnExample } from '../test/liveOnExample'
import type { BankMove } from './accountData'
import { answerMove } from './bankMoveAnswers'
import { nameMoves } from './bankMoveNames'
import type { BudgetDocument } from './budgetDocument'
import { seeByHand } from './byHandSeen'
import { confirmCame, extraSteps, tickExtra } from './liveOn'
import { paydayByHand } from './movedByHand'
import { canBeNorths, extraFirst, isPaydayOpen, isTicked, paydayFrom, waitsForSends } from './paydayMoves'
import { HOUSEHOLD } from './personTransfers'
import { paydayMonth } from './sectionsModel'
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

describe('pay that varies', () => {
  const paid = confirmCame(liveOnExample(), '2027-01', 'ada', new Date(2026, 11, 23, 9, 30), 'ada', 560000)
  it('waits for the send into the pots’ account, and not for it to come back out', () => {
    const steps = extraSteps(paid, '2027-01', 'ada', '2026-12-23')
    expect(steps.map(step => extraFirst(steps, step)?.key)).toEqual([undefined, 'ada:fund:extra:out:monzo', 'ada:fund:extra:out:monzo'])
    const next = extraSteps(tickExtra(paid, '2027-01', steps[0]!, new Date(), 'ada'), '2027-01', 'ada', '2026-12-23')
    expect(next.filter(step => step.kind === 'move').map(step => extraFirst(next, step))).toEqual([undefined, undefined])
    const low = extraSteps(confirmCame(liveOnExample(), '2027-01', 'ada', new Date(2026, 11, 23, 9, 30), 'ada', 250000), '2027-01', 'ada', '2026-12-23')
    const back = low.find(step => step.kind === 'move' && step.back)!
    expect(extraFirst(low, back)).toBeUndefined()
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
  const seen = (moves: BankMove[], { saved = paidIn(), since = SINCE, steps = JOINT as readonly { potId: string; accountId: string; back?: boolean }[], pots }: { saved?: BudgetDocument; since?: string; steps?: readonly { potId: string; accountId: string; back?: boolean }[]; pots?: string[] } = {}) => {
    const given = bankData(moves, { at: '2026-12-23T20:00:00.000Z', ...pots ? { pots } : {} }), data = { ...given, links: given.links.map(link => ({ ...link, countsFrom: '2026-08-01T00:00:00.000Z' })) }, day = pots ? '2026-12-23' : TODAY
    const { moves: rows, ...rest } = paydayByHand(withBank(saved, data, day), data, since, steps)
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
  it('has two that one pot’s open steps could share, and money out of a pot that makes pay up', () => {
    const low = confirmCame(liveOnExample(), '2027-01', 'ada', new Date('2026-12-23T09:30:00Z'), 'ada', 250000), pots = ['course', 'contractor']
    const given = { saved: low, since: '2026-12-20', pots, steps: [{ potId: 'contractor', accountId: 'monzo', back: true }] }
    expect(seen([bankMove('over', 'contractor', -100000, at('2026-12-23')), bankMove('in', 'contractor', 500, at('2026-12-21'))], given).rows).toEqual(['100000 contractor > out'])
    expect(seen([bankMove('exact', 'contractor', -60000, at('2026-12-23'))], given).rows).toEqual([])
  })
  it('asks about North’s own that no step counts, until it’s answered, however old', () => {
    // Contractor pay's pot has changed since North took this out.
    const low = confirmCame(liveOnExample({ ...LIVE_ON_RULE, restPotId: 'course', goal: undefined }), '2027-01', 'ada', new Date('2026-12-23T09:30:00Z'), 'ada', 250000), pots = ['course', 'contractor']
    for (const [day, since] of [['2026-12-21', '2026-12-20'], ['2026-10-21', '2026-10-21']] as const) {
      const given = { since: '2026-12-20', pots, steps: [{ potId: 'course', accountId: 'monzo', back: true }] }, move = north('n', 'contractor', -60000, day)
      expect(seen([move], { ...given, saved: low })).toEqual({ since, isNew: true, rows: ['North 60000 contractor > out'] })
      const answered = seeByHand(low, 'payday', [{ key: 'n', at: at(day), byNorth: true }])
      // It stays as a fact for this payday, and brings the question back only with another.
      expect(seen([move], { ...given, saved: answered })).toMatchObject({ isNew: false, rows: day > '2026-12-20' ? ['North 60000 contractor > out'] : [] })
      expect(seen([move, north('m', 'contractor', -100, '2026-12-22')], { ...given, saved: answered }).isNew).toBe(true)
      expect(seen([move], { ...given, saved: seeByHand(low, 'amex', [{ key: 'n', at: at(day), byNorth: true }]) }).isNew).toBe(true)
    }
  })
  it('isn’t North’s moves a payday counted, for months back, nor one in another account, nor the Amex pot’s', () => {
    const counted = [['a', '2026-09-28'], ['b', '2026-10-28'], ['c', '2026-11-30']].map(([id, day]) => north(id!, 'bills', 96558, day!))
    expect(seen([...counted, north('hub', 'amex-pot', 5000, '2026-11-30')])).toMatchObject({ isNew: false, rows: [] })
    expect(seen([north('x', 'bills', 96558, '2026-11-30'), north('y', 'bills', 4000, '2026-12-08')], { steps: [{ potId: 'ada-spend', accountId: 'ada' }] })).toMatchObject({ isNew: false, rows: [] })
  })
  it('still is North’s own when someone has said it was for something else', () => {
    const said = answerMove(paidIn(), { provider: 'made-up', key: 'n' }, { kind: 'other' })
    expect(seen([north('n', 'bills', 96558, '2026-11-30')], { saved: said }).isNew).toBe(true)
    expect(seen([north('n', 'bills', 4000, '2026-12-08')], { saved: saidFor(BILLS, ['n'], paidIn()) }).isNew).toBe(false)
  })
})
