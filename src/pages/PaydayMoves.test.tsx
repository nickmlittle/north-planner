// @vitest-environment jsdom
// Payday with moving money on: the order, the money check, and that North never makes a move twice or one that isn't saved.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, within } from '@testing-library/react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { confirmCame } from '../domain/liveOn'
import { monthPaydayPlans } from '../domain/monthStages'
import { readPaydayLists, saveMoves, type NorthsMove } from '../domain/paydayMoves'
import { paydayMonth } from '../domain/sectionsModel'
import { movesToExplain } from '../domain/moveQuestions'
import { paydaySteps, setStepTick } from '../domain/transferTicks'
import { applyBank } from '../domain/bankRecords'
import { accountDataFor } from '../state/bankRows'
import { editEveryMonth } from '../test/months'
import { BEN, SCOPE } from '../test/northMoves'
import { DoTransfers } from './DoTransfers'
import { PaydayFlow } from './PaydayFlow'
import { MONTH, NOW, paydayBudget, paydayWorld } from './paydayWorld.testkit'

const api = vi.hoisted(() => ({ sendMoves: vi.fn(), retryMove: vi.fn(), leaveMove: vi.fn(), pauseMoves: vi.fn() }))
vi.mock('../state/accountsApi', async load => ({ ...await load<object>(), ...api }))
const TODAY = '2026-12-24'
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(NOW); window.localStorage.setItem('north.transferPerson', 'ada') })
afterEach(() => { cleanup(); vi.useRealTimers(); window.localStorage.clear() })

type World = ReturnType<typeof paydayWorld>
function start(document?: BudgetDocument) {
  const world = paydayWorld(document)
  for (const name of ['sendMoves', 'retryMove', 'leaveMove'] as const) api[name].mockReset().mockImplementation(world.api[name] as never)
  return world
}
const show = (world: World, scope = SCOPE, page?: 'payday') => {
  window.localStorage.setItem('north.transferPerson', scope.adultId)
  const device = world.device(scope), view = device.open((document, setDocument) => page ? <PaydayFlow document={document} setDocument={setDocument} month={MONTH} onMonthChange={() => {}} today={TODAY}/>
    : <DoTransfers document={document} setDocument={setDocument} month={MONTH} today={TODAY} joint={false} onClose={() => {}} onPayday={() => {}} onJoint={() => {}}/>)
  return { ...device, view, at: within(view.container) }
}
type Shown = ReturnType<typeof show>
const part = (at: Shown, name: string) => at.at.getByRole('region', { name })
const button = (at: Shown, name: string) => part(at, name).querySelector('.payday-press .button--primary')?.textContent
const says = (at: Shown, name: string) => part(at, name).querySelector('.move-press__why')?.textContent
const rowsIn = (at: Shown, name: string) => [...part(at, name).querySelectorAll('.step__text')].map(each => each.textContent)
const press = (at: Shown, name: string) => act(() => { fireEvent.click(part(at, name).querySelector('.payday-press .button--primary')!) })
const sentIt = async (world: World, at: Shown, text: string) => { await world.pass(1000); act(() => { fireEvent.click(within(at.at.getByText(text).closest('li')!).getByRole('button', { name: /Sent it/ })) }); await world.pass(1000) }
/** Coming back to the page, and long enough for a press to count. */
const look = async (world: World, at: Shown) => { void at.read(); await world.pass(700) }
/** Both adults' sends made and ticked, with the money there. */
async function sends(world: World) {
  world.change(document => {
    let next = document
    for (const step of paydaySteps(monthPaydayPlans(document, MONTH).plans)) if (step.kind === 'fund') next = setStepTick(next, MONTH, step.key, step.amountPence, new Date(), step.personId)
    return setStepTick(next, MONTH, 'ada:fund:extra:out:monzo', 150000, new Date(), 'ada')
  })
  world.server.main.monzo = 193000; world.server.main.joint = 153000
}
/** How often the bank made each of North's moves. */
const times = ({ server }: World) => { const by: Record<string, number> = {}; for (const { key } of server.done) by[key] = (by[key] ?? 0) + 1; return by }
const ONCE = { 'into course': 1, 'into contractor': 1, 'into fun': 1, 'into gym': 1 }
/** The plan's amount for an item, every month. */
const plan = (id: string, change: (item: { entryAmountPence: number; amountPence: number; destination: unknown }) => void) => (document: BudgetDocument) => { const next = structuredClone(document); editEveryMonth(next.budget, items => items.map(item => { if (item.id !== id) return item; const copy = { ...item }; change(copy as never); return copy })); return next }

