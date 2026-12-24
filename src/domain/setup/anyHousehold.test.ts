import { expect, it } from 'vitest'
import { bankRows, bought, checked, dataFrom, finishOnServer, foundAt, inPot, potMove, potPair, preview, setupHousehold, setUpAgain, STEPS, type MoveRowMade, type Setting, type StepPot } from '../../test/guidedSetup'
import { applyBank } from '../bankRecords'
import { cardTracker } from '../cardTracker'
import { recordMove } from '../setAside'
import { setAsideCheck } from '../setAsideCheck'
import { stepStatus } from '../transferTicks'
import { movesModel } from '../moves'
import { ADD, answerMatch, chooseMatch, LEAVE, TYPED } from './matching'
import type { Preview } from './preview'
import { EMPTY_DRAFT } from './setupData'
import { answerConflict } from './steps'

/** A small repeatable generator, so a failure names the seed that made it. */
function random(seed: number) {
  let state = seed
  const next = () => { state = (state + 0x6D2B79F5) | 0; let t = Math.imul(state ^ state >>> 15, 1 | state); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 }
  const upTo = (max: number) => 1 + Math.floor(next() * max)
  return { chance: (of: number) => next() < of, upTo, pick: <T>(rows: readonly T[]) => rows[upTo(rows.length) - 1]! }
}
/** Small batches, so a slow CI runner stays well inside Vitest's 5 seconds for each. */
const BATCHES = Array.from({ length: 20 }, (_, batch) => batch), EACH = 3, SEEDS = BATCHES.length * EACH
let asked = 0, blocked = 0
const POTS = Object.keys(STEPS) as StepPot[]
const day = (from: number, days: number, r: ReturnType<typeof random>) => new Date(Date.UTC(2026, 10, from + r.upTo(days) - 1, 6 + r.upTo(14), r.upTo(59))).toISOString()

/** What really happened at the bank, what someone recorded of it, and what they've typed. Answered as they'd truthfully answer. */
function world(seed: number) {
  const r = random(seed), main = r.chance(0.6), moves: MoveRowMade[] = [], ticked: StepPot[] = [], truth = new Map<StepPot, number>()
  for (const id of ['groceries', 'ada-spending'] as const) moves.push(potMove(id, id === 'groceries' ? 30820 : 17820, '2026-11-27T10:00:00Z'))
  for (const id of POTS) {
    const planned = STEPS[id][1], paid = r.chance(0.6) ? [planned] : r.chance(0.4) ? [r.upTo(planned - 1)] : r.chance(0.3) ? [planned - 100, 100] : []
    if (r.chance(0.5)) ticked.push(id)
    for (const pence of paid) moves.push(potMove(id, pence, day(24, 23, r)))
    truth.set(id, paid.reduce((sum, pence) => sum + pence, 0))
  }
  const sources = ['groceries', 'subscriptions'] as const, purchases = Array.from({ length: r.upTo(7) }, (_, index) => bought(`p${index}`, `2026-12-${String(r.upTo(14)).padStart(2, '0')}`, r.upTo(9000), r.chance(0.85) ? inPot(r.pick([...sources, ...main ? ['spending'] : [], 'ada-spending'])) : undefined))
  let hub = 48630
  const toHub = new Map<string, number>()
  for (const id of sources) if (r.chance(0.5)) {
    const pence = r.chance(0.5) ? purchases.filter(row => row.sort?.lines[0]!.destination.kind === 'pot' && row.sort.lines[0]!.destination.potId === id).reduce((sum, row) => sum + row.amountPence, 0) : r.upTo(9000)
    if (pence) { moves.push(...potPair(id, 'amex-pot', pence, day(31, 16, r))); toHub.set(id, pence); hub += pence }
  }
  if (r.chance(0.3)) { const pence = r.upTo(5000); moves.push(potMove('amex-pot', pence, day(31, 16, r), { fromOtherAccount: true, sentBy: 'ben' })); hub += pence }
  const leftOut = r.chance(0.4)
  if (leftOut) { const pence = r.upTo(5000); moves.push(...potPair('old', 'amex-pot', pence, day(31, 16, r))); hub += pence }
  if (r.chance(0.3)) hub += r.upTo(8000) - 4000
  const typed = (pence: number) => r.chance(0.7) ? pence : r.chance(0.2) ? undefined : pence + r.upTo(4000) - 2000
  let document = setupHousehold({ main, ticked, purchases, balances: { bills: typed(21400), rent: typed(0), spending: typed(31900), 'amex-pot': typed(48630), tax: typed(165000) } })
  // Some of it was recorded by hand.
  const sorted = purchases.filter(row => row.sort)
  if (sorted.length && r.chance(0.3)) document = recordMove(document, 'amex', [r.pick(sorted).id], new Date(day(31, 16, r)), 'by-hand')
  const bad = r.chance(0.3) ? { subscriptions: Math.max(0, 3399 - r.upTo(3000)) } : {}
  const setting: Setting = { document, found: bankRows({ main, balances: { 'amex-pot': Math.max(0, hub), spending: 31900 - r.upTo(500) + 250, ...bad }, moves, extra: leftOut ? [['old', 'Going out', false, r.chance(0.5) ? 0 : 700]] : [], ...r.chance(0.2) ? { names: { rent: 'Rent and council tax' } } : {} }) }
  return { r, setting, ticked, truth }
}

