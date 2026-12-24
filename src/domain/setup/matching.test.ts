import { describe, expect, it } from 'vitest'
import { bankRows, bought, checked, dataFrom, finishOnServer, inPot, paydayMoves, potMove, potPair, PURCHASES, setupHousehold, type Setting } from '../../test/guidedSetup'
import { applyBank } from '../bankRecords'
import { providerFor } from '../providers'
import { decodeBudgetDocument } from '../budgetDocument'
import { setAsideCheck } from '../setAsideCheck'
import { changesSince, undoEffect } from './afterwards'
import { addedPotId, answerMatch, chooseMatch, TYPED } from './matching'
import type { Preview } from './preview'
import { EMPTY_DRAFT, lookBackFrom, readDraft, type SetupDraft } from './setupData'
import { afterMatching, answerConflict, canFinish, differWords, finishIntro, matchIntro, moneyToMoveIn, onlyPotsNote, otherChanges, setupSteps, stepToOpen, unchanged } from './steps'

const BANK = 'Made-up bank'
const question = (shown: Preview, kind: string) => shown.matching.questions.find(row => row.kind === kind)!
const matched = (shown: Preview, potId: string) => shown.matching.matches.find(row => row.potId === potId)!
const matching = (setting: Setting, kind: string, choice: string): Setting => ({ ...setting, draft: answerMatch(setting.draft ?? EMPTY_DRAFT, question(checked(setting), kind), choice) })
const plain = (): Setting => ({ document: setupHousehold(), found: bankRows() })