describe('the order', () => {
  it('is the sends by hand, one press for your pots and one for the joint ones, and nobody is told what the extra comes to', async () => {
    const world = start(), at = show(world)
    await world.pass(1000)
    expect(at.view.container.querySelectorAll('section')).toHaveLength(3)
    expect(rowsIn(at, 'Send')).toEqual(['£1,500.00 to Monzo Ada', '£930.00 to Joint account', '£430.00 to Monzo Ada'])
    expect(rowsIn(at, 'Your pots')).toEqual(['£800.00 to Course fees', '£700.00 to Contractor savings', '£400.00 to Spending', '£30.00 to Gym'])
    expect([button(at, 'Your pots'), button(at, 'Joint pots')]).toEqual([undefined, undefined])
    expect(at.view.container.textContent).not.toMatch(/extra|surplus|rest/i)
    // What can't be made yet looks it.
    expect(['Send', 'Your pots', 'Joint pots'].map(name => part(at, name).querySelectorAll('.step--held').length)).toEqual([0, 4, 2])
  })
  it('one transfer can stand for two sends: only the balance counts', async () => {
    const world = start(), at = show(world)
    await world.pass(1000)
    world.server.main.monzo = 193000
    for (const text of rowsIn(at, 'Send')) await sentIt(world, at, text!)
    await look(world, at)
    expect(button(at, 'Your pots')).toBe('Move all 4 · £1,930.00')
    expect(says(at, 'Joint pots')).toMatch(/^Ready once Ben’s £\d+\.\d\d is sent\.$/)
    expect(button(at, 'Joint pots')).toBeUndefined()
  })
  it('opens the other adult’s pay, where their send can be marked as sent', async () => {
    const world = start(), device = world.device(SCOPE), opened = vi.fn()
    const view = device.open((document, setDocument) => <DoTransfers document={document} setDocument={setDocument} month={MONTH} today={TODAY} joint={false} onClose={() => {}} onPayday={opened} onJoint={() => {}}/>)
    await world.pass(1000); act(() => { fireEvent.click(within(view.container).getByRole('button', { name: 'Open Ben’s pay' })) })
    expect(opened).toHaveBeenCalledWith('ben'); cleanup()
    const page = device.open((document, setDocument) => <PaydayFlow document={document} setDocument={setDocument} month={MONTH} onMonthChange={() => {}} today={TODAY} person="ben"/>)
    act(() => { fireEvent.click(within(page.container).getByText(/Send £600\.00/).closest('li')!.querySelector('.step__sent')!) }); await world.pass(1000)
    expect(Object.keys(world.server.document.ticks![MONTH]!)).toEqual(['ben:fund:joint'])
  })
  it('goes through both presses, saves each list before it sends, and ends', async () => {
    const world = start(), at = show(world)
    await sends(world); await world.pass(1000); await look(world, at)
    press(at, 'Your pots')
    expect(button(at, 'Your pots')).toBe('Checking Made-up bank…')
    await world.pass(1500)
    expect(button(at, 'Your pots')).toMatch(/^Moving \d of 4…$/)
    await world.pass(10_000)
    expect(times(world)).toEqual(ONCE)
    expect(world.server.done.map(row => row.key)).toEqual(Object.keys(ONCE))
    expect(world.server.main.monzo).toBe(0)
    expect(button(at, 'Your pots')).toBeUndefined()
    await world.pass(1000); press(at, 'Joint pots'); await world.pass(20_000)
    expect(times(world)).toEqual({ ...ONCE, 'into rent': 1, 'into food': 1 })
    expect(world.server.unlisted).toEqual([])
    expect(at.view.container.textContent).toContain('January is funded')
  })
  it('makes your pay up from the pot only when less came in', async () => {
    const world = start(paydayBudget(280000)), at = show(world)
    await world.pass(1000)
    expect(rowsIn(at, 'Make your pay up')).toEqual(['£300.00 from Contractor savings'])
    expect(button(at, 'Make your pay up')).toBe('Move £300.00')
    press(at, 'Make your pay up'); await world.pass(15_000)
    expect(times(world)).toEqual({ 'out of contractor': 1 })
    // The £1,700 case: the pay is corrected after North has moved it, and that list offers nothing more.
    world.change(document => confirmCame(document, MONTH, 'ada', new Date(), 'ada', 250000))
    await look(world, at)
    expect(button(at, 'Make your pay up')).toBeUndefined()
    expect(rowsIn(at, 'Make your pay up')).toEqual(['£300.00 more from Contractor savings'])
    cleanup()
    for (const came of [310000, 460000]) { const again = start(paydayBudget(came)), page = show(again); await again.pass(500); expect(page.at.queryByText('Make your pay up')).toBeNull(); cleanup() }
  })
  it('asks how much came in first, and again from Change', async () => {
    const world = start(paydayBudget(null)), at = show(world)
    await world.pass(1000)
    expect(at.at.getByRole('heading', { level: 1 })).toHaveTextContent('How much came in?')
    fireEvent.change(at.at.getByRole('textbox'), { target: { value: '4,600.00' } })
    act(() => { fireEvent.click(at.at.getByRole('button', { name: 'Confirm' })) }); await world.pass(1000)
    expect(at.at.getByRole('heading', { level: 1 })).toHaveTextContent('Your payday moves')
    act(() => { fireEvent.click(at.at.getByRole('button', { name: 'Change' })) })
    expect(at.at.getByRole('textbox')).toHaveValue('4,600.00')
    act(() => { fireEvent.click(at.at.getByRole('button', { name: 'Cancel' })) })
    expect(at.at.getByRole('heading', { level: 1 })).toHaveTextContent('Your payday moves')
  })
})