it.each(BATCHES)('holds for any household, whatever the bank shows and however it is answered (%i)', batch => {
  for (let seed = batch * EACH + 1; seed <= (batch + 1) * EACH; seed++) {
    const { r, setting, ticked, truth } = world(seed), says = `seed ${seed}`, truthful = r.chance(0.6)
    let current: Setting = { ...setting, draft: EMPTY_DRAFT }, shown = preview(current)
    try {
      for (const question of shown.matching.questions) if (question.options.length && (question.must || r.chance(0.5))) current = { ...current, draft: answerMatch(current.draft!, question, question.kind === 'not-in-north' ? r.pick([ADD, LEAVE]) : r.pick(question.options).id) }
      for (let turn = 0; turn < 12; turn++) {
        shown = preview(current)
        const open = shown.conflicts.find(row => row.options.length && !row.answer && !(row.key in current.draft!.answers))
        if (!open) break
        asked++
        current = { ...current, draft: answerConflict(current.draft!, open, truthful ? open.options[0]!.id : r.pick(open.options).id) }
      }
      shown = checked(current)
      expect(shown.blocks).toEqual({ match: [], balances: [] })
      // Every linked pot is what the bank says, and money in the card's pot is never called extra.
      for (const link of shown.matching.links) expect(shown.changes.find(row => row.potId === link.potId)!.after.held).toBe(setting.found.readings.find(row => row.sourceId === link.sourceId)!.pence)
      expect(['matches', 'short']).toContain(setAsideCheck(shown.applied, 'amex', '2026-12-17')!.state)
      const data = dataFrom(finishOnServer(setting.found, shown.answers, shown.document), shown.document), after = applyBank(shown.document, data, '2026-12-17')
      if (truthful) for (const id of POTS) {
        // What the bank moved is never asked for again, nor what didn't move forgotten.
        const status = stepStatus(after.ticks?.['2026-12'], STEPS[id][0], STEPS[id][1]), left = Math.max(0, STEPS[id][1] - truth.get(id)!)
        expect([id, status.state === 'todo' ? STEPS[id][1] : Math.max(0, status.differencePence)], `${ticked.includes(id)}`).toEqual([id, left])
      }
      for (const move of cardTracker(after).moves ?? []) for (const line of move.transactions.flatMap(row => row.lines)) expect(Number.isSafeInteger(line.amountPence)).toBe(true)
    } catch (error) { throw new Error(says, { cause: error }) }
    if (shown.conflicts.some(row => row.must)) blocked++
  }
})