describe('matching pots', () => {
  it('goes by name, and a main balance by its account', () => {
    const shown = checked(plain())
    expect(shown.matching.accounts.map(row => [row.sourceId, row.accountId, row.onlyPots])).toEqual([['source-ada', 'ada-own', true], ['source-joint', 'joint', false]])
    expect(matched(shown, 'spending')).toMatchObject({ how: 'main', sourceId: 'source-joint' })
    expect(matched(shown, 'ada-holidays').sourceId).toBe('source-ada-holidays')
    expect(shown.answers.links).toContainEqual({ kind: 'account', sourceId: 'source-joint', northId: 'joint' })
    expect(matchIntro(shown, BANK)).toBe(`9 pots have the same name in North and ${BANK}, and Spending is ${BANK} Joint’s main balance.`)
    expect(onlyPotsNote(shown)).toBe(`No pot in North uses ${BANK} Ada’s main balance, so only its pots are linked.`)
  })

  it('ignores case and spacing, and never links an account no pot in North uses', () => {
    const shown = checked({ document: setupHousehold({ main: false }), found: bankRows({ main: false, names: { bills: '  bills ', tax: 'TAX  savings' } }) })
    expect(shown.matching.questions).toEqual([])
    expect(shown.answers.links.every(row => row.kind === 'pot')).toBe(true)
    expect(matchIntro(shown, BANK)).toBe(`All 10 pots have the same name in North and ${BANK}.`)
    expect(onlyPotsNote(shown)).toBe('Only pots are linked. No pot in North uses either account’s main balance.')
  })

  it.each([['Holidays 🐷 ', 'Holidays'], ['✈️Holidays', 'Holidays'], ['holidays 👨‍👩‍👧', 'Holidays'], ['Holidays 🇫🇷', 'Holidays 🏖️']])('matches %s with %s, whatever the emoji', (bank, north) => {
    const document = setupHousehold()
    document.budget.pots.find(pot => pot.id === 'holidays')!.name = north
    const shown = checked({ document, found: bankRows({ names: { holidays: bank } }) })
    expect(shown.matching.questions).toEqual([])
    expect(matched(shown, 'holidays')).toMatchObject({ how: 'same-name', sourceId: 'source-holidays' })
  })

  it('tells pots apart by their emoji when that’s all there is', () => {
    const named = (bills: string, rent: string): Setting => {
      const document = setupHousehold()
      Object.assign(document.budget.pots.find(pot => pot.id === 'bills')!, { name: 'Home 🏠' })
      Object.assign(document.budget.pots.find(pot => pot.id === 'rent')!, { name: 'Home 🚗' })
      return { document, found: bankRows({ names: { bills, rent } }) }
    }
    const same = checked(named('Home 🏠', 'Home 🚗'))
    expect(same.matching.questions).toEqual([])
    expect([matched(same, 'bills').sourceId, matched(same, 'rent').sourceId]).toEqual(['source-bills', 'source-rent'])
    // Without them there's no telling, so it asks.
    expect(checked(named('Home', 'Garden')).blocks.match).toEqual(['match:bills', 'match:rent'])
    // Names that are nothing else are names all the same.
    const only = setupHousehold()
    only.budget.pots.find(pot => pot.id === 'bills')!.name = '🏠'
    expect(checked({ document: only, found: bankRows({ names: { bills: '🚗' } }) }).blocks.match).toEqual(['match:bills'])
  })

  it('asks which of two with one name', () => {
    const setting: Setting = { ...plain(), found: bankRows({ extra: [['holidays-2', 'Holidays', false, 450]] }) }, shown = checked(setting), row = question(shown, 'two-names')
    expect(row).toMatchObject({ must: true, title: 'Holidays', say: `Two ${BANK} pots have this name.` })
    expect(row.options.map(option => [option.label, option.detail])).toEqual([['The one with £612.00', 'The other is left out'], ['The one with £4.50', 'The other is left out'], ['Neither', 'You go on typing its balance']])
    expect(shown.blocks.match).toEqual([row.key])
    expect(canFinish(shown)).toBe(false)
    expect(matched(checked(matching(setting, 'two-names', 'source-holidays')), 'holidays').sourceId).toBe('source-holidays')
    const typed = checked(matching(setting, 'two-names', TYPED))
    expect(typed.answers.links).toHaveLength(9)
    expect(typed.matching.questions).toHaveLength(1)
  })

  it('tells two apart that hold the same', () => {
    const row = question(checked({ ...plain(), found: bankRows({ extra: [['holidays-2', 'Holidays', false, 61200]] }) }), 'two-names')
    expect(row.options.slice(0, 2).map(option => option.label)).toEqual(['The first one with £612.00', 'The second one with £612.00'])
  })

  it('offers what’s left when no name fits, and asks nothing when nothing is', () => {
    const setting: Setting = { ...plain(), found: bankRows({ names: { rent: 'Rent and council tax' } }) }, shown = checked(setting)
    expect(shown.matching.questions).toHaveLength(1)
    expect(question(shown, 'no-name')).toMatchObject({ must: true, say: `No ${BANK} pot has this name.`, options: [{ label: `It’s “Rent and council tax” in ${BANK}`, detail: '£0.00 in it' }, { label: `It isn’t in ${BANK}`, detail: 'You go on typing its balance' }] })
    expect(checked(matching(setting, 'no-name', 'source-rent')).answers.links).toHaveLength(10)
    // Typed, the bank's pot is one that isn't in North.
    expect(question(checked(matching(setting, 'no-name', TYPED)), 'not-in-north')).toMatchObject({ title: 'Rent and council tax', answer: 'leave' })
    const none = checked({ ...plain(), found: bankRows({ without: ['rent'] }) })
    expect(question(none, 'no-name')).toMatchObject({ must: false, options: [], answer: TYPED, note: 'You go on typing its balance.' })
    expect(none.blocks.match).toEqual([])
  })

  it('moves a bank pot from one of North’s to another, and asks about the first again', () => {
    const draft = chooseMatch(EMPTY_DRAFT, 'rent', 'source-bills'), shown = checked({ ...plain(), draft })
    expect(matched(shown, 'rent')).toMatchObject({ how: 'chosen', sourceId: 'source-bills' })
    expect(matched(shown, 'bills').how).toBe('open')
    expect(shown.blocks.match).toEqual(['match:bills'])
    expect(chooseMatch(chooseMatch(EMPTY_DRAFT, 'rent', 'x'), 'bills', 'x').matches).toEqual({ bills: 'x' })
  })

  it('leaves alone an account at another bank, or closed, or in another currency', () => {
    const document = setupHousehold(), other = bankRows()
    document.budget.accounts[1]!.provider = 'Another bank'
    const shown = checked({ document, found: other })
    expect(shown.matching.unknownAccounts).toEqual(['source-ada'])
    expect(shown.answers.links).toHaveLength(7)
    const closed = bankRows()
    closed.accounts[0]!.closed = true
    expect(checked({ document: setupHousehold(), found: closed }).matching.unknownAccounts).toEqual([])
    closed.accounts[0] = { ...closed.accounts[0]!, closed: false, currency: 'EUR' }
    expect(checked({ document: setupHousehold(), found: closed }).answers.links).toHaveLength(7)
  })
})