describe('the money check', () => {
  it('starts nothing for an account that’s short, and offers it once the money is there', async () => {
    const world = start(), at = show(world)
    await sends(world); world.server.main.monzo = 181000
    await look(world, at)
    expect([says(at, 'Your pots'), button(at, 'Your pots')]).toEqual([expect.stringMatching(/ is £120\.00 short\.$/), 'Check again'])
    expect(button(at, 'Joint pots')).toBe('Move all 2 · £1,530.00')
    world.server.main.monzo = 193000
    await look(world, at)
    expect(button(at, 'Your pots')).toBe('Move all 4 · £1,930.00')
  })
  it('is made again on the press: money that has gone by hand since moves nothing', async () => {
    const world = start(), at = show(world)
    await sends(world); await look(world, at)
    world.bankMove('fun', 40000, new Date(), false)
    press(at, 'Your pots'); await world.pass(3000)
    expect(api.sendMoves).not.toHaveBeenCalled()
    expect(says(at, 'Your pots')).toBe('This list has changed, so your press moved nothing. Here’s what’s left.')
    expect(button(at, 'Your pots')).toBe('Move all 3 · £1,530.00')
  })
})

it('a short account can be checked again from the page', async () => {
  const world = start(), at = show(world)
  await sends(world); world.server.main.monzo = 181000; await look(world, at)
  expect(button(at, 'Your pots')).toBe('Check again')
  world.server.main.monzo = 193000; press(at, 'Your pots'); await world.pass(1000)
  expect(button(at, 'Your pots')).toBe('Move all 4 · £1,930.00')
  expect(api.sendMoves).not.toHaveBeenCalled()
})

