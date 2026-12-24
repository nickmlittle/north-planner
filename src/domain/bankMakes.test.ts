import { describe, expect, it } from 'vitest'
import { bankMove, bankPair } from '../test/bank'
import { baselineDocument, baselineWithMainPot } from '../test/baseline'
import { bankData, JOINT_POTS, saidFor, withBank } from '../test/linkedHousehold'
import { FRESH_MS, bankMakesCardMove, bankMakesMove, bankMakesStep, bankName, bankPays, isLinked, isStaleCardMove, isStaleStep, movedApart, movedByStep, stalePots } from './bankMakes'
import { nameMoves } from './bankMoveNames'
import type { BudgetDocument } from './budgetDocument'
import { withoutBank } from './bankRecords'
import { holdRows, isMade, movesAreStale, movesModel, tickAllMoves, tickMove } from './moves'
import { paydayMonth } from './sectionsModel'
import { owes } from './owes'
import { movesLeft, stepOpen } from './paydayFlow'
import { movesToExplain } from './moveQuestions'
import { leaveSteps, monthMoves, tickShown, tickSteps, undoSteps } from './transfersRun'
import { setStepTick } from './transferTicks'

const TODAY = '2026-12-09', pot = (potId: string) => ({ kind: 'pot' as const, potId }), account = (accountId: string) => ({ kind: 'account' as const, accountId })
const applied = (data = bankData(), document = baselineDocument()) => withBank(document, data, TODAY)
const joint = (document = applied()) => paydayMonth(document, '2026-12', TODAY).joint.steps
const step = (potId: string, document = applied()) => joint(document).find(row => row.to === potId)!

describe('who makes the record', () => {
  it('is nobody but a person with nothing linked', () => {
    const document = baselineDocument()
    expect(document.budget.pots.some(row => isLinked(document, row.id))).toBe(false)
    expect(joint(document).some(row => bankMakesStep(document, row))).toBe(false)
    expect([bankPays(document), bankMakesCardMove(document, pot('groceries')), bankMakesMove(document, pot('bills'), pot('groceries'))]).toEqual([false, false, false])
  })

  it('is the bank for a payday move into a linked pot, and a person for a send, an unlinked pot and a main balance', () => {
    const document = applied()
    expect(joint(document).map(row => [row.to, bankMakesStep(document, row)])).toEqual([['bills', true], ['groceries', true], ['holidays', true], ['emergency', false]])
    expect(bankMakesStep(document, { kind: 'send', to: 'joint' })).toBe(false)
    expect(bankName(document, 'bills')).toBe('Made-up bank')
    const main = applied(bankData(), baselineWithMainPot())
    expect(isLinked(main, 'groceries')).toBe(true)
    expect(bankMakesStep(main, { kind: 'move', to: 'groceries' })).toBe(false)
  })

  it('is the bank for card money when the card’s pot and where it comes from are both seen', () => {
    const document = applied()
    expect(bankPays(document)).toBe(true)
    expect(bankMakesCardMove(document, pot('groceries'))).toBe(true)
    expect(bankMakesCardMove(document, account('joint'))).toBe(true)
    expect(bankMakesCardMove(document, pot('ben-spend'))).toBe(false)
    expect(bankMakesCardMove(document, account('ben'))).toBe(false)
    expect(bankMakesCardMove(applied(bankData([], { pots: ['groceries'] })), pot('groceries'))).toBe(false)
  })

  it('is the bank between two linked pots, and a person when either end is a main balance', () => {
    const document = applied()
    expect(bankMakesMove(document, pot('bills'), pot('groceries'))).toBe(true)
    expect(bankMakesMove(document, account('joint'), pot('groceries'))).toBe(false)
    expect(bankMakesMove(document, pot('emergency'), pot('groceries'))).toBe(false)
  })
})

