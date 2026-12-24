// @vitest-environment jsdom
// The joint pot moves, once North can make them: what's offered, when, and what is never offered twice.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react'
import type { BankMove } from '../domain/accountData'
import type { BudgetDocument } from '../domain/budgetDocument'
import type { BudgetItem } from '../domain/monthlyBudget'
import { setPayDate } from '../domain/payConfirmation'
import { monthPaydayPlans } from '../domain/monthStages'
import type { MoveEnd, Transfer, Transfers } from '../domain/northMoves'
import { paydaySteps, setStepTick } from '../domain/transferTicks'
import type { AccountRows, MoveToMake } from '../state/accountsApi'
import type { Bank } from '../state/bank'
import { bankMove } from '../test/bank'
import { bankData, JOINT_POTS, paidIn } from '../test/linkedHousehold'
import { editEveryMonth } from '../test/months'
import { BEN, rowsFor, SCOPE, transfers } from '../test/northMoves'
import { DoTransfers } from './DoTransfers'
import { renderLinked } from './linkedBank.testkit'
import { PaydayFlow } from './PaydayFlow'

const api = vi.hoisted(() => ({ sendMoves: vi.fn(), retryMove: vi.fn(), leaveMove: vi.fn(), pauseMoves: vi.fn() }))
vi.mock('../state/accountsApi', async load => ({ ...await load<object>(), ...api }))

const MONTH = '2026-12', TODAY = '2026-11-30', at = (hour: number, minute: number, day = 30) => new Date(2026, 10, day, hour, minute).toISOString()
const NOW = new Date(2026, 10, 30, 9, 41)
let clock = 0
beforeEach(() => {
  clock = 0; onClose.mockClear()
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW)
  window.localStorage.setItem('north.transferPerson', 'ada')
  vi.stubGlobal('navigator', { ...window.navigator, clipboard: { writeText: vi.fn(async () => {}) } })
  for (const call of Object.values(api)) call.mockReset().mockResolvedValue({ kind: 'done' })
})
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.localStorage.clear() })

let change: (next: (document: BudgetDocument) => BudgetDocument) => void
const onClose = vi.fn(), onSettings = vi.fn()
/** Pay is in, and every send is made but these. No pot move is. */
function sentAllBut(open: string[] = [], document = paidIn()): BudgetDocument {
  return paydaySteps(monthPaydayPlans(document, MONTH).plans).filter(step => step.kind === 'fund' && !open.includes(step.key))
    .reduce((next, step) => setStepTick(next, MONTH, step.key, step.amountPence, new Date(at(9, 31)), step.personId), document)
}
type Seen = { list?: Transfer[]; moves?: BankMove[]; more?: Partial<Transfers> }
type Options = Seen & { joint?: boolean; pots?: readonly string[]; as?: typeof SCOPE; pence?: number; month?: string; today?: string; page?: 'payday'; patch?: (rows: AccountRows) => AccountRows; bank?: Partial<Bank>; owner?: string; readAt?: string; countsFrom?: string }
/** The screen, what the bank and the server say next, and what they would say if asked. */
function open(saved: BudgetDocument, { list = [], moves = [], more, joint = false, pots = JOINT_POTS, as = SCOPE, pence = 400000, month = MONTH, today = TODAY, page, patch = rows => rows, bank = {}, owner, readAt = at(9, 40), countsFrom }: Options = {}) {
  const update = vi.fn(async () => 'good' as const), reload = vi.fn(async () => true), account = owner ? { joint: false, ownerAdultId: owner } : {}
  const read = (seen: Seen) => {
    const given = bankData(seen.moves ?? moves, { at: readAt, pots, pence }), data = countsFrom ? { ...given, links: given.links.map(link => ({ ...link, countsFrom })) } : given, rows = rowsFor(data, transfers(seen.list ?? list, seen.more ?? more))
    return { data, bank: { rows: patch({ ...rows, accounts: rows.accounts.map(row => ({ ...row, ...account })) }), lastGoodAt: () => new Date().toISOString(), reload, update, ...bank } }
  }
  const first = read({})
  const shown = renderLinked(saved, first.data, today, (document, setDocument) => { change = setDocument; return page === 'payday' ? <PaydayFlow document={document} setDocument={setDocument} month={month} onMonthChange={() => {}} today={today}/>
    : <DoTransfers document={document} setDocument={setDocument} month={month} today={today} joint={joint} payOf={as.adultId} onClose={onClose} onPayday={() => {}} onJoint={() => {}} onSettings={onSettings}/> }, { as: as.adultId, scope: as, bank: first.bank })
  const say = (seen: Seen) => shown.set(read(seen))
  return { page: shown, say, whenAsked: (seen: Seen) => update.mockImplementation(async () => { say(seen); return 'good' }), whenRead: (seen: Seen) => reload.mockImplementation(async () => { say(seen); return true }), update }
}
const MAIN: MoveEnd = { kind: 'account', sourceId: 'joint-account' }, potEnd = (id: string): MoveEnd => ({ kind: 'pot', sourceId: `source-${id}` })
const transfer = (id: string, potId: string, pence: number, state: Transfer['state'], more: Partial<Transfer> = {}): Transfer => ({ id, process: 'payday', adultId: 'ada', from: MAIN, to: potEnd(potId), pence, startedAt: at(9, 40), state, canRetry: state === 'failed', canLeave: state === 'failed', bankMoves: [], ...more })
const PLAN: Record<string, number> = { bills: 96558, groceries: 32547, holidays: 158636 }
const move = (potId: string, pence = PLAN[potId]!, more: Partial<BankMove> = {}) => bankMove(potId, potId, pence, at(9, 41), { byNorth: true, ...more })