it('two moves into one pot are made one after the other, from one press', async () => {
  const world = start(plan('gym', item => { item.destination = { kind: 'pot', potId: 'course' } })(paydayBudget())), at = show(world)
  await sends(world); await look(world, at)
  expect(rowsIn(at, 'Your pots')).toEqual(['£800.00 to Course fees', '£700.00 to Contractor savings', '£400.00 to Spending', '£30.00 to Course fees'])
  press(at, 'Your pots'); await world.pass(40_000)
  expect(world.server.done.map(row => [row.key, row.pence])).toEqual([['into course', 80000], ['into contractor', 70000], ['into fun', 40000], ['into course', 3000]])
  expect(world.server.unlisted).toEqual([])
})
it('the second of two into one pot waits while the bank refuses the first, and goes with it', async () => {
  const world = start(plan('gym', item => { item.destination = { kind: 'pot', potId: 'course' } })(paydayBudget())), at = show(world)
  await sends(world); await look(world, at); world.server.turns = ['refused']
  press(at, 'Your pots'); await world.pass(40_000)
  expect([button(at, 'Your pots'), world.server.done.length]).toEqual(['Try these 2 again', 2])
  press(at, 'Your pots'); await world.pass(40_000)
  expect(world.server.done.map(row => row.pence)).toEqual([70000, 40000, 80000, 3000])
})

describe('never twice', () => {
  async function ready(document?: BudgetDocument) { const world = start(document), at = show(world); await sends(world); await look(world, at); return { world, at } }
  it('two devices press first at the same moment', async () => {
    const { world, at } = await ready(), other = show(world)
    await world.pass(1000); press(at, 'Your pots'); press(other, 'Your pots'); await world.pass(60_000)
    expect(times(world)).toEqual(ONCE)
    expect(world.server.unlisted).toEqual([])
  })
  it('both adults press for the joint pots', async () => {
    const { world, at } = await ready(), ben = show(world, BEN)
    await world.pass(1000); press(at, 'Joint pots'); press(ben, 'Joint pots'); await world.pass(60_000)
    expect(times(world)).toEqual({ 'into rent': 1, 'into food': 1 })
  })
  it.each(['unheard', 'never'] as const)('an answer that’s lost (%s), then the page opened again', async how => {
    const { world, at } = await ready()
    world.next(how); press(at, 'Your pots'); await world.pass(20_000)
    const saved = JSON.stringify(readPaydayLists(world.server.document))
    if (how === 'never') expect(says(at, 'Your pots')).toBe('North couldn’t be reached, so money may or may not have moved. Press again: nothing moves twice.')
    cleanup(); const again = show(world); await world.pass(1000)
    if (how === 'never') { press(again, 'Your pots'); await world.pass(20_000) }
    expect(times(world)).toEqual(ONCE)
    expect(JSON.stringify(readPaydayLists(world.server.document))).toBe(saved)
  })
  it('an old page, with the budget changed since', async () => {
    const { world, at } = await ready()
    at.own.isOnline = false; const other = show(world); await world.pass(1000); press(other, 'Your pots'); await world.pass(20_000)
    at.own.isOnline = true; press(at, 'Your pots'); await world.pass(20_000)
    expect(times(world)).toEqual(ONCE)
  })
  it('a list that isn’t saved sends nothing, and the next press uses it', async () => {
    const { world, at } = await ready()
    at.own.saves = false; press(at, 'Your pots'); await world.pass(25_000)
    expect(api.sendMoves).not.toHaveBeenCalled()
    expect(says(at, 'Your pots')).toBe('Your last change hasn’t saved yet, so this press moved nothing. Try again.')
    at.own.saves = true; act(() => at.save()); const ids = JSON.stringify(readPaydayLists(world.server.document)); await world.pass(1000)
    press(at, 'Your pots'); await world.pass(20_000)
    expect(times(world)).toEqual(ONCE)
    expect(JSON.stringify(readPaydayLists(world.server.document))).toBe(ids)
  })
  it.each([['taken away', undefined], ['unreadable', { [MONTH]: { 'ada:in:monzo': [{ id: 1 }] } }]])('a list %s after North has moved it: nothing more is offered, whatever the plan asks for', async (_, lists) => {
    const { world, at } = await ready()
    press(at, 'Your pots'); await world.pass(20_000)
    world.change(document => plan('fun', item => { item.destination = { kind: 'pot', potId: 'gym' } })({ ...document, paydayMoves: lists as never })); world.server.main.monzo = 500000
    await look(world, at)
    expect([button(at, 'Your pots'), button(at, 'Joint pots')]).toEqual([undefined, undefined])
  })
  it('a plan changed after the press is the person’s to make', async () => {
    const { world, at } = await ready()
    press(at, 'Your pots'); await world.pass(20_000)
    world.change(plan('fun', item => { item.entryAmountPence = item.amountPence = 80000 })); world.server.main.monzo = 500000
    await look(world, at)
    // Twice as much is planned, so what's left is just what North moved before.
    expect(rowsIn(at, 'Your pots')).toContain('£400.00 more to Spending')
    expect(button(at, 'Your pots')).toBeUndefined()
  })
})