describe('what can’t be asked for now', () => {
  const at = Date.parse('2026-12-09T09:12:00.000Z'), read = () => '2026-12-09T09:12:00.000Z'
  it('is anything last read an hour ago, up to the minute', () => {
    const fresh = stalePots(applied(), bankData(), read, 'ada', at + FRESH_MS - 1)
    expect([fresh.stale.size, fresh.until]).toEqual([0, at + FRESH_MS])
    const old = stalePots(applied(), bankData(), read, 'ada', at + FRESH_MS)
    expect([...old.stale]).toEqual(JOINT_POTS)
    expect(old.until).toBeUndefined()
    expect(stalePots(applied(), bankData(), () => undefined, 'ada', at).stale.size).toBe(4)
  })

  it('is a pot whose moves don’t add up, or can’t all be read back, however new the reading', () => {
    const data = bankData()
    data.links[0]!.unexplainedPence = -500
    data.links[1]!.hasGap = true
    const { stale, unsure } = stalePots(applied(data), data, read, 'ada', at)
    expect([...stale]).toEqual(['bills', 'groceries'])
    expect([...unsure]).toEqual(['bills', 'groceries'])
  })

  it('leaves out another adult’s own pots, which this one can’t refresh', () => {
    const data = bankData([], { pots: ['ben-spend', 'bills'] })
    expect([...stalePots(applied(data), data, () => undefined, 'ada', at).stale]).toEqual(['bills'])
    expect([...stalePots(applied(data), data, () => undefined, 'ben', at).stale]).toEqual(['ben-spend', 'bills'])
  })

  it('covers only what the bank would record', () => {
    const document = applied()
    expect(joint(document).filter(row => isStaleStep(document, row, new Set(JOINT_POTS))).map(row => row.to)).toEqual(['bills', 'groceries', 'holidays'])
    expect(isStaleStep(document, step('bills'), new Set(['groceries']))).toBe(false)
    expect(isStaleCardMove(document, pot('groceries'), new Set(['amex-pot']))).toBe(true)
    expect(isStaleCardMove(document, pot('groceries'), new Set(['bills']))).toBe(false)
    expect(isStaleCardMove(document, pot('ben-spend'), new Set(JOINT_POTS))).toBe(false)
    expect([movesAreStale(document, TODAY), movesAreStale(document, TODAY, new Set(['amex-pot']))]).toEqual([false, true])
  })
})