const count = () => document.querySelector('.funnel-top .count')!.textContent
const row = (text: string) => screen.getByText(text).closest('li')!
const buttons = (text: string) => within(row(text)).queryAllByRole('button').map(button => button.textContent)
const actions = () => [...document.querySelectorAll('.funnel-actions button')].map(button => button.textContent)
const line = () => document.querySelector('.move-press__why')?.textContent
/** A press, then all that follows from it: the bank asked, the page drawn again, the moves sent and read back. */
const press = async (name: string | RegExp, inside: HTMLElement = document.body) => {
  clock += 1000
  act(() => { fireEvent.click(within(inside).getByRole('button', { name })) })
  for (let turn = 0; turn < 6; turn += 1) await act(async () => { await new Promise(resolve => { setTimeout(resolve, 0) }) })
}
const sent = (call = 0) => api.sendMoves.mock.calls[call]![3] as MoveToMake[]
const BILLS = '£965.58 to Bills', GROCERIES = '£325.47 to Groceries', HOLIDAYS = '£1,586.36 to Holidays', EMERGENCY = '£1,489.23 to Emergency'
const ALL = ['bills', 'groceries', 'holidays'], KEY = 'household:move:bills'
const saved = () => { let now: BudgetDocument | undefined; act(() => change(current => { now = current; return current })); return now! }
const tick = async (text: string) => { clock += 1000; await act(async () => { fireEvent.click(within(row(text)).getByRole('checkbox')) }) }
/** Each pot's plan changed by so much, with both shares sent again at what that makes them. */
const shift = (by: Record<string, number>) => act(() => change(document => {
  for (const [potId, pence] of Object.entries(by)) editEveryMonth(document.budget, (items: BudgetItem[]) => { const first = items.findIndex(item => item.destination.kind === 'pot' && item.destination.potId === potId && item.frequency === 'monthly'); return items.map((item, index) => index === first ? { ...item, amountPence: item.amountPence + pence, entryAmountPence: item.entryAmountPence + pence } : item) })
  return sentAllBut([], { ...document })
}))