/** Answers whatever is asked, by `choose`, until nothing is. */
function answerAll(setting: Setting, choose: (options: Preview['conflicts'][number]['options'], conflict: Preview['conflicts'][number]) => string): Setting {
  let current: Setting = { draft: EMPTY_DRAFT, ...setting }
  for (const question of preview(current).matching.questions) if (question.options.length && question.must) current = { ...current, draft: answerMatch(current.draft!, question, question.options[0]!.id) }
  for (let turn = 0; turn < 12; turn++) {
    const open = preview(current).conflicts.find(row => row.options.length && !(row.key in current.draft!.answers))
    if (!open) return current
    current = { ...current, draft: answerConflict(current.draft!, open, choose(open.options, open)) }
  }
  return current
}
let linkedLate = 0, cardAsked = 0, untold = 0
it.each(BATCHES)('holds when it’s set up in two goes, with money moved for the card (%i)', batch => {
  for (let seed = batch * EACH + 1; seed <= (batch + 1) * EACH; seed++) {
    const { r, setting: { document, found } } = world(seed + 1000), late = r.pick(['amex-pot', 'groceries', 'subscriptions'])
    try {
      const at = new Date(Date.UTC(2026, 11, 1 + r.upTo(15), 9, 12)).toISOString(), early = foundAt(found, at), sayYes = r.chance(0.7)
      const first = answerAll({ document, found: early, draft: chooseMatch(EMPTY_DRAFT, late, TYPED) }, options => options[0]!.id), one = checked(first)
      const setting = setUpAgain(one.document, finishOnServer(early, one.answers, one.document), found)
      const second = answerAll(setting, (options, row) => row.kind === 'card-money' && !sayYes ? 'other' : options[0]!.id), shown = checked(second)
      if (shown.matching.links.some(link => link.potId === late)) linkedLate++
      for (const link of shown.matching.links) expect(shown.changes.find(row => row.potId === link.potId)!.after.held).toBe(found.readings.find(row => row.sourceId === link.sourceId)!.pence)
      // Money nobody has placed since the card's pot was linked is extra already. Setting up again never makes more of it.
      const extra = (budget: typeof document) => { const check = setAsideCheck(budget, 'amex', '2026-12-17')!; return check.state === 'extra' ? check.gapPence! : 0 }
      expect(extra(shown.applied)).toBeLessThanOrEqual(late === 'amex-pot' ? 0 : extra(applyBank(setting.document, dataFrom(setting.household!, setting.document), '2026-12-17')))
      const asks = (budget: typeof document, id: string) => movesModel(budget, '2026-12-17').accounts.flatMap(row => row.rows).filter(row => row.key === `pot:${id}`).reduce((sum, row) => sum + row.pence, 0)
      for (const row of shown.conflicts.filter(row => row.kind === 'card-money')) {
        const id = row.potIds[0]!, sent = found.moves.filter(move => move.potId === `source-${id}` && move.pence < 0).reduce((sum, move) => sum - move.pence, 0)
        const without = asks(preview({ ...second, draft: { ...second.draft!, answers: { ...second.draft!.answers, [row.key]: 'other' } } }).applied, id)
        cardAsked++
        if (!row.options.length) { untold++; expect(row.note).toMatch(/^North can’t tell/) }
        // What's asked for falls by what the bank moved and nobody recorded, and by no more.
        else if (row.answer === 'yes') { expect(asks(shown.applied, id)).toBeLessThan(without); expect(without - asks(shown.applied, id)).toBeLessThanOrEqual(sent) }
        else expect(asks(shown.applied, id)).toBe(without)
      }
    } catch (error) { throw new Error(`seed ${seed}`, { cause: error }) }
  }
})
it('met the hard ones in two goes', () => {
  expect(linkedLate).toBeGreaterThan(SEEDS / 2)
  expect([cardAsked > SEEDS / 5, untold > 0]).toEqual([true, true])
})

it('met the hard ones', () => {
  expect(asked).toBeGreaterThan(SEEDS / 2)
  expect(blocked).toBeGreaterThan(SEEDS / 5)
})