describe('someone else, meanwhile', () => {
  async function ready(document?: BudgetDocument) { const world = start(document), at = show(world); await sends(world); await look(world, at); return { world, at } }
  it('a budget changed on another device since the page opened is read before the press saves', async () => {
    const { world, at } = await ready()
    world.change(document => ({ ...document, pins: ['fun'] } as never)); press(at, 'Your pots'); await world.pass(15_000)
    expect(times(world)).toEqual(ONCE)
  })
  it('the other adult’s press leaves yours as they were, with no Copy', async () => {
    const { world, at } = await ready(), ben = show(world, BEN)
    await world.pass(1000); press(ben, 'Joint pots'); await world.pass(10_000)
    await act(async () => { await vi.advanceTimersByTimeAsync(0) }); at.own.rows = world.device(SCOPE).own.rows; act(() => at.redraw()); await world.pass(1000)
    expect(button(at, 'Your pots')).toBe('Move all 4 · £1,930.00')
    expect(part(at, 'Your pots').textContent).not.toContain('Copy')
  })
  it('your press doesn’t close a move the other adult can still try again', async () => {
    const { world, at } = await ready(), ben = show(world, BEN)
    await world.pass(1000); world.server.turns = ['refused']; press(ben, 'Joint pots'); await world.pass(700_000)
    await look(world, at); press(at, 'Your pots'); await world.pass(20_000); await look(world, ben)
    expect(button(ben, 'Joint pots')).toBe('Try £1,020.00 again')
  })
})