describe('with nothing for North to do', () => {
  const plain = (document_: BudgetDocument, options: Options) => { open(document_, options); const html = document.body.innerHTML.replace(/_r_\w+_/g, 'id'); expect(html).toContain('Joint pot moves'); cleanup(); return html }
  const off = (rows: AccountRows) => ({ ...rows, transfers: undefined })
  it('they are as they were with moving money off', () => {
    const before = plain(sentAllBut(), { joint: true, patch: off })
    expect(plain(sentAllBut(), { joint: true, more: { onAdultIds: [] } })).toBe(before)
    expect(plain(sentAllBut(), { joint: true, patch: rows => ({ ...rows, stopped: { at: at(9, 0) } }) })).toBe(before)
  })
  it('they are as they were with no pot linked', () => {
    expect(plain(sentAllBut(), { joint: true, pots: [] })).toBe(plain(sentAllBut(), { joint: true, pots: [], patch: off }))
  })
  it('they are as they were before this payday’s days, when the bank’s moves don’t count yet', () => {
    const early = ['ada', 'ben'].reduce((next, id) => setPayDate(next, MONTH, id, '2026-11-30'), { ...sentAllBut(), payConfirmations: {} } as BudgetDocument), options = { joint: true, today: '2026-11-25', readAt: at(9, 40, 25) }
    expect(plain(early, options)).toBe(plain(early, { ...options, patch: off }))
  })
})