describe('a payday step the bank makes', () => {
  const NOW = new Date('2026-12-01T10:00:00.000Z'), GROCERIES = 'household:move:groceries'
  const groceries = (...sent: number[]) => bankData(sent.map((pence, index) => bankMove(`g${index}`, 'groceries', pence, `2026-11-30T09:3${index}:00.000Z`)))

  it('is left alone by the button that ticks everything shown', () => {
    const document = applied(), { ticked, document: next } = tickShown(document, '2026-12', joint(document), NOW, 'ada')
    expect(ticked).toEqual(['household:move:emergency'])
    expect(withoutBank(baselineDocument(), next).ticks!['2026-12']).toEqual({ 'household:move:emergency': { amountPence: 148923, at: NOW.toISOString(), by: 'ada' } })
  })

  it('asks for the rest when less moved, and is done at the plan’s amount once it’s left as it is', () => {
    const saved = saidFor(GROCERIES, ['g0']), data = groceries(31547), document = applied(data, saved), short = step('groceries', document)
    expect(short).toMatchObject({ amount: 32547, changedFrom: 31547 })
    const left = withoutBank(saved, tickSteps(document, '2026-12', [short], NOW, 'ada').document)
    expect(left.ticks!['2026-12']!['household:move:groceries']).toEqual({ amountPence: 32547, at: NOW.toISOString(), by: 'ada' })
    const after = applied(data, left)
    expect(stepOpen(step('groceries', after))).toBe(false)
    // Only the step: no balance or purchase changes.
    expect(after.card).toEqual(document.card)
    expect(movedByStep(nameMoves(after, data), '2026-12').get('household:move:groceries')).toEqual({ pence: 31547, at: '2026-11-30T09:30:00.000Z' })
  })

  it('asks for the rest straight away, with no answer first, on every page and on Home', () => {
    const data = groceries(31547), document = applied(data)
    expect(step('groceries', document)).toMatchObject({ amount: 32547, changedFrom: 31547 })
    expect(movesLeft([step('groceries', document)])).toMatchObject({ count: 1, pence: 1000 })
    expect(monthMoves(document, '2026-12', 'ada', TODAY).joint.find(row => row.to === 'groceries')).toMatchObject({ changedFrom: 31547 })
    expect(movesToExplain(baselineDocument(), data, TODAY, 'both')).toEqual([])
  })

  describe('left at less', () => {
    const leftAt = (data: ReturnType<typeof groceries>, document = baselineDocument()) => withoutBank(document, leaveSteps(applied(data, document), '2026-12', [step('groceries', applied(data, document))], NOW, 'ada').document)
    /** The plan's price for Groceries, raised or lowered by this much. */
    const planned = (document: BudgetDocument, pence: number) => {
      const next = structuredClone(document), { starts } = next.budget.items.flatMap(item => item.spans).find(span => span.starts.price.frequency === 'monthly' && span.starts.destination.kind === 'pot' && span.starts.destination.potId === 'groceries')!
      starts.price = { ...starts.price, entryAmountPence: starts.price.entryAmountPence + pence }
      return next
    }
    const short = groceries(31547), left = leftAt(short)

    it('stays done when the plan is kept or lowered, showing what the bank moved', () => {
      const moved = movedByStep(nameMoves(left, short), '2026-12')
      const shows = (pence: number) => { const next = applied(short, planned(left, pence)); return [stepOpen(step('groceries', next)), movedApart(next, step('groceries', next), moved)?.pence] }
      expect([0, -400, -1000, -5000].map(shows)).toEqual([[false, 31547], [false, 31547], [false, undefined], [false, 31547]])
    })

    it('asks for everything the bank hasn’t moved once the plan is raised above it, until the bank shows the rest', () => {
      const raised = planned(left, 300), document = applied(short, raised)
      expect(step('groceries', document)).toMatchObject({ amount: 32847, changedFrom: 31547 })
      expect(movesLeft([step('groceries', document)])).toMatchObject({ count: 1, pence: 1300 })
      expect(withoutBank(raised, document)).toStrictEqual(raised)
      expect(step('groceries', applied(groceries(31547, 1000), raised))).toMatchObject({ changedFrom: 32547 })
      const done = step('groceries', applied(groceries(31547, 1300), raised))
      expect([stepOpen(done), done.movedPence]).toEqual([false, undefined])
      // Put back where it was left, it asks for nothing again.
      expect(stepOpen(step('groceries', applied(short, planned(raised, -300))))).toBe(false)
    })

    it('can be left again at the higher plan, and that taken back', () => {
      const raised = planned(left, 300), document = applied(short, raised), again = leaveSteps(document, '2026-12', [step('groceries', document)], NOW, 'ada')
      const saved = withoutBank(raised, again.document)
      expect(saved.ticks!['2026-12']![GROCERIES]!.amountPence).toBe(32847)
      expect(stepOpen(step('groceries', applied(short, saved)))).toBe(false)
      const back = withoutBank(saved, undoSteps(applied(short, saved), '2026-12', again.ticked, NOW.toISOString(), again.before))
      expect(step('groceries', applied(short, back))).toMatchObject({ amount: 32847, changedFrom: 31547 })
    })

    it('keeps today’s rule for a tick from before the pot was linked, whatever the bank has moved since', () => {
      const early = planned(setStepTick(baselineDocument(), '2026-12', GROCERIES, 32547, new Date('2026-10-31T09:00:00.000Z'), 'ada'), 300)
      expect(step('groceries', applied(groceries(300), early))).toMatchObject({ amount: 32847, changedFrom: 32547 })
      expect(step('groceries', applied(groceries(), early))).toMatchObject({ amount: 32847, changedFrom: 32547 })
    })
  })

  it('is done when more moved, with nothing to answer', () => {
    expect(step('groceries', applied(groceries(32547)))).not.toHaveProperty('movedPence')
    const more = step('groceries', applied(groceries(32547, 1000), saidFor(GROCERIES, ['g0', 'g1'])))
    expect(more).toMatchObject({ amount: 32547, movedPence: 33547 })
    expect(stepOpen(more)).toBe(false)
    // A person's own tick at more than the plan is still theirs to accept.
    expect(stepOpen(step('groceries', setStepTick(baselineDocument(), '2026-12', GROCERIES, 33547, NOW, 'ada')))).toBe(true)
  })
})