describe('what a press says', () => {
  const twoIntoCourse = () => plan('gym', item => { item.destination = { kind: 'pot', potId: 'course' } })(paydayBudget())
  async function ready(document?: BudgetDocument) { const world = start(document), at = show(world); await sends(world); await look(world, at); return { world, at } }
  it('says the rest didn’t move when the list changes after some of it went', async () => {
    const { world, at } = await ready(twoIntoCourse())
    press(at, 'Your pots'); await world.pass(3500); world.change(document => ({ ...document, pins: ['fun'] } as never)); await world.pass(20_000)
    expect(times(world)).toEqual({ 'into course': 1, 'into contractor': 1, 'into fun': 1 })
    expect([says(at, 'Your pots'), button(at, 'Your pots')]).toEqual(['This list has changed, so the rest didn’t move. Here’s what’s left.', 'Move £30.00'])
    press(at, 'Your pots'); await world.pass(20_000)
    expect(world.server.done).toHaveLength(4)
  })
  it.each([
    ['over-day-limit', 'The rest is more than you can move today, so it didn’t move.'],
    ['off', 'Moving money has been turned off, so the rest didn’t move.'],
    ['unavailable', 'North can’t move money for you right now, so the rest didn’t move. Copy this, or come back later.'],
    ['out-of-date', 'Made-up bank couldn’t be reached, so the rest didn’t move. Try again.'],
  ] as const)('says only the rest didn’t move when the second part of a press is refused: %s', async (reason, text) => {
    const { world, at } = await ready(twoIntoCourse())
    if (reason === 'over-day-limit') world.server.perDayPence = 191000
    press(at, 'Your pots'); await world.pass(3500); if (reason !== 'over-day-limit') world.server.no = reason
    await world.pass(20_000)
    expect(times(world)).toEqual({ 'into course': 1, 'into contractor': 1, 'into fun': 1 })
    expect(says(at, 'Your pots')).toBe(text)
    expect(button(at, 'Your pots')).toBe('Move £30.00')
    // Pressed again, nothing at all has moved for that press.
    press(at, 'Your pots'); await world.pass(20_000)
    expect(says(at, 'Your pots')).toMatch(reason === 'over-day-limit' ? /^That’s more than you can move today, so nothing moved\.$/ : /so (nothing moved|this press moved nothing)\./)
    expect(world.server.done).toHaveLength(3)
  })
  it('says the same when a move tried again went and the rest was refused', async () => {
    const { world, at } = await ready(twoIntoCourse())
    world.server.turns = ['refused']; press(at, 'Your pots'); await world.pass(20_000)
    press(at, 'Your pots'); await world.pass(700); world.server.no = 'unavailable'; await world.pass(20_000)
    expect(times(world)).toMatchObject({ 'into course': 1 })
    expect(says(at, 'Your pots')).toBe('North can’t move money for you right now, so the rest didn’t move. Copy this, or come back later.')
  })
  it('says nothing moved when the first part was taken on but none of it went', async () => {
    const { world, at } = await ready(plan('fun', item => { item.destination = { kind: 'pot', potId: 'course' } })(plan('gym', item => { item.destination = { kind: 'pot', potId: 'course' } })(paydayBudget())))
    world.server.turns = ['stops']; press(at, 'Your pots'); await world.pass(1500); world.server.no = 'unavailable'; await world.pass(20_000)
    expect(world.server.done).toEqual([])
    expect(says(at, 'Your pots')).toMatch(/so this press moved nothing\./)
  })
  it('says nothing moved when the one tried again was refused again, and then the rest', async () => {
    const { world, at } = await ready()
    world.server.turns = ['refused', 'stops']; press(at, 'Your pots'); await world.pass(20_000)
    world.server.turns = ['refused']; press(at, 'Your pots'); await world.pass(700); world.server.no = 'off'; await world.pass(20_000)
    expect(world.server.done).toEqual([])
    expect(says(at, 'Your pots')).toBe('Moving money has been turned off, so nothing moved.')
  })
  it('says nothing about a lost answer once the move shows, first time or tried again', async () => {
    const { world, at } = await ready()
    world.server.turns = ['refused']; press(at, 'Your pots'); await world.pass(20_000)
    world.next('unheard'); press(at, 'Your pots'); await world.pass(20_000)
    expect(times(world)).toEqual(ONCE)
    expect(says(at, 'Your pots')).toBeUndefined()
  })
  it('doesn’t wait for the bank to show your own before moving the joint ones, and gives up waiting for the first of two into one pot', async () => {
    const { world, at } = await ready(twoIntoCourse())
    world.server.isSlow = true; press(at, 'Your pots'); await world.pass(30_000)
    expect(button(at, 'Your pots')).toBe('Checking Made-up bank…')
    await world.pass(60_000); await look(world, at)
    expect(button(at, 'Your pots')).toBe('Move £30.00')
    press(at, 'Joint pots'); await world.pass(15_000)
    expect(times(world)).toMatchObject({ 'into rent': 1, 'into food': 1, 'into course': 1 })
  })
  it('says when the bank can’t be read, and looks again', async () => {
    const { world, at } = await ready()
    at.own.rows = { ...at.own.rows, transfers: { ...at.own.rows.transfers!, kept: true } }; at.own.isOnline = false; act(() => at.redraw()); await world.pass(700)
    expect([says(at, 'Your pots'), button(at, 'Your pots')]).toEqual(['Can’t reach Made-up bank.', 'Check again'])
    expect(part(at, 'Your pots').textContent).not.toContain('Copy')
    at.own.isOnline = true; press(at, 'Your pots'); await world.pass(1000)
    expect(button(at, 'Your pots')).toBe('Move all 4 · £1,930.00')
  })
})