describe('the joint pot moves', () => {
  it('have a Move on each North can make, one for all, and the rest in their own part', () => {
    open(sentAllBut(), { joint: true })
    expect(count()).toBe('Joint pot moves · 0 of 4 done')
    expect(screen.getByText(/^Out of/)).toHaveTextContent('Out of Monzo Joint, into each pot. Ben’s pay and yours are both in, so North can move these for you.')
    expect([BILLS, GROCERIES, HOLIDAYS].map(buttons)).toEqual([['Move'], ['Move'], ['Move']])
    expect(actions()).toEqual(['Move all 3 · £2,877.41'])
    expect(within(screen.getByRole('region', { name: 'Yours to move in Monzo' })).getByText(EMERGENCY)).toBeInTheDocument()
    expect(row(EMERGENCY)).toHaveTextContent('From Monzo Joint Savings')
    expect(row(EMERGENCY)).toHaveTextContent('This pot isn’t linked, so North can’t move money into it.')
    expect(buttons(EMERGENCY)).toEqual(['Copy £1,489.23', 'Sent it'])
  })
  it('go as one move each out of the main balance, and are done as the bank shows them', async () => {
    const { say, whenRead } = open(sentAllBut(), { joint: true })
    whenRead({ list: ALL.map(id => transfer(id, id, PLAN[id]!, 'moving')) })
    await press('Move all 3 · £2,877.41')
    expect(api.sendMoves).toHaveBeenCalledExactlyOnceWith(SCOPE, 'payday', { seen: 0, record: 'as-read', revision: 1 }, sent())
    expect(sent().map(({ from, to, pence }) => ({ from, to, pence }))).toEqual(ALL.map(id => ({ from: MAIN, to: potEnd(id), pence: PLAN[id] })))
    expect(actions()).toEqual(['Moving 1 of 3…', 'Stop after this one'])
    say({ list: [transfer('bills', 'bills', PLAN.bills!, 'done', { bankMoves: [{ sourceAccountId: 'account', providerId: 'bills' }] }), transfer('groceries', 'groceries', PLAN.groceries!, 'moving'), transfer('holidays', 'holidays', PLAN.holidays!, 'moving')], moves: [move('bills')] })
    expect(row(BILLS)).toHaveTextContent('Moved 09:41')
    expect(count()).toBe('Joint pot moves · 1 of 4 done')
    expect(actions()[0]).toBe('Moving 2 of 3…')
  })
  it('wait for both shares, whichever joint account they’re for', () => {
    open(sentAllBut(['ben:fund:joint']), { joint: true })
    expect(screen.getByText('Ready once Ben’s £1,552.27 reaches Monzo Joint.')).toBeInTheDocument()
    expect(buttons(BILLS)).toEqual([])
    expect(actions()).toEqual(['Back to Home'])
    cleanup()
    open(sentAllBut(['ben:fund:saving']), { joint: true })
    expect(buttons(BILLS)).toEqual([])
  })
  it('follow the plan while they’re open, so a press moves what’s due now', async () => {
    open(sentAllBut(), { joint: true })
    shift({ groceries: -1000, bills: 1000 })
    const groceries = [...document.querySelectorAll('.step__text')].map(each => each.textContent!).find(text => text.endsWith('Groceries'))!
    expect(groceries).not.toBe(GROCERIES)
    await press('Move', row(groceries))
    expect(`£${(sent()[0]!.pence / 100).toFixed(2)} to Groceries`).toBe(groceries)
  })
  it('go only for what’s left of one made in part, which can be left at that', async () => {
    open(sentAllBut(), { joint: true, moves: [bankMove('part', 'bills', 90000, at(9, 35))] })
    const rest = '£65.58 more to Bills'
    expect(row(rest)).toHaveTextContent('£900.00 moved, £65.58 less than planned')
    expect(buttons(rest)).toEqual(['Leave it at £900.00', 'Move'])
    await press('Move', row(rest))
    expect(sent()).toMatchObject([{ to: potEnd('bills'), pence: 6558 }])
    await press('Leave it at £900.00')
    expect(actions()).toEqual(['Move the other 2 · £1,911.83'])
    // The plan's £50 more isn't North's to add, because someone said this was enough.
    shift({ bills: 5000 })
    expect(row('£50.00 more to Bills')).toHaveTextContent('£965.58 was ticked as done, so the rest is yours to move.')
    expect(actions()).toEqual(['Move the other 2 · £1,911.83'])
  })
  it('are left at what moved so that North won’t add to it, for whoever has it on, and as before with it stopped', async () => {
    const part = { joint: true, moves: [bankMove('part', 'bills', 90000, at(9, 35))] }, mark = async (options: Options) => { open(sentAllBut(), { ...part, ...options }); await press('Leave it at £900.00'); const { onLinked } = saved().ticks![MONTH]![KEY]!; cleanup(); return onLinked }
    expect([await mark({}), await mark({ more: { onAdultIds: ['ben'] } }), await mark({ more: { onAdultIds: [] } }), await mark({ patch: rows => ({ ...rows, stopped: { at: at(9, 0) } }) })]).toEqual([true, true, undefined, undefined])
  })
  it('move nothing when one was made in the bank’s app and North hadn’t heard', async () => {
    const { whenAsked } = open(sentAllBut(), { joint: true })
    whenAsked({ moves: [bankMove('by-hand', 'bills', PLAN.bills!, at(9, 40))] })
    await press('Move', row(BILLS))
    expect(api.sendMoves).not.toHaveBeenCalled()
    expect(line()).toBe('This list has changed, so your press moved nothing. Here’s what’s left.')
    expect(row(BILLS)).toHaveTextContent('Moved 09:40')
  })
  it('stay with an adult who doesn’t have it on', () => {
    open(sentAllBut(), { joint: true, more: { onAdultIds: ['ada'] }, as: BEN })
    expect(screen.getByText(/^Out of/)).toHaveTextContent('so either of you can make these.')
    expect(buttons(BILLS)).toEqual(['Copy £965.58'])
    expect(actions()).toEqual(['Back to Home'])
  })
  it('stay with the person over the limit for one move, with Copy and why', () => {
    open(sentAllBut(), { joint: true, more: { perMovePence: 150000 } })
    expect(within(screen.getByRole('region', { name: 'Yours to move in Monzo' })).getByText(HOLIDAYS)).toBeInTheDocument()
    expect(row(HOLIDAYS)).toHaveTextContent('Over your £1,500.00 limit for one move.')
    expect(buttons(HOLIDAYS)).toEqual(['Copy £1,586.36'])
  })
})