describe('card money the bank moves', () => {
  const pair = (id: string, from: string, pence: number, at = '2026-12-09T09:41:00.000Z') => bankPair(id, from, 'amex-pot', pence, at)
  const rows = (document: ReturnType<typeof applied>) => { const model = movesModel(document, TODAY); return [...model.accounts.flatMap(row => row.rows), ...model.backTo] }

  it('shows what moved today as done, and counts only what’s left', () => {
    const document = applied(bankData(pair('a', 'groceries', 6240))), model = movesModel(document, TODAY)
    expect(rows(document).map(row => [row.key, row.pence, isMade(row), row.tickedAt])).toEqual([['pot:groceries', 6240, true, '2026-12-09T09:41:00.000Z'], ['pot:bills', 1999, false, undefined], ['pot:ben-spend', 5820, false, undefined]])
    expect([model.totalPence, model.leftOnly]).toEqual([7819, true])
    expect(rows(applied(bankData(pair('a', 'groceries', 6240, '2026-12-08T09:41:00.000Z')))).map(row => row.key)).toEqual(['pot:bills', 'pot:ben-spend'])
  })

  it('shows part of a row moved, and money ahead of its purchases beside the rest', () => {
    const part = rows(applied(bankData(pair('a', 'groceries', 2000)))).find(row => row.key === 'pot:groceries')!
    expect(part).toMatchObject({ pence: 4240, moved: { pence: 2000, at: '2026-12-09T09:41:00.000Z' } })
    expect(isMade(part)).toBe(false)
    const ahead = applied(bankData(pair('a', 'holidays', 3000)))
    expect(rows(ahead).find(row => row.ahead)).toMatchObject({ key: 'ahead:pot:holidays', label: 'Holidays', pence: 3000, tickedAt: '2026-12-09T09:41:00.000Z' })
    expect(movesModel(ahead, TODAY).totalPence).toBe(14059)
  })

  it('takes a tick by itself, and none with the rest', () => {
    const document = applied(), now = new Date('2026-12-09T10:00:00.000Z')
    expect(rows(withBank(withoutBank(baselineDocument(), tickMove(document, 'pot:groceries', 'ada', now, TODAY)), bankData(), TODAY)).find(row => row.key === 'pot:groceries')).toMatchObject({ pence: 6240, tickedAt: now.toISOString() })
    const all = withoutBank(baselineDocument(), tickAllMoves(document, 'ada', now, TODAY).document)
    expect((all.card!.moves ?? []).slice((baselineDocument().card!.moves ?? []).length).flatMap(move => move.transactions).flatMap(row => row.lines.map(line => line.destination))).toEqual([pot('ben-spend')])
  })

  it('doesn’t end a round of ticks', () => {
    const now = new Date('2026-12-09T08:00:00.000Z'), ticked = tickMove(baselineDocument(), 'pot:ben-spend', 'ben', now, TODAY)
    const document = applied(bankData(pair('a', 'groceries', 6240)), ticked)
    expect(rows(document).filter(isMade).map(row => row.key).sort()).toEqual(['pot:ben-spend', 'pot:groceries'])
  })

  it('lets go of a row held on screen once the bank moves it', () => {
    const before = applied(), held = holdRows(new Map(), movesModel(before, TODAY))
    expect(held.has('pot:groceries')).toBe(true)
    const model = movesModel(applied(bankData(pair('a', 'groceries', 6240))), TODAY, held)
    expect(model.accounts[0]!.rows.find(row => row.key === 'pot:groceries')!.fromBank).toBe(true)
  })

  it('leaves what can’t be asked for out of what an adult owes', () => {
    const document = applied(bankData([], { pots: ['ben-spend', 'amex-pot'] }))
    expect(owes(document, 'ben', TODAY, false)!.sendPence).toBe(5820)
    expect(owes(document, 'ben', TODAY, false, new Set(['amex-pot']))!.sendPence).toBe(0)
    expect(owes(baselineDocument(), 'ben', TODAY, false, new Set(['amex-pot']))!.sendPence).toBe(5820)
  })
})