describe('what didn’t go', () => {
  async function pressed(turns: World['server']['turns']) { const world = start(), at = show(world); await sends(world); await look(world, at); world.server.turns = turns; press(at, 'Your pots'); await world.pass(20_000); return { world, at } }
  it('is named, and one button tries just those again: the same ID for a refusal, a new saved one for a move that never started', async () => {
    const { world, at } = await pressed(['ok', 'refused', 'stops']), first = world.server.made.map(row => row.id)
    expect(part(at, 'Your pots').textContent).toContain('said no, so nothing moved.')
    expect(part(at, 'Your pots').textContent).toContain('North didn’t get to this one, so nothing moved.')
    expect(button(at, 'Your pots')).toBe('Try these 3 again')
    press(at, 'Your pots'); await world.pass(40_000)
    expect(times(world)).toEqual(ONCE)
    expect(world.server.unlisted).toEqual([])
    expect(world.server.made.map(row => row.id).filter(id => !first.includes(id))).toHaveLength(2)
    expect(world.server.done.find(row => row.key === 'into contractor')!.id).toBe(first[1])
  })
  it('two devices trying again give a move that never started one new ID', async () => {
    const { world, at } = await pressed(['ok', 'stops']), other = show(world)
    await world.pass(1000); press(at, 'Your pots'); press(other, 'Your pots'); await world.pass(60_000)
    expect(times(world)).toEqual(ONCE)
    expect(world.server.unlisted).toEqual([])
  })
  it('one the bank hasn’t answered for has nothing to press or copy until its record says', async () => {
    const { world, at } = await pressed(['went-unsaid']), page = show(world, SCOPE, 'payday')
    await world.pass(100)
    expect(part(at, 'Your pots').textContent).toContain('hasn’t said if this went. North is checking, so don’t move it yourself yet.')
    expect(within(at.at.getByText('£800.00 to Course fees').closest('li')!).queryByRole('button')).toBeNull()
    expect(page.at.queryByRole('button', { name: /Copy £800\.00/ })).toBeNull()
    await world.pass(90_000)
    expect(times(world)).toEqual({ 'into course': 1 })
    expect(button(at, 'Your pots')).toBe('Try these 3 again')
  })
  it('one refused that nobody asks for any more is closed at the next press, so it can’t hold up the next payday', async () => {
    const { world, at } = await pressed(['ok', 'ok', 'refused', 'refused'])
    world.change(plan('gym', item => { item.entryAmountPence = item.amountPence = 2500 }))
    await world.pass(700_000); await look(world, at)
    expect(button(at, 'Your pots')).toBe('Try £400.00 again')
    press(at, 'Your pots'); await world.pass(20_000)
    expect(world.server.made.map(row => row.state)).toEqual(['done', 'done', 'done', 'left'])
    expect(rowsIn(at, 'Your pots')).toContain('£25.00 to Gym')
  })
})

it('only the ID the server said never started is given a new one: another device’s newer one is kept', () => {
  const end = { kind: 'pot', sourceId: 'at-gym' } as const, saved = (id: string) => ({ id, key: 'ada:move:gym', from: end, to: end, pence: 3000 })
  const move = { step: { key: 'ada:move:gym', part: 'in', accountId: 'monzo', potId: 'gym', pence: 3000, open: true }, list: 'ada:in:monzo', is: 'todo', saved: saved('first'), from: end, to: end, transfer: { id: 'first', state: 'not-moved' } } as unknown as NorthsMove
  const ids = (id: string) => saveMoves({ ...paydayBudget(), paydayMoves: { [MONTH]: { 'ada:in:monzo': [saved(id)] } } }, MONTH, [move], () => 'new').paydayMoves![MONTH]!['ada:in:monzo']!.map(row => row.id)
  expect([ids('first'), ids('second')]).toEqual([['new'], ['second']])
})

it('each move North made is for its own step, whatever the day or the plan, so Home never asks about it', async () => {
  const world = start(), at = show(world); await sends(world); await look(world, at)
  press(at, 'Your pots'); await world.pass(20_000)
  for (const row of world.server.moves) row.at = new Date(2027, 0, 14, 9).toISOString()
  world.change(plan('fun', item => { item.entryAmountPence = item.amountPence = 41234 }))
  await look(world, at)
  const data = accountDataFor(at.own.rows, at.own.document)
  expect(movesToExplain(applyBank(at.own.document, data, '2027-01-15'), data, '2027-01-15', 'both')).toEqual([])
  const fun = paydayMonth(applyBank(at.own.document, data, '2027-01-15'), MONTH, '2027-01-15').people.find(row => row.person === 'ada')!.steps.find(step => step.to === 'fun')!
  expect([fun.amount, fun.changedFrom]).toEqual([41234, 40000])
})
