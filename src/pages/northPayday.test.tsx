// @vitest-environment jsdom
// The joint pot moves, once North can make them: what's offered, when, and what is never offered twice.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react'
import type { BankMove } from '../domain/accountData'
import { nameMoves } from '../domain/bankMoveNames'
import { keepBankRecords } from '../domain/bankRecords'
import type { BudgetDocument } from '../domain/budgetDocument'
import type { BudgetItem } from '../domain/monthlyBudget'
import { confirmCame } from '../domain/liveOn'
import { setPayDate } from '../domain/payConfirmation'
import { monthPaydayPlans } from '../domain/monthStages'
import type { MoveEnd, Transfer, Transfers } from '../domain/northMoves'
import { paydaySteps, setStepTick } from '../domain/transferTicks'
import type { AccountRows, MoveToMake } from '../state/accountsApi'
import type { Bank } from '../state/bank'
import { ASK_MS } from '../state/useMoveList'
import { bankMove, without } from '../test/bank'
import { bankData, JOINT_POTS, paidIn, withSpare } from '../test/linkedHousehold'
import { liveOnExample } from '../test/liveOnExample'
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
/** One the server says it made, which the bank shows as `id`. */
const made = (id: string, potId: string, pence: number, startedAt: string, more: Partial<Transfer> = {}) => transfer(id, potId, pence, 'done', { startedAt, bankMoves: [{ sourceAccountId: 'account', providerId: id }], ...more })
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

const heading = () => screen.getByRole('heading', { level: 1 }).textContent
const OWN = { pots: ['ada-spend'], owner: 'ada' }, SPENDING = '£1,135.42 to Spending', TO_BILLS = 'Move £965.58 to Bills'

