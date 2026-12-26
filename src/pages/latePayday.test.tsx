// @vitest-environment jsdom
// A payday whose moves aren't made as the month turns, with moving money on: Home still leads to it, and it still works.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, within } from '@testing-library/react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { monthPaydayPlans } from '../domain/monthStages'
import { paydaySteps, setStepTick } from '../domain/transferTicks'
import { SCOPE } from '../test/northMoves'
import { DoTransfers } from './DoTransfers'
import { Home } from './Home'
import { MONTH, NOW, paydayBudget, paydayWorld } from './paydayWorld.testkit'

const api = vi.hoisted(() => ({ sendMoves: vi.fn(), retryMove: vi.fn(), leaveMove: vi.fn(), pauseMoves: vi.fn() }))
vi.mock('../state/accountsApi', async load => ({ ...await load<object>(), ...api }))
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(NOW); window.localStorage.setItem('north.transferPerson', 'ada') })
afterEach(() => { cleanup(); vi.useRealTimers(); window.localStorage.clear() })

type World = ReturnType<typeof paydayWorld>
/** Pay is in and every send is made, with the money there. No pot move is made. */
function start(): World {
  const budget = paydayBudget()
  // The same plan in December, so North knows these moves were there on payday.
  for (const item of budget.budget.items) item.spans[0]!.from = '2026-12'
  const world = paydayWorld(budget)
  for (const name of ['sendMoves', 'retryMove', 'leaveMove'] as const) api[name].mockReset().mockImplementation(world.api[name] as never)
  world.change(document => {
    const sends = paydaySteps(monthPaydayPlans(document, MONTH).plans).filter(step => step.kind === 'fund')
    const next = sends.reduce((each, step) => setStepTick(each, MONTH, step.key, step.amountPence, NOW, step.personId), document)
    return setStepTick(next, MONTH, 'ada:fund:extra:out:monzo', 150000, NOW, 'ada')
  })
  world.server.main.monzo = 193000; world.server.main.joint = 153000
  return world
}
const onDay = (day: string) => vi.setSystemTime(new Date(`${day}T09:00:00`))
const open = (world: World, screen: (document: BudgetDocument, setDocument: ReturnType<World['device']>['setDocument']) => React.ReactNode) => {
  cleanup()
  const device = world.device(SCOPE), view = device.open(screen)
  return { ...device, at: within(view.container), text: () => view.container.textContent }
}
const home = (world: World, day: string) => { const at = open(world, (document, setDocument) => <Home document={document} setDocument={setDocument} month={day.slice(0, 7)} today={day} onOpen={() => {}}/>); return at.at.getByRole('region', { name: 'Next' }) }
const onClose = vi.fn()
const transfers = (world: World, day: string) => { onClose.mockReset(); return open(world, (document, setDocument) => <DoTransfers document={document} setDocument={setDocument} month={MONTH} today={day} joint={false} onClose={onClose} onPayday={() => {}} onJoint={() => {}}/>) }
const button = (at: ReturnType<typeof open>, part: string) => at.at.getByRole('region', { name: part }).querySelector<HTMLElement>('.payday-press .button--primary')
const look = async (world: World, at: ReturnType<typeof open>) => { void at.read(); await world.pass(1000) }

it.each(['2026-12-31', '2027-01-01', '2027-01-21'])('North makes your pots and then the joint ones, opened from Home on %s', async day => {
  const world = start()
  onDay(day)
  expect(within(home(world, day)).getByRole('button', { name: 'Do my transfers' })).toBeInTheDocument()
  const at = transfers(world, day)
  await look(world, at)
  expect(button(at, 'Your pots')).toHaveTextContent('Move all 4 · £1,930.00')
  act(() => { fireEvent.click(button(at, 'Your pots')!) }); await world.pass(12_000)
  // Yours are made and the joint ones aren't: Home has those next.
  expect(within(home(world, day)).getByRole('heading', { level: 2 })).toHaveTextContent('Joint pot moves are ready')
  const joint = transfers(world, day)
  await look(world, joint)
  act(() => { fireEvent.click(button(joint, 'Joint pots')!) }); await world.pass(20_000)
  expect(joint.text()).toContain('January is funded')
  expect(world.server.done.map(row => row.key).sort()).toEqual(['into contractor', 'into course', 'into food', 'into fun', 'into gym', 'into rent'])
  expect(onClose).not.toHaveBeenCalled()
})