describe('one that’s already done', () => {
  it('is ticked, left out of the button, and comes back when it’s unticked', async () => {
    open(sentAllBut(), { joint: true })
    await tick(BILLS)
    expect(row(BILLS)).toHaveTextContent('Already done')
    expect(saved().ticks![MONTH]![KEY]).toMatchObject({ amountPence: PLAN.bills, by: 'ada', onLinked: true })
    expect(actions()).toEqual(['Move the other 2 · £1,911.83'])
    await tick(BILLS)
    expect(saved().ticks![MONTH]![KEY]).toBeUndefined()
    expect(actions()).toEqual(['Move all 3 · £2,877.41'])
  })
  it('never moves again when the plan rises, however the rest is moved', async () => {
    const { say } = open(sentAllBut(), { joint: true })
    await tick(BILLS)
    shift({ bills: 5000 })
    const rest = '£50.00 more to Bills'
    expect(row(rest)).toHaveTextContent('£965.58 was ticked as done, so the rest is yours to move.')
    expect(buttons(rest)).toEqual(['Copy £50.00', 'Leave it at £965.58', 'Undo £965.58'])
    expect(actions()).toEqual(['Move the other 2 · £1,911.83'])
    say({ moves: [bankMove('rest', 'bills', 5000, at(9, 45))] })
    expect(screen.queryByText(rest)).toBeNull()
    expect(actions()).toEqual(['Move the other 2 · £1,911.83'])
    await press('Move the other 2 · £1,911.83')
    expect(sent().map(({ to }) => to)).toEqual([potEnd('groceries'), potEnd('holidays')])
  })
  it('is North’s again after Undo, for all that’s due', async () => {
    open(sentAllBut(), { joint: true })
    await tick(BILLS)
    shift({ bills: 5000 })
    await press('Undo £965.58', row('£50.00 more to Bills'))
    expect(buttons('£1,015.58 to Bills')).toEqual(['Move'])
  })
  it('says who ticked it when that was the other adult', async () => {
    open(setStepTick(sentAllBut(), MONTH, KEY, PLAN.bills!, new Date(at(9, 35)), 'ben'), { joint: true })
    expect(row(BILLS)).toHaveTextContent('Made by Ben')
    expect(within(row(BILLS)).getByRole('checkbox')).toBeChecked()
  })
})