describe('with nothing for North to do', () => {
  const plain = (document_: BudgetDocument, options: Options) => { open(document_, options); const html = document.body.innerHTML.replace(/_r_\w+_/g, 'id'); expect(html).toMatch(/Joint pot moves|Your moves|Payday for/); cleanup(); return html }
  const off = (rows: AccountRows) => ({ ...rows, transfers: undefined })
  const PAGES: [string, Options][] = [['the joint moves', { joint: true }], ['your own', OWN], ['the Payday page', { page: 'payday' }]]
  it.each(PAGES)('%s are as they were with moving money off', (_, options) => {
    const before = plain(sentAllBut(), { ...options, patch: off })
    expect(plain(sentAllBut(), { ...options, more: { onAdultIds: [] } })).toBe(before)
    expect(plain(sentAllBut(), { ...options, patch: rows => ({ ...rows, stopped: { at: at(9, 0) } }) })).toBe(before)
  })
  it.each(PAGES)('%s are as they were with no pot linked', (_, options) => {
    expect(plain(sentAllBut(), { ...options, pots: [] })).toBe(plain(sentAllBut(), { ...options, pots: [], patch: off }))
  })
  it('your own stay one to a screen, with moving money off or no pot of yours linked', () => {
    for (const options of [{ ...OWN, more: { onAdultIds: [] } }, { pots: JOINT_POTS }] as Options[]) {
      open(sentAllBut(), options)
      expect([count(), heading()]).toEqual(['Your moves · 4 of 5', expect.stringContaining('£1,135.42')])
      expect(document.querySelector('.funnel-moves')).toBeNull()
      cleanup()
    }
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

describe('one North made after payday’s own days', () => {
  // Pay landed by 30 November at the latest, so any amount by hand has stopped counting.
  const LATE = { joint: true, today: '2026-12-04', readAt: at(9, 40, 34) } as Options, late = (id: string, pence: number, minute = 41, more: Partial<BankMove> = {}) => bankMove(id, 'bills', pence, at(9, minute, 34), { byNorth: true, ...more })
  beforeEach(() => { vi.setSystemTime(new Date(2026, 11, 4, 9, 45)) })
  it('still counts when the plan then asks for more, and only the rest is due', async () => {
    open(sentAllBut(), { ...LATE, moves: [late('own', 96558)] })
    expect(row(BILLS)).toHaveTextContent('Moved 09:41')
    shift({ bills: 500 })
    expect(screen.queryByText(/not counted/)).toBeNull()
    expect(row('£5.00 more to Bills')).toHaveTextContent('£965.58 moved, £5.00 less than planned')
    await press('Move', row('£5.00 more to Bills'))
    expect(sent()).toMatchObject([{ pence: 500 }])
  })
  it('counts its top-up as well, and still does if the plan goes back', () => {
    open(sentAllBut(), { ...LATE, moves: [late('own', 96558), late('more', 500, 43)] })
    expect(row('£970.58 to Bills')).toHaveTextContent('£5.00 more than planned')
    shift({ bills: 500 })
    expect(row('£970.58 to Bills')).toHaveTextContent('Moved 09:43')
    expect(row('£970.58 to Bills')).not.toHaveTextContent('planned')
    expect(screen.queryByText(/not counted/)).toBeNull()
    expect(actions()).toEqual(['Move the other 2 · £1,911.83'])
  })
  it('asks for nothing more when the plan then asks for less', () => {
    open(sentAllBut(), { ...LATE, moves: [late('own', 96558)] })
    shift({ bills: -500 })
    expect(row('£965.58 to Bills')).toHaveTextContent('£5.00 more than planned')
    expect(actions()).toEqual(['Move the other 2 · £1,911.83'])
  })
  it('counts for the rest of what a person moved, in time or late, and beside the whole amount', () => {
    const hand = (pence: number, day: number) => bankMove('hand', 'bills', pence, at(9, 30, day))
    const { say } = open(sentAllBut(), { ...LATE, moves: [hand(90000, 30), late('own', 6558)] })
    expect(row(BILLS)).toHaveTextContent('Moved')
    // Late, the exact rest by hand counts once North’s own has.
    say({ moves: [hand(90000, 34), late('own', 6558)] })
    expect(row(BILLS)).toHaveTextContent('Moved')
    expect(actions()).toEqual(['Move the other 2 · £1,911.83'])
    // All of it by hand on top of some of North’s: neither is offered again.
    say({ moves: [late('own', 500, 20), hand(96558, 34)] })
    expect(row('£970.58 to Bills')).toHaveTextContent('£5.00 more than planned')
    expect(actions()).toEqual(['Move the other 2 · £1,911.83'])
  })
  it('is counted once beside a tick on the same move, and North offers no more until that’s undone', async () => {
    const { say } = open(sentAllBut(), LATE)
    await tick(BILLS)
    say({ moves: [late('own', 96558)] })
    expect(row(BILLS)).not.toHaveTextContent('planned')
    expect(actions()).toEqual(['Move the other 2 · £1,911.83'])
    shift({ bills: 500 })
    expect(buttons('£5.00 more to Bills')).toEqual(['Copy £5.00', 'Leave it at £965.58', 'Undo £965.58'])
    await press('Undo £965.58')
    // The bank's record alone now: the same £965.58, and only the rest to make.
    expect(row('£5.00 more to Bills')).toHaveTextContent('£965.58 moved')
    await press('Move', row('£5.00 more to Bills'))
    expect(sent()).toMatchObject([{ pence: 500 }])
  })
  it('isn’t offered again once its pot is no longer linked, and is kept as it was', () => {
    const saved_ = sentAllBut(), data = bankData([late('own', 96558)], { at: at(9, 45, 34), pots: JOINT_POTS, pence: 400000 }), left = without(data, ['bills'])
    const kept = keepBankRecords(saved_, data, left, 'ada', new Date(at(9, 45, 34)))!
    expect(kept.ticks![MONTH]![KEY]).toMatchObject({ amountPence: 96558 })
    open(kept, { ...LATE, pots: ['groceries', 'holidays'] })
    expect(buttons(BILLS)).not.toContain('Move')
    expect(actions()).toEqual(['Move both · £1,911.83'])
    cleanup()
    // Linked again, the bank's move and what was kept of it are one.
    open(kept, { ...LATE, moves: [late('own', 96558)] })
    expect(row(BILLS)).not.toHaveTextContent('planned')
    expect(actions()).toEqual(['Move the other 2 · £1,911.83'])
  })
  it('counts for the payday whose days it was made in', () => {
    const next = ['ada', 'ben'].reduce((document_, id) => setPayDate(document_, '2027-01', id, '2026-12-28'), sentAllBut())
    const nameOf = (day: number) => nameMoves(next, bankData([late('own', 96558, 41, { at: at(9, 41, day) })], { at: at(9, 45, 60), pots: JOINT_POTS })).map(({ planned }) => planned && 'month' in planned ? planned.month : undefined)
    expect([20, 54, 55].map(nameOf)).toEqual([['2026-11'], ['2026-12'], ['2027-01']])
  })
})

describe('a payday from over a week ago', () => {
  // Its pay landed on 30 November at the latest, so with nothing of North's to see to it's behind us by 8 December.
  const OLD = { joint: true, today: '2026-12-08', readAt: at(9, 40, 38) } as Options, startedAt = at(9, 40, 34)
  beforeEach(() => { vi.setSystemTime(new Date(2026, 11, 8, 9, 45)) })
  const isOpen = (saved_: BudgetDocument, options: Options) => { onClose.mockClear(); open(saved_, options); const is = !onClose.mock.calls.length; cleanup(); return is }
  it('is closed when North has nothing to see to, whatever is still to make', () => {
    for (const more of [{}, { moves: [move('bills')] }, { list: [made('bills', 'bills', PLAN.bills!, startedAt)], moves: [move('bills', PLAN.bills, { at: startedAt })] }, { list: [transfer('t', 'bills', PLAN.bills!, 'left', { startedAt })] }, { list: [transfer('t', 'bills', PLAN.bills!, 'failed', { startedAt, reason: 'bank-refused' })], moves: [move('bills')] }]) expect(isOpen(sentAllBut(), { ...OLD, ...more })).toBe(false)
  })
  it.each(['moving', 'confirming', 'unsure', 'failed'] as const)('stays while one of North’s is %s, for your own moves too', state => {
    const list = [transfer('t', 'bills', PLAN.bills!, state, { startedAt })]
    expect(isOpen(sentAllBut(), { ...OLD, list })).toBe(true)
    expect(isOpen(sentAllBut(), { ...OLD, joint: false, list })).toBe(true)
    // Not with moving money off, nor for one of Amex's, or of a payday before this one.
    for (const more of [{ list, more: { onAdultIds: [] } }, { list, patch: (rows: AccountRows) => ({ ...rows, stopped: { at: at(9, 0) } }) }, { list: list.map(row => ({ ...row, process: 'amex' as const })) }, { list: list.map(row => ({ ...row, startedAt: at(9, 0, 10) })) }]) expect(isOpen(sentAllBut(), { ...OLD, ...more })).toBe(false)
  })
  it('stays until the question about North’s own money is answered', async () => {
    const options = { ...OLD, pots: [...JOINT_POTS, 'spare'], list: [made('own', 'spare', 4000, startedAt)] }
    expect(isOpen(withSpare(sentAllBut()), { ...options, more: { onAdultIds: [] } })).toBe(false)
    open(withSpare(sentAllBut()), options)
    expect(actions()).toEqual(['None are done'])
    await press('None are done')
    // The screen in front of them stays as it is, and won't open again.
    expect(actions()).toEqual(['Move all 3 · £2,877.41'])
    const answered = saved(); cleanup()
    expect(answered).not.toHaveProperty('openPayday')
    expect(isOpen(answered, options)).toBe(false)
  })
  it('goes once the next payday’s days begin', () => {
    const next = ['ada', 'ben'].reduce((document_, id) => setPayDate(document_, '2027-01', id, '2026-12-11'), sentAllBut()), list = [transfer('t', 'bills', PLAN.bills!, 'unsure', { startedAt })]
    expect(isOpen(next, { ...OLD, list })).toBe(false)
  })
})

describe('one the bank can’t be asked about now', () => {
  const old = { lastGoodAt: () => new Date(2026, 10, 30, 7).toISOString() }
  it.each([['the joint moves', { joint: true }, BILLS], ['your own', OWN, SPENDING]] as [string, Options, string][])('isn’t offered or given to copy, on %s', (_, options, text) => {
    open(sentAllBut(), { ...options, bank: old })
    expect(buttons(text)).toEqual([])
    expect(actions().join()).not.toMatch(/Move/)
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

describe('the keyboard', () => {
  const box = (text: string) => within(row(text)).getByRole('checkbox')
  it.each([['the joint moves', { joint: true }, BILLS], ['your own', OWN, SPENDING]] as [string, Options, string][])('stays on a row’s box as it’s ticked and unticked, never on the button that moves money, on %s', async (_, options, text) => {
    open(sentAllBut(), options)
    act(() => box(text).focus())
    await tick(text)
    expect(box(text)).toBeChecked()
    expect(document.activeElement).toBe(box(text))
    await tick(text)
    expect(box(text)).not.toBeChecked()
    expect(document.activeElement).toBe(box(text))
  })
  it.each([['the joint moves', { joint: true }, BILLS, 'Undo £965.58', 'Leave it at £965.58', 'bills'], ['your own', OWN, SPENDING, 'Undo £1,135.42', 'Leave it at £1,135.42', 'ada-spend']] as [string, Options, string, string, string, string][])('goes to the box of one undone or left, on %s', async (_, options, text, undo, leave, potId) => {
    for (const name of [undo, leave]) {
      open(sentAllBut(), options)
      await tick(text)
      shift({ [potId]: 500 })
      act(() => screen.getByRole('button', { name }).focus())
      await press(name)
      expect(document.activeElement).toHaveAttribute('type', 'checkbox')
      cleanup()
    }
  })
})

describe('money moved by hand that no move counts', () => {
  it('is listed over them, with nothing asked', () => {
    open(sentAllBut(), { joint: true, moves: [bankMove('early', 'bills', 50000, at(9, 0, 25), { label: 'other' })], today: TODAY })
    expect(screen.getByRole('heading', { name: 'Moved by hand since 24 November' })).toBeInTheDocument()
    expect(screen.getByRole('list', { name: 'Moved by hand since 24 November' })).toHaveTextContent('Into Bills25 November£500.00')
    expect(actions()).toEqual(['Move all 3 · £2,877.41'])
  })
  it.each([['Move all 3 · £2,877.41', 'for them all'], ['Move', 'for one']])('moves nothing on a press (%s) when more shows once the bank is asked, and lists it first', async name => {
    // Too late for any amount to count, so what's due is the same.
    const late = (id: string) => bankMove(id, 'groceries', 20000, at(9, 41, 34)), options = { joint: true, today: '2026-12-04', readAt: at(9, 40, 34) }
    vi.setSystemTime(new Date(2026, 11, 4, 9, 45))
    const { whenAsked } = open(sentAllBut(), options), pressIt = () => press(name, name === 'Move' ? row(GROCERIES) : undefined)
    whenAsked({ moves: [late('hand')] })
    await pressIt()
    expect(api.sendMoves).not.toHaveBeenCalled()
    expect(line()).toBe('This list has changed, so your press moved nothing. Here’s what’s left.')
    expect(screen.getByRole('list', { name: /^Moved by hand/ })).toHaveTextContent('Into Groceries4 December£200.00')
    // Now it's been seen, the same press goes.
    await pressIt()
    expect(api.sendMoves).toHaveBeenCalledTimes(1)
  })
  // North made it for a step that has since gone, so its pot has none.
  const own = made('own', 'spare', 4000, at(9, 0, 25)), SPARE = { joint: true, pots: [...JOINT_POTS, 'spare'] }, spare = () => withSpare(sentAllBut())
  const ALREADY = 'Tick any that are already done. If only part of one is, move the rest yourself first.'
  it('holds every Move when it was North’s own, until someone says none are done', async () => {
    const { say } = open(spare(), { ...SPARE, list: [own] })
    expect(screen.getByRole('list', { name: 'Moved since 24 November' })).toHaveTextContent('Out of Monzo Joint, into Spare, by North25 November£40.00')
    expect(screen.getByText(ALREADY)).toBeInTheDocument()
    expect([BILLS, GROCERIES, HOLIDAYS].map(buttons)).toEqual([[], [], []])
    expect(actions()).toEqual(['None are done'])
    await press('None are done')
    expect(actions()).toEqual(['Move all 3 · £2,877.41'])
    expect(api.sendMoves).not.toHaveBeenCalled()
    // Only another of North's brings it back.
    say({ list: [own], moves: [bankMove('hand', 'bills', 700, at(9, 42), { label: 'other' })] })
    expect(actions()).toEqual(['Move all 3 · £2,877.41'])
    say({ list: [own, made('other', 'spare', 3000, at(9, 0, 26))] })
    expect(actions()).toEqual(['None are done'])
  })
  it('is answered by the last tick, or for the rest once some are ticked', async () => {
    open(spare(), { ...SPARE, list: [own] })
    await tick(BILLS)
    expect(actions()).toEqual(['The other 2 aren’t done'])
    expect(saved().byHandSeen).toBeUndefined()
    await tick(GROCERIES)
    await tick(HOLIDAYS)
    expect(saved().byHandSeen).toEqual({ 'payday:own': own.startedAt })
    expect(actions()).toEqual(['Back to Home'])
  })
  it('moves nothing when North’s own shows as uncounted only once the bank is asked', async () => {
    const { whenAsked } = open(spare(), SPARE)
    whenAsked({ list: [own] })
    await press('Move all 3 · £2,877.41')
    expect(api.sendMoves).not.toHaveBeenCalled()
    expect(actions()).toEqual(['None are done'])
  })
})

describe('one North made for a step that now uses another pot', () => {
  it('holds every Move until someone answers, as the new pot asks for it all', async () => {
    open(sentAllBut(), { joint: true, moves: [move('bills')], list: [made('bills', 'bills', PLAN.bills!, at(9, 41))] })
    act(() => change(document => { editEveryMonth(document.budget, items => items.map(item => item.destination.kind === 'pot' && item.destination.potId === 'bills' ? { ...item, destination: { kind: 'pot', potId: 'groceries' } } : item)); return { ...document } }))
    expect(screen.getByRole('list', { name: /^Moved since/ })).toHaveTextContent('Out of Monzo Joint, into Bills, by North30 November£965.58')
    expect(buttons('£1,291.05 to Groceries')).toEqual([])
    expect(actions()).toEqual(['None are done'])
  })
})

describe('one North made that stops showing on this payday', () => {
  const early = at(10, 0, 20), whenIn = (when: string, document_ = sentAllBut()): BudgetDocument => ({ ...document_, payConfirmations: { [MONTH]: { ada: { at: when }, ben: { at: when } } } })
  const early_ = (potId: string, pence: number) => ({ moves: [move(potId, pence, { at: early })], list: [made(potId, potId, pence, early)] })
  // Said to be in a week early, and again later: the first day moves past what North had made, which then counts for the payday before.
  it.each([['the joint moves', { joint: true, ...early_('bills', 96558) }, BILLS, 'Out of Monzo Joint, into Bills, by North20 November£965.58', 'None are done'], ['your own', { ...OWN, ...early_('ada-spend', 113542) }, SPENDING, 'Out of Starling Ada, into Spending, by North20 November£1,135.42', 'It isn’t done']] as [string, Options, string, string, string][])('is asked about once pay is said to be in again, on %s', async (_, options, text, said, answer) => {
    open(whenIn(early), options)
    expect(document.body).toHaveTextContent('Moved')
    expect(screen.queryByRole('list', { name: /^Moved/ })).toBeNull()
    cleanup()
    open(whenIn(at(9, 0, 29)), options)
    expect(screen.getByRole('list', { name: 'Moved since 20 November' })).toHaveTextContent(said)
    expect(buttons(text)).toEqual([])
    expect(actions()[0]).toBe(answer)
    // Said to be done, it isn't offered, and the answer lasts.
    await tick(text)
    if (options.joint) await press('The other 2 aren’t done')
    const answered = saved(); cleanup()
    open(answered, options)
    expect(actions().join()).not.toMatch(/done$/)
    expect(answered.byHandSeen).toEqual({ [`payday:${options.list![0]!.id}`]: early })
    expect(document.body).not.toHaveTextContent('965.58Move')
  })
  it('is still asked about once its pot isn’t linked, by the name the bank has for it', async () => {
    const toGroceries = (document_: BudgetDocument) => { editEveryMonth(document_.budget, items => items.map(item => item.destination.kind === 'pot' && item.destination.potId === 'bills' ? { ...item, destination: { kind: 'pot', potId: 'groceries' } } : item)); return document_ }
    const unlinked = { patch: (rows: AccountRows) => ({ ...rows, pots: [...rows.pots, { ...rows.pots[0]!, id: 'source-bills', name: 'House bills', northPotId: undefined }] }) }
    open(toGroceries(sentAllBut()), { joint: true, pots: ['groceries', 'holidays'], list: [made('bills', 'bills', PLAN.bills!, at(9, 41))], ...unlinked })
    expect(screen.getByRole('list', { name: /^Moved since/ })).toHaveTextContent('Out of Monzo Joint, into House bills, by North30 November£965.58')
    expect(actions()).toEqual(['None are done'])
    await press('None are done')
    expect(actions()).toEqual(['Move both · £2,877.41'])
  })
  it('holds the rest while one that failed can still turn up, though its step uses another pot', () => {
    const failed = (canLeave: boolean) => ({ joint: true, list: [transfer('t', 'spare', 4000, 'failed', { reason: 'no-answer', canLeave })], pots: [...JOINT_POTS, 'spare'] })
    open(withSpare(sentAllBut()), failed(false))
    expect(screen.getByText('£40.00 to Spare')).toBeInTheDocument()
    expect([BILLS, GROCERIES, HOLIDAYS].map(buttons)).toEqual([[], [], []])
    expect(actions()).toEqual(['Back to Home'])
    cleanup()
    open(withSpare(sentAllBut()), failed(true))
    expect(actions()).toEqual(['Move all 3 · £2,877.41'])
  })
  it('can be tried again while it can still turn up, and North asks the bank about it by itself', async () => {
    vi.useRealTimers(); vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] }); vi.setSystemTime(NOW)
    const { update } = open(sentAllBut(), { joint: true, list: [transfer('t', 'bills', PLAN.bills!, 'failed', { reason: 'no-answer', canLeave: false })] })
    expect(actions()).toEqual(['Try £965.58 again'])
    expect([GROCERIES, HOLIDAYS].map(buttons)).toEqual([[], []])
    update.mockClear()
    await act(async () => { await vi.advanceTimersByTimeAsync(ASK_MS) })
    expect(update).toHaveBeenCalledTimes(1)
  })
  it('means nothing is offered while the server’s list can’t be read', () => {
    for (const patch of [(rows: AccountRows) => ({ ...rows, transfers: undefined }), (rows: AccountRows) => ({ ...rows, transfers: { ...rows.transfers!, kept: true as const } })]) {
      open(sentAllBut(), { joint: true, patch })
      expect([...document.querySelectorAll('button')].map(button => button.textContent).filter(name => /^Move/.test(name!))).toEqual([])
      cleanup()
    }
  })
  it('is asked about once when it was the last payday’s, made late', async () => {
    const late = made('late', 'holidays', 5000, at(9, 0, 15))
    open(sentAllBut(), { joint: true, list: [late, made('older', 'holidays', 6000, at(9, 0, 9))] })
    expect(within(screen.getByRole('list', { name: 'Moved since 15 November' })).getAllByRole('listitem')).toHaveLength(1)
    await press('None are done')
    expect(actions()).toEqual(['Move all 3 · £2,877.41'])
    const answered = saved(); cleanup()
    open(answered, { joint: true, list: [late] })
    expect(actions()).toEqual(['Move all 3 · £2,877.41'])
  })
})

describe('one under way on the joint account', () => {
  const NONE = [[], [], []], offered = () => [BILLS, GROCERIES, HOLIDAYS].map(text => screen.queryByText(text) ? buttons(text) : [])
  const REST = 'Move the other 2 · £1,911.83', CHECKING = 'North is still checking an earlier move, so your press moved nothing. Press again in a few minutes.'
  /** Bills, pressed for by one of them and not over with. */
  const out = (state: Transfer['state'], adultId = 'ben', more: Partial<Transfer> = {}) => transfer('t', 'bills', PLAN.bills!, state, { adultId, ...state === 'unsure' ? { reason: 'no-answer' as const } : {}, ...more })
  const STATES = ['moving', 'confirming', 'unsure'] as const
  const BOTH = STATES.flatMap(state => [[state, 'ada', 'ben'], [state, 'ben', 'ada'], [state, 'ada', 'ada'], [state, 'ben', 'ben']] as const)
  const scopeOf = (adultId: string) => adultId === 'ben' ? BEN : SCOPE
  it.each(BOTH)('holds every joint move while it’s %s, for %s when %s pressed', (state, viewer, by) => {
    open(sentAllBut(), { joint: true, as: scopeOf(viewer), list: [out(state, by)] })
    expect(offered()).toEqual(NONE)
    expect(actions().filter(name => /^(Move |Move$|Try|Finish)/.test(name!))).toEqual([])
    expect([...document.querySelectorAll('.funnel-moves button')].map(each => each.textContent).filter(name => /^Copy/.test(name!))).toEqual([])
  })
  it('says what the others wait for', () => {
    open(sentAllBut(), { joint: true, list: [out('unsure')] })
    expect(row(BILLS)).toHaveTextContent('Made-up bank hasn’t said if this went')
    expect(row(GROCERIES)).toHaveTextContent('Waits for the £965.58 to Bills.')
    expect(actions()).toEqual(['Back to Home'])
  })
  it.each(BOTH)('sends nothing from a page read before, once it’s %s, for %s when %s pressed on another device', async (state, viewer, by) => {
    for (const name of ['one', 'all'] as const) {
      const { whenAsked } = open(sentAllBut(), { joint: true, as: scopeOf(viewer) })
      whenAsked({ list: [out(state, by)] })
      // A joint pot the server itself wouldn't hold.
      await (name === 'one' ? press('Move', row(GROCERIES)) : press('Move all 3 · £2,877.41'))
      expect(api.sendMoves).not.toHaveBeenCalled()
      expect(offered()).toEqual(NONE)
      cleanup()
    }
  })
  it('says who moved one while the page was open, once the server has refused', async () => {
    api.sendMoves.mockResolvedValue({ kind: 'refused', reason: 'changed' })
    const { whenRead } = open(sentAllBut(), { joint: true })
    whenRead({ list: [out('confirming')] })
    await press('Move', row(GROCERIES))
    expect(api.sendMoves).toHaveBeenCalledOnce()
    expect(offered()).toEqual(NONE)
    expect(document.body.textContent).toMatch(/Ben moved one while this was open, so your press moved nothing\./)
  })
  it.each([['one it names', { id: 'named' }], ['one it can’t name', {}]])('says so when the server refuses for %s that’s already moving, and doesn’t send it again', async (_, more) => {
    open(sentAllBut(), { joint: true })
    api.sendMoves.mockImplementation(async (_scope, _process, _from, moves: MoveToMake[]) => ({ kind: 'refused', reason: 'already-moving', ...'id' in more ? { id: moves[0]!.id } : {} }))
    await press('Move all 3 · £2,877.41')
    expect(line()).toBe('id' in more ? 'One of these is already on its way, so your press moved nothing. Here’s what’s left.' : CHECKING)
    expect(api.sendMoves).toHaveBeenCalledOnce()
    expect(api.retryMove).not.toHaveBeenCalled()
  })
  it('holds them whatever its pot is now: unlinked, or with no move of its own left', () => {
    for (const list of [[out('unsure', 'ben', { to: potEnd('emergency') })], [out('unsure', 'ben', { to: potEnd('no-longer-linked') })]]) {
      open(sentAllBut(), { joint: true, list })
      expect(offered()).toEqual(NONE)
      expect(actions()).toEqual(['Back to Home'])
      cleanup()
    }
    open(sentAllBut(), { joint: true, pots: ['groceries', 'holidays'], list: [out('unsure')] })
    expect(actions()).toEqual(['Sent both'])
    expect(row(GROCERIES)).toHaveTextContent('Waits for the £965.58 to a pot.')
    expect([GROCERIES, HOLIDAYS].map(buttons)).toEqual([[], []])
  })
  it('holds them when it’s a pot someone has since ticked', () => {
    open(setStepTick(sentAllBut(), MONTH, KEY, PLAN.bills!, new Date(at(9, 35)), 'ada'), { joint: true, list: [out('unsure')] })
    expect([GROCERIES, HOLIDAYS].map(buttons)).toEqual([[], []])
    expect(actions()).toEqual(['Back to Home'])
  })
  it('lets the rest go once it’s done or left, and never that one again', () => {
    const { say } = open(sentAllBut(), { joint: true, list: [out('unsure')] })
    say({ list: [out('done', 'ben', { bankMoves: [{ sourceAccountId: 'account', providerId: 'bills' }] })], moves: [move('bills')] })
    expect(row(BILLS)).toHaveTextContent('Moved by Ben 09:41')
    expect(actions()).toEqual([REST])
    say({ list: [out('left')], moves: [] })
    expect(row(BILLS)).toHaveTextContent('This one was left to move in Made-up bank.')
    expect(actions()).toEqual(['Move both · £1,911.83'])
  })
  /** Each with their own account and one pot in it, beside the joint one. */
  const apart = (rows: AccountRows): AccountRows => {
    const own = (id: string, ownerAdultId: string) => ({ ...rows.accounts[0]!, id, joint: false, ownerAdultId }), of: Record<string, string> = { 'ada-spend': 'ada-account', 'ben-spend': 'ben-account' }
    return { ...rows, accounts: [...rows.accounts, own('ada-account', 'ada'), own('ben-account', 'ben')], pots: rows.pots.map(pot => of[pot.northPotId!] ? { ...pot, accountId: of[pot.northPotId!]! } : pot) }
  }
  const THREE = { pots: [...JOINT_POTS, 'ada-spend', 'ben-spend'], patch: apart }
  it('isn’t one in an account of their own, and doesn’t hold those', () => {
    const own = (adultId: string) => transfer('t', `${adultId}-spend`, 5000, 'unsure', { adultId, from: { kind: 'account', sourceId: `${adultId}-account` } })
    for (const adultId of ['ada', 'ben']) {
      open(sentAllBut(), { ...THREE, joint: true, list: [own(adultId)] })
      expect(actions()).toEqual(['Move all 3 · £2,877.41'])
      cleanup()
    }
    for (const list of [[own('ben')], [out('unsure')], [out('moving', 'ada')]]) {
      open(sentAllBut(), { ...THREE, list })
      expect(actions()).toEqual(['Move £1,135.42', 'Skip for now'])
      expect(screen.queryByText(BILLS)).toBeNull()
      cleanup()
    }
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

describe('your own pot moves', () => {
  it('come after your sends, as one list North can move', async () => {
    open(sentAllBut(), OWN)
    expect([heading(), count()]).toEqual(['Move £1,135.42 into your pot', 'Your moves · 4 of 5 done'])
    expect(screen.getByText('From Starling Ada. North can move this for you.')).toBeInTheDocument()
    expect(actions()).toEqual(['Move £1,135.42', 'Skip for now'])
    expect(screen.queryByRole('button', { name: /Copy|Sent it/ })).toBeNull()
    await press('Move £1,135.42')
    expect(sent()).toMatchObject([{ from: MAIN, to: potEnd('ada-spend'), pence: 113542 }])
  })
  it('wait for the send that pays for them, yours or someone else’s', async () => {
    open(sentAllBut(['ada:fund:ada']), OWN)
    expect(heading()).toMatch(/^Send £698.72 to/)
    // One already sent comes between.
    await press('Skip for now')
    await press('Next')
    expect(screen.getByText('Ready once your £698.72 reaches Starling Ada.')).toBeInTheDocument()
    expect(buttons(SPENDING)).toEqual([])
    expect(actions()).toEqual(['Skip for now'])
    cleanup()
    open(sentAllBut(['ben:fund:ada']), OWN)
    expect(screen.getByText('Ready once Ben’s £436.70 reaches Starling Ada.')).toBeInTheDocument()
    expect(buttons(SPENDING)).toEqual([])
  })
  it('go on to the end, made or skipped', async () => {
    open(sentAllBut(), OWN)
    await press('Skip for now')
    expect(heading()).toBe('1 of your moves is still to make')
    cleanup()
    const { say } = open(sentAllBut(), OWN)
    say({ moves: [move('ada-spend', 113542)] })
    expect(heading()).toBe('£1,135.42 moved into your pot')
    expect(row(SPENDING)).toHaveTextContent('Moved 09:41')
    expect(actions()).toEqual(['Next'])
    await press('Next')
    expect(heading()).toBe('Your moves are done')
  })
  it('are ticked when already done, and not offered again until that’s undone', async () => {
    open(sentAllBut(), OWN)
    await tick(SPENDING)
    expect(saved().ticks![MONTH]!['ada:move:ada-spend']).toMatchObject({ amountPence: 113542, by: 'ada', onLinked: true })
    expect(actions()).toEqual(['Next'])
    shift({ 'ada-spend': 2500 })
    expect(row('£25.00 more to Spending')).toHaveTextContent('£1,135.42 was ticked as done, so the rest is yours to move.')
    expect(actions().join()).not.toMatch(/Move/)
    await press('Undo £1,135.42')
    expect(actions()).toEqual(['Move £1,160.42', 'Skip for now'])
  })
  it('follow the plan while they’re open, so a press moves what’s due now', async () => {
    open(sentAllBut(), OWN)
    shift({ 'ada-spend': 2500 })
    expect(actions()).toEqual(['Move £1,160.42', 'Skip for now'])
    await press('Move £1,160.42')
    expect(sent()).toMatchObject([{ pence: 116042 }])
  })
  it('are answered for by the last tick', async () => {
    const own = made('own', 'spare', 4000, at(9, 0, 25))
    open(withSpare(sentAllBut(), 'ada'), { ...OWN, pots: ['ada-spend', 'spare'], list: [own] })
    await tick(SPENDING)
    expect(saved().byHandSeen).toEqual({ 'payday:own': own.startedAt })
    expect(actions()).toEqual(['Next'])
  })
  it('can be left at what has moved, and North doesn’t offer the rest', async () => {
    open(sentAllBut(), { ...OWN, moves: [bankMove('part', 'ada-spend', 100000, at(9, 35))] })
    expect(actions()).toEqual(['Move £135.42', 'Skip for now'])
    await press('Leave it at £1,000.00')
    expect(saved().ticks![MONTH]!['ada:move:ada-spend']).toMatchObject({ onLinked: true })
    expect(actions()).toEqual(['Next'])
    expect(api.sendMoves).not.toHaveBeenCalled()
  })
  it('hold for North’s own money that no move counts, from two weeks before this payday, until someone answers', async () => {
    const own = made('own', 'spare', 4000, at(9, 0, 10)), older = made('older', 'spare', 3000, at(9, 0, 9))
    open(withSpare(sentAllBut(), 'ada'), { ...OWN, pots: ['ada-spend', 'spare'], list: [older, own] })
    expect(screen.getByRole('list', { name: /^Moved since/ })).toHaveTextContent('Out of Starling Ada, into Spare, by North10 November£40.00')
    expect(buttons(SPENDING)).toEqual([])
    expect(actions()).toEqual(['It isn’t done', 'Skip for now'])
    await press('It isn’t done')
    expect(actions()).toEqual(['Move £1,135.42', 'Skip for now'])
    expect(saved().byHandSeen).toEqual({ 'payday:own': own.startedAt })
  })
  it('are held while one is under way, and one left last payday is North’s again', () => {
    const one = (state: Transfer['state'], more: Partial<Transfer> = {}) => transfer('t', 'ada-spend', 113542, state, more)
    open(sentAllBut(), { ...OWN, list: [one('unsure', { reason: 'no-answer' })] })
    expect(row(SPENDING)).toHaveTextContent('so don’t move it yourself yet')
    expect(actions()).toEqual(['Skip for now'])
    cleanup()
    open(sentAllBut(), { ...OWN, list: [one('left', { reason: 'bank-refused', startedAt: new Date(2026, 9, 30, 9).toISOString() })] })
    expect(actions()).toEqual(['Move £1,135.42', 'Skip for now'])
  })
  it('say so plainly when the server refuses', async () => {
    api.sendMoves.mockResolvedValue({ kind: 'refused', reason: 'already-moving' })
    open(sentAllBut(), OWN)
    await press('Move £1,135.42')
    expect(line()).toBe('North is still checking an earlier move, so your press moved nothing. Press again in a few minutes.')
  })
})

describe('the Payday page', () => {
  const page = { page: 'payday' as const }
  it('offers no Move, and nothing to copy for one North has under way', () => {
    for (const state of ['moving', 'confirming', 'unsure'] as const) {
      open(sentAllBut(), { ...page, list: [transfer('t', 'bills', PLAN.bills!, state, { adultId: 'ben' })] })
      expect(buttons(TO_BILLS)).toEqual([])
      expect(buttons('Move £325.47 to Groceries')).toEqual(['Copy £325.47'])
      expect(screen.queryByRole('button', { name: /^Move/ })).toBeNull()
      expect(navigator.clipboard.writeText).not.toHaveBeenCalledWith('965.58')
      cleanup()
    }
  })
  it('copies the next that isn’t under way, as it opens and after each is ticked', async () => {
    open(setStepTick(sentAllBut(), MONTH, 'ada:move:ada-spend', 113542, new Date(at(9, 35)), 'ada'), { ...page, list: [transfer('t', 'bills', PLAN.bills!, 'moving', { adultId: 'ben' })] })
    await act(async () => { await Promise.resolve() })
    expect(navigator.clipboard.writeText).toHaveBeenCalledExactlyOnceWith('325.47')
  })
  it('gives Copy back for one that didn’t move, and not for one that may have', () => {
    const failed = (more: Partial<Transfer>) => transfer('t', 'bills', PLAN.bills!, 'failed', more)
    open(sentAllBut(), { ...page, list: [failed({ reason: 'bank-refused', canLeave: true })] })
    expect(buttons(TO_BILLS)).toEqual(['Copy £965.58'])
    cleanup()
    open(sentAllBut(), { ...page, list: [failed({ canLeave: false, canRetry: false })] })
    expect(row(TO_BILLS)).toHaveTextContent('North can’t tell yet if this went, so don’t move it yourself.')
    expect(buttons(TO_BILLS)).toEqual([])
  })
  it('leaves one at what moved so that North won’t add to it, and as before with nobody’s turned on', async () => {
    const mark = async (more: Partial<Transfers>) => { open(sentAllBut(), { ...page, more, moves: [bankMove('part', 'bills', 90000, at(9, 35))] }); await press('Leave it at £900.00'); const made = saved().ticks![MONTH]![KEY]!; cleanup(); return made }
    expect(await mark({})).toMatchObject({ amountPence: PLAN.bills, onLinked: true })
    expect((await mark({ onAdultIds: [] })).onLinked).toBeUndefined()
  })
})

describe('contractor pay', () => {
  const JAN = { month: '2027-01', today: '2026-12-23', owner: 'ada', pots: ['course', 'contractor'], pence: 190000, readAt: new Date(2026, 11, 23, 9, 40).toISOString() }
  const paid = (pence: number) => confirmCame(liveOnExample(), JAN.month, 'ada', new Date(2026, 11, 23, 9, 30), 'ada', pence)
  beforeEach(() => vi.setSystemTime(new Date(2026, 11, 23, 9, 41)))
  it.each([['more than the set amount', 560000], ['less', 250000]])('stays by hand for %s, screen by screen as before, and is never in a Move', async (_, pence) => {
    const walk = async (options: Options) => {
      open(paid(pence), { ...JAN, ...options })
      const seen: string[] = []
      for (let turn = 0; turn < 12; turn += 1) {
        seen.push(document.body.innerHTML.replace(/_r_\w+_/g, 'id'))
        expect(screen.queryByRole('button', { name: /^Move/ })).toBeNull()
        const next = [...document.querySelectorAll('button')].find(button => /^(Sent it|Moved it|Done|Next|Skip)/.test(button.textContent!))
        if (!next) break
        clock += 1000
        await act(async () => { fireEvent.click(next) })
      }
      cleanup()
      return seen
    }
    const before = await walk({ patch: rows => ({ ...rows, transfers: undefined }) })
    expect(before.length).toBeGreaterThan(2)
    expect(before.join()).toMatch(/Contractor savings/)
    expect(await walk({})).toEqual(before)
    expect(api.sendMoves).not.toHaveBeenCalled()
  })
})