it('keeps a move the bank refused before the month turned, to try again once', async () => {
  const world = start()
  onDay('2026-12-30')
  world.server.turns = ['ok', 'ok', 'refused']
  const before = transfers(world, '2026-12-30')
  await look(world, before)
  act(() => { fireEvent.click(button(before, 'Your pots')!) }); await world.pass(12_000)
  onDay('2027-01-02')
  expect(within(home(world, '2027-01-02')).getByRole('button', { name: 'Do my transfers' })).toBeInTheDocument()
  const at = transfers(world, '2027-01-02')
  await look(world, at)
  expect(button(at, 'Your pots')).toHaveTextContent('Try £400.00 again')
  act(() => { fireEvent.click(button(at, 'Your pots')!) }); await world.pass(12_000)
  expect(world.server.done.filter(row => row.key === 'into fun')).toHaveLength(1)
})

it('stays open once its last unmade moves are made, with more still to send, and has gone from Home after', async () => {
  const world = start(), day = '2027-01-10'
  const first = transfers(world, '2026-12-24')
  await look(world, first)
  act(() => { fireEvent.click(button(first, 'Your pots')!) }); await world.pass(12_000)
  world.change(document => setStepTick(document, MONTH, 'ada:fund:joint', document.ticks![MONTH]!['ada:fund:joint']!.amountPence - 1000, NOW, 'ada'))
  onDay(day)
  const at = transfers(world, day)
  await look(world, at)
  act(() => { fireEvent.click(button(at, 'Joint pots')!) }); await world.pass(20_000)
  expect(world.server.done.map(row => row.key)).toEqual(expect.arrayContaining(['into rent', 'into food']))
  expect(at.at.getByText('£10.00 more to Joint account')).toBeInTheDocument()
  expect(onClose).not.toHaveBeenCalled()
  transfers(world, day)
  expect(onClose).toHaveBeenCalledTimes(1)
})

it.each<[string, (world: World, page: { day: string }) => void]>([
  ['the next day', (_, page) => { page.day = '2027-01-11'; onDay('2027-01-11') }],
  ['once the next payday begins', world => world.change(document => ({ ...document, payDates: { '2027-02': { ada: '2027-01-10' } } }))],
])('closes %s, though it was left open', async (_, then) => {
  const world = start(), page = { day: '2027-01-10' }
  onDay(page.day); onClose.mockReset()
  // All but the joint pots are made, and a send has gone up since: making those leaves only that.
  const at = open(world, (document, setDocument) => <DoTransfers document={document} setDocument={setDocument} month={MONTH} today={page.day} joint={false} onClose={onClose} onPayday={() => {}} onJoint={() => {}}/>)
  await look(world, at)
  act(() => { fireEvent.click(button(at, 'Your pots')!) }); await world.pass(12_000)
  world.change(document => setStepTick(document, MONTH, 'ada:fund:joint', document.ticks![MONTH]!['ada:fund:joint']!.amountPence - 1000, NOW, 'ada'))
  await look(world, at)
  act(() => { fireEvent.click(button(at, 'Joint pots')!) }); await world.pass(20_000)
  expect(at.at.getByText('£10.00 more to Joint account')).toBeInTheDocument()
  then(world, page); act(() => at.redraw())
  await look(world, at)
  expect(onClose).toHaveBeenCalledTimes(1)
})

it('closes, offering nothing, on the first day of the next payday', async () => {
  const world = start()
  // Ada's February pay lands on Friday 22 January, as the 23rd is a Saturday.
  onDay('2027-01-22')
  expect(within(home(world, '2027-01-22')).queryByRole('button', { name: 'Do my transfers' })).toBeNull()
  const at = transfers(world, '2027-01-22')
  await look(world, at)
  expect(onClose).toHaveBeenCalledTimes(1)
  expect(at.text()).toBe('')
  expect(world.server.done).toEqual([])
})