describe('money moved by hand that no move counts', () => {
  it('is listed over them, with nothing asked', () => {
    open(sentAllBut(), { joint: true, moves: [bankMove('early', 'bills', 50000, at(9, 0, 25), { label: 'other' })], today: TODAY })
    expect(screen.getByRole('heading', { name: 'Moved by hand since 24 November' })).toBeInTheDocument()
    expect(screen.getByRole('list', { name: 'Moved by hand since 24 November' })).toHaveTextContent('Into Bills25 November£500.00')
    expect(actions()).toEqual(['Move all 3 · £2,877.41'])
  })
  const own = bankMove('own', 'bills', 4000, at(9, 0, 25), { byNorth: true })
  const ALREADY = 'Tick any that are already done. If only part of one is, move the rest yourself first.'
  it('holds every Move when it was North’s own, until someone says none are done', async () => {
    const { say } = open(sentAllBut(), { joint: true, moves: [own] })
    expect(screen.getByRole('list', { name: /^Moved by hand/ })).toHaveTextContent('Into Bills, by North25 November, not counted in these moves£40.00')
    expect(screen.getByText(ALREADY)).toBeInTheDocument()
    expect([BILLS, GROCERIES, HOLIDAYS].map(buttons)).toEqual([[], [], []])
    expect(actions()).toEqual(['None are done'])
    await press('None are done')
    expect(actions()).toEqual(['Move all 3 · £2,877.41'])
    expect(api.sendMoves).not.toHaveBeenCalled()
    // Only another of North's brings it back.
    say({ moves: [own, bankMove('hand', 'bills', 700, at(9, 42), { label: 'other' })] })
    expect(actions()).toEqual(['Move all 3 · £2,877.41'])
    say({ moves: [own, { ...own, providerId: 'other', pence: 3000 }] })
    expect(actions()).toEqual(['None are done'])
  })
  it('is answered by the last tick, or for the rest once some are ticked', async () => {
    open(sentAllBut(), { joint: true, moves: [own] })
    await tick(BILLS)
    expect(actions()).toEqual(['The other 2 aren’t done'])
    expect(saved().byHandSeen).toBeUndefined()
    await tick(GROCERIES)
    await tick(HOLIDAYS)
    expect(saved().byHandSeen).toEqual({ 'payday:own': own.at })
    expect(actions()).toEqual(['Back to Home'])
  })
  it('moves nothing when North’s own shows as uncounted only once the bank is asked', async () => {
    const { whenAsked } = open(sentAllBut(), { joint: true })
    whenAsked({ moves: [own] })
    await press('Move all 3 · £2,877.41')
    expect(api.sendMoves).not.toHaveBeenCalled()
    expect(actions()).toEqual(['None are done'])
  })
})

describe('one the other adult has under way on the joint account', () => {
  it('holds this adult’s joint moves too, and says what for', () => {
    open(sentAllBut(), { joint: true, list: [transfer('t', 'bills', PLAN.bills!, 'unsure', { adultId: 'ben', reason: 'no-answer' })] })
    expect(row(BILLS)).toHaveTextContent('Made-up bank hasn’t said if this went')
    expect([BILLS, GROCERIES, HOLIDAYS].map(buttons)).toEqual([[], [], []])
    expect(row(GROCERIES)).toHaveTextContent('Waits for the £965.58 to Bills.')
    expect(actions()).toEqual(['Back to Home'])
  })
  it('isn’t held up by one in an account of their own', () => {
    const accounts = (rows: AccountRows) => ({ ...rows, accounts: [...rows.accounts, { ...rows.accounts[0]!, id: 'bens-account', joint: false, ownerAdultId: 'ben' }], pots: rows.pots.map(pot => pot.northPotId === 'ada-spend' ? { ...pot, accountId: 'bens-account' } : pot) })
    open(sentAllBut(), { joint: true, pots: [...JOINT_POTS, 'ada-spend'], patch: accounts, list: [transfer('t', 'ada-spend', 5000, 'unsure', { adultId: 'ben', from: { kind: 'account', sourceId: 'bens-account' } })] })
    expect(actions()).toEqual(['Move all 3 · £2,877.41'])
  })
  it('says so plainly when the server refuses for one it’s still checking', async () => {
    api.sendMoves.mockResolvedValue({ kind: 'refused', reason: 'already-moving' })
    open(sentAllBut(), { joint: true })
    await press('Move all 3 · £2,877.41')
    expect(line()).toBe('North is still checking an earlier move, so your press moved nothing. Press again in a few minutes.')
  })
})

describe('one left to the person', () => {
  const left = (startedAt: string) => transfer('t', 'bills', PLAN.bills!, 'left', { reason: 'bank-refused', startedAt })
  it('stays theirs this payday, and is North’s again the next', () => {
    open(sentAllBut(), { joint: true, list: [left(at(9, 0))] })
    expect(row(BILLS)).toHaveTextContent('You left this one for yourself.')
    expect(actions()).toEqual(['Move both · £1,911.83'])
    cleanup()
    open(sentAllBut(), { joint: true, list: [left(new Date(2026, 9, 30, 9).toISOString())] })
    expect(actions()).toEqual(['Move all 3 · £2,877.41'])
  })
})