describe('a bank pot that isn’t in North', () => {
  const paying = (pence: number) => ({ document: setupHousehold(), found: bankRows({ balances: { 'amex-pot': 53630 }, extra: [['own-cars', 'Car repairs', true, 0], ['old', 'Going out', false, pence]], moves: [...paydayMoves(), ...potPair('old', 'amex-pot', 5000, '2026-12-10T10:00:00Z')] }) }) as Setting
  const old = (shown: Preview) => shown.matching.questions.find(row => row.sourceId === 'source-old')!

  it('is suggested only when it holds money and has paid the card’s pot', () => {
    expect(old(checked(paying(1)))).toMatchObject({ must: false, answer: 'add', say: `This ${BANK} pot has £0.01 and isn’t in North.`, options: [{ detail: 'North doesn’t show it' }, { suggested: true, detail: 'It joins your joint pots, with nothing planned' }] })
    expect(old(checked(paying(0)))).toMatchObject({ answer: 'leave', options: [{ suggested: true }, { id: 'add' }] })
    const shown = checked({ ...plain(), found: bankRows({ extra: [['own-cars', 'Car repairs', true, 8500]] }) })
    expect(question(shown, 'not-in-north')).toMatchObject({ answer: 'leave', options: [{ suggested: true }, { detail: 'It joins your own pots, with nothing planned' }] })
  })

  it('is one ordinary pot to save first when it’s added, and only once', () => {
    const setting = paying(1200), shown = checked(setting), id = addedPotId('source-old')
    expect(shown.matching.added).toEqual([{ id, name: 'Going out', accountId: 'joint' }])
    expect(decodeBudgetDocument(JSON.parse(JSON.stringify(shown.document)))).not.toBeNull()
    expect(shown.changes.find(row => row.potId === id)).toMatchObject({ after: { held: 1200 }, why: expect.stringMatching(/^Added to North, and £/) as string })
    expect(() => finishOnServer(setting.found, shown.answers, setting.document)).toThrow('Invalid account link')
    // Saved, but Finish failed: the same draft goes on from there, and adds nothing more.
    const again = checked({ ...setting, document: shown.document })
    expect(again.document).toBe(shown.document)
    expect(again.answers.links).toHaveLength(11)
    expect(setAsideCheck(shown.applied, 'amex', '2026-12-17')!.state).toBe('matches')
    expect(checked(matching(setting, 'not-in-north', 'leave')).matching.added.length).toBeLessThan(2)
  })
})

describe('the draft', () => {
  it('reads back what was saved, and drops what it can’t read', () => {
    const draft: SetupDraft = { matches: { rent: null, bills: 'x' }, extras: { y: null, z: 'new' }, answers: { a: 'yes' }, oneAtATime: true, reached: 'balances' }
    expect(readDraft(JSON.parse(JSON.stringify(draft)))).toEqual(draft)
    for (const bad of [undefined, null, 'x', [], { matches: 3, extras: { a: 4 }, answers: { a: null }, reached: 'done' }]) expect(readDraft(bad)).toEqual(EMPTY_DRAFT)
  })
  it.each([
    ['35 days', '2026-12-17', undefined, '2026-11-12'], ['the oldest purchase still to move', '2026-12-17', '2026-10-20', '2026-10-20'],
    ['no more than 89 days', '2026-12-17', '2026-07-01', '2026-09-19'], ['35 days across the clocks going back', '2026-11-10', undefined, '2026-10-06'],
  ])('looks back %s, from midnight where they are', (_, today, date, from) => {
    const document = setupHousehold({ purchases: date ? [bought('old', date, 100, inPot('groceries'), 'amex:2026-11-24')] : [] })
    expect(lookBackFrom(document, today)).toBe(new Date(`${from}T00:00:00`).toISOString())
  })
  it('opens where it was left, unless a question is open again', () => {
    const quiet = checked(plain()), asks = checked({ document: setupHousehold({ balances: { tax: 255000 } }), found: bankRows({ moves: paydayMoves(['bills', 'holidays', 'ada-holidays']) }) })
    expect(stepToOpen(quiet, {})).toBe('match')
    expect(stepToOpen(quiet, { reached: 'finish' })).toBe('finish')
    expect(stepToOpen(asks, { reached: 'finish' })).toBe('balances')
    expect([afterMatching(quiet), afterMatching(asks)]).toEqual(['finish', 'balances'])
  })
})

it('has only the steps a provider offers', () => {
  expect(setupSteps(providerFor('made-up'))).toEqual(['about', 'connect', 'match', 'balances', 'finish'])
  expect(setupSteps(providerFor('made-up'), { isConnected: true })).toEqual(['match', 'balances', 'finish'])
  expect(setupSteps(providerFor('A bank nobody knows'))).toEqual([])
})

describe('Check and finish', () => {
  const setting: Setting = { document: setupHousehold({ balances: { tax: 255000 } }), found: bankRows({ moves: paydayMoves(['bills', 'holidays', 'ada-holidays']) }) }
  const answered = (): Setting => ({ ...setting, draft: answerConflict(EMPTY_DRAFT, checked(setting).conflicts[0]!, 'make') })

  it('says what will change, with money to move in first', () => {
    const shown = checked(answered())
    expect(differWords(shown, BANK)).toBe(`1 pot doesn’t match ${BANK}.`)
    expect(finishIntro(shown, BANK)).toBe('1 of your 10 pots will change when you press Finish. Tax savings will need £900.00 moved in.')
    expect([moneyToMoveIn(shown.changes).length, otherChanges(shown.changes).length, unchanged(shown.changes).length]).toEqual([1, 0, 9])
    expect(moneyToMoveIn(shown.changes)[0]!.lines).toEqual([{ key: 'held', label: 'In the pot', now: 255000, after: 165000 }, { key: 'into', label: 'To move in', now: 0, after: 90000 }])
    expect(finishIntro(checked(plain()), BANK)).toBe(`All 10 pots match ${BANK}, so no figures change.`)
  })

  it('shows only what is new when the bank is checked once more', () => {
    const before = checked(answered()), rows = { balances: { bills: 18200 }, moves: [...setting.found.moves, potMove('bills', -3200, '2026-12-17T09:31:00Z', { label: 'bill' })] }
    for (const at of ['2026-12-17T09:32:00Z', '2026-12-17T09:30:30Z']) {
      const now = checked({ ...answered(), found: bankRows({ ...rows, at }) }), { changes, asks } = changesSince(before, now)
      expect(asks).toEqual([])
      expect(changes).toMatchObject([{ potId: 'bills', now: { held: 21400 }, after: { held: 18200 }, why: `£32.00 left at 09:31, for a bill ${BANK} paid`, lines: [{ label: 'In the pot', now: 21400, after: 18200 }] }])
    }
    expect(changesSince(before, checked(answered()))).toEqual({ changes: [], asks: [] })
  })

  it('says when undo is too late, and what it opens again', () => {
    const document = setupHousehold({ ticked: ['bills', 'holidays', 'ada-holidays'], balances: { tax: 75000 } }), found = bankRows({ balances: { tax: 75000 }, moves: paydayMoves(['bills', 'holidays', 'ada-holidays']) })
    const shown = checked({ document, found }), server = finishOnServer(found, shown.answers, document), finished = { finishedAt: '2026-12-17T09:40:00Z', countsFrom: found.setup.lookedBackAt }
    const effect = (at: string) => undoEffect(document, dataFrom({ ...server, moves: [...server.moves, potMove('tax', 90000, at)] }, document), finished)
    expect(undoEffect(document, dataFrom(server, document), finished)).toEqual({ reopened: [] })
    expect(effect('2026-12-17T09:31:00Z')).toEqual({ reopened: [{ potId: 'tax', pence: 90000, at: '2026-12-17T09:31:00.000Z' }] })
    expect(effect('2026-12-17T10:05:00Z')).toMatchObject({ late: { potId: 'tax', at: '2026-12-17T10:05:00.000Z' } })
    // Made while setup was open, and agreed there: Finish checks the bank again first, so it's from before the look-back.
    const during = bankRows({ at: '2026-12-17T09:33:00Z', balances: { tax: 165000 }, moves: [...paydayMoves(['bills', 'holidays', 'ada-holidays']), potMove('tax', 90000, '2026-12-17T09:31:00Z')] })
    const agreed = dataFrom(finishOnServer(during, checked({ document, found: during }).answers, document), document), last = { finishedAt: '2026-12-17T09:34:00Z', countsFrom: during.setup.lookedBackAt }
    expect(undoEffect(document, agreed, { ...last, connectedAt: '2026-12-17T09:00:00Z' })).toEqual({ reopened: [{ potId: 'tax', pence: 90000, at: '2026-12-17T09:31:00.000Z' }] })
    expect(undoEffect(document, agreed, { ...last, connectedAt: '2026-12-17T09:32:00Z' })).toEqual({ reopened: [] })
  })
})

it('sets up one pot months later, alone, and leaves the rest as they were', () => {
  const setting: Setting = { document: setupHousehold({ purchases: PURCHASES }), found: bankRows({ names: { rent: 'Not yet' } }) }
  const first = checked(matching(setting, 'no-name', TYPED)), linked = finishOnServer(setting.found, first.answers, setting.document)
  const found = { ...bankRows({ at: '2026-12-17T20:00:00Z' }), setup: { id: 'setup-2', run: 2, draft: {}, lookedBackAt: '2026-12-17T20:00:00Z' } }
  // The household's rows are read again with setup's, so both have the bank's latest.
  const household = { ...linked, readings: found.readings }
  found.pots = found.pots.map(pot => ({ ...pot, ...household.pots.find(row => row.id === pot.id)!.northPotId ? { northPotId: household.pots.find(row => row.id === pot.id)!.northPotId! } : {} }))
  found.accounts = found.accounts.map(row => row.id === 'source-joint' ? { ...row, northAccountId: 'joint' } : row)
  const shown = checked({ document: setting.document, found, household })
  expect(shown.answers.links).toEqual([{ kind: 'pot', sourceId: 'source-rent', northId: 'rent' }])
  expect(shown.answers.heldAtStart).toEqual([])
  expect(shown.linkedPots).toBe(1)
  const before = applyBank(setting.document, dataFrom(household, setting.document), '2026-12-17')
  expect(shown.applied.ticks).toEqual(before.ticks)
})
