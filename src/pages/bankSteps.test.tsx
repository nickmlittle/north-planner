// @vitest-environment jsdom
// Payday, Do my transfers and the joint moves once the pots are linked: the bank ticks its own moves, and nobody taps.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import type { BankMove } from '../domain/accountData'
import type { BudgetDocument } from '../domain/budgetDocument'
import { monthPaydayPlans } from '../domain/monthStages'
import { paydaySteps, setStepTick } from '../domain/transferTicks'
import { bankMove } from '../test/bank'
import { baselineDocument } from '../test/baseline'
import { bankData, JOINT_POTS, paidIn, saidFor } from '../test/linkedHousehold'
import type { Bank } from '../state/bank'
import { PaydayFlow } from './PaydayFlow'
import { renderLinked } from './linkedBank.testkit'
import { TransfersFlow } from './TransfersFlow'

const TODAY = '2026-11-30', MONTH = '2026-12', at = (hour: number, minute: number, day = 30) => new Date(2026, 10, day, hour, minute).toISOString()
const NOW = new Date(2026, 10, 30, 9, 41), TICKS = 'North ticks these when Made-up bank shows them.', TICKS_ONE = 'North ticks this when Made-up bank shows it.'
const GROCERIES = 'household:move:groceries', EMERGENCY = 'household:move:emergency', OWN = 'ada:move:ada-spend'
const JOINT = ['bills', 'groceries', 'holidays', 'emergency']
const PLAN = { bills: 96558, groceries: 32547, holidays: 158636 }
const move = (potId: keyof typeof PLAN, pence = PLAN[potId], time = at(9, 38)): BankMove => bankMove(potId, potId, pence, time)
const read = (moves: BankMove[] = [], pots: string[] = JOINT_POTS) => bankData(moves, { at: at(9, 30), pots })

/** Pay is in, and every step is sent but these. */
function sentAllBut(open: string[], document = paidIn()): BudgetDocument {
  return paydaySteps(monthPaydayPlans(document, MONTH).plans).filter(step => !open.includes(step.key))
    .reduce((next, step) => setStepTick(next, MONTH, step.key, step.amountPence, new Date(at(9, 31)), step.personId === 'household' ? 'ada' : step.personId), document)
}
const JOINT_OPEN = JOINT.map(id => `household:move:${id}`)

/** A second passes before each press, so it's meant for what's on screen. */
let clock = 0
beforeEach(() => { vi.spyOn(performance, 'now').mockImplementation(() => clock); vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW); vi.stubGlobal('navigator', { ...window.navigator, clipboard: { writeText: vi.fn(async () => {}) } }) })
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.localStorage.clear() })

const row = (text: string) => screen.getByText(text).closest('li')!
const buttons = (text: string) => within(row(text)).queryAllByRole('button').map(button => button.textContent)
const press = (name: string | RegExp) => { clock += 1000; fireEvent.click(screen.getByRole('button', { name })) }

describe('Payday', () => {
  const open = (document: BudgetDocument, data = read(), bank: Partial<Bank> = {}) =>
    renderLinked(document, data, TODAY, (current, setDocument) => <PaydayFlow document={current} setDocument={setDocument} month={MONTH} onMonthChange={() => {}} today={TODAY}/>, { bank })
  const card = () => screen.getByRole('group', { name: 'From Monzo Joint' })

  it('has Copy and no Sent it on the bank’s moves, and says who ticks them', () => {
    open(sentAllBut(JOINT_OPEN))
    expect(buttons('Move £965.58 to Bills')).toEqual(['Copy £965.58'])
    expect(card()).toHaveTextContent(TICKS)
    expect(buttons('Move £1,489.23 to Emergency')).toEqual(['Copy £1,489.23', 'Sent it'])
  })

  it('ticks them as the bank shows them, with no name and nothing to undo', () => {
    const page = open(sentAllBut(JOINT_OPEN))
    page.set({ data: read([move('bills'), move('groceries', PLAN.groceries, at(9, 5, 29))]) })
    expect(row('Move £965.58 to Bills')).toHaveTextContent('Moved 09:38')
    expect(row('Move £325.47 to Groceries')).toHaveTextContent('Moved 29/11 09:05')
    expect(buttons('Move £965.58 to Bills')).toEqual([])
    expect(card()).toHaveTextContent(TICKS_ONE)
    expect(page.saved.ticks![MONTH]).not.toHaveProperty(GROCERIES)
  })

  it('leaves only the pot that isn’t linked to tick by hand, saved as your own', () => {
    const page = open(sentAllBut(JOINT_OPEN.filter(key => key !== EMERGENCY)), read([move('bills'), move('groceries')], ['bills', 'groceries', 'amex-pot']))
    expect(card()).toHaveTextContent('Holidays isn’t linked, so tick it yourself.')
    expect(card()).not.toHaveTextContent('North ticks')
    fireEvent.click(within(row('Move £1,586.36 to Holidays')).getByRole('button', { name: 'Sent it' }))
    expect(page.saved.ticks![MONTH]!['household:move:holidays']).toMatchObject({ amountPence: PLAN.holidays, by: 'ada' })
    expect(JSON.stringify(page.saved)).not.toContain('bank:')
    expect(screen.getByText('December is funded')).toBeInTheDocument()
  })

  it('says when less moved than planned, and can leave it at that', () => {
    const page = open(saidFor(GROCERIES, ['groceries'], sentAllBut(JOINT_OPEN)), read([move('groceries', 31547)]))
    const less = 'Move £10.00 more to Groceries'
    expect(row(less)).toHaveTextContent('£315.47 moved, £10.00 less than planned')
    expect(buttons(less)).toEqual(['Copy £10.00', 'Leave it at £315.47'])
    const before = page.saved
    press('Leave it at £315.47')
    expect(page.saved.ticks![MONTH]![GROCERIES]).toEqual({ amountPence: PLAN.groceries, at: NOW.toISOString(), by: 'ada' })
    expect(page.saved.card).toEqual(before.card)
    expect(row('Move £315.47 to Groceries')).toHaveTextContent('Moved 09:38, £10.00 less than planned')
    expect(card()).toHaveTextContent('£2,867.41')
    fireEvent.click(within(row('Move £315.47 to Groceries')).getByRole('button', { name: 'Undo' }))
    expect(page.saved).toEqual(before)
    expect(row(less)).toBeInTheDocument()
  })

  it('asks for what the bank hasn’t moved when the plan is raised after it was left, and can be left again', () => {
    const page = open(sentAllBut(JOINT_OPEN), read([move('groceries', 31547)]))
    press('Leave it at £315.47')
    const raised = structuredClone(page.saved)
    for (const { starts } of raised.budget.items.flatMap(item => item.spans)) if (starts.price.frequency === 'monthly' && starts.destination.kind === 'pot' && starts.destination.potId === 'groceries') { starts.price = { ...starts.price, entryAmountPence: starts.price.entryAmountPence + 2000 }; break }
    cleanup()
    const later = open(raised, read([move('groceries', 31547)])), more = 'Move £30.00 more to Groceries'
    expect(row(more)).toHaveTextContent('£315.47 moved, £30.00 less than planned')
    expect(buttons(more)).toEqual(['Copy £30.00', 'Leave it at £315.47'])
    vi.setSystemTime(new Date(2026, 10, 30, 9, 50))
    press('Leave it at £315.47')
    expect(row('Move £315.47 to Groceries')).toHaveTextContent('Moved 09:38, £30.00 less than planned')
    fireEvent.click(within(document.querySelector<HTMLElement>('.toast')!).getByRole('button', { name: 'Undo' }))
    expect(row(more)).toBeInTheDocument()
    later.set({ data: read([move('groceries', 31547), bankMove('rest', 'groceries', 3000, at(9, 55))]) })
    expect(row('Move £345.47 to Groceries')).toHaveTextContent('Moved 09:55')
    expect(buttons('Move £345.47 to Groceries')).toEqual([])
  })

  it('is done, with nothing to press, when a tick by hand was for more than the plan now asks', () => {
    const page = open(setStepTick(sentAllBut([GROCERIES]), MONTH, GROCERIES, PLAN.groceries + 1000, new Date(at(9, 31)), 'ada'))
    expect(screen.queryByRole('button', { name: /Got it/ })).not.toBeInTheDocument()
    expect(screen.getByText('December is funded')).toBeInTheDocument()
    page.set({ data: read([], ['bills']) })
    expect(screen.getByRole('button', { name: /Got it/ })).toBeInTheDocument()
  })

  it('is done when more moved than planned', () => {
    open(saidFor(GROCERIES, ['groceries'], sentAllBut(JOINT_OPEN)), read([move('groceries', 33547)]))
    expect(row('Move £335.47 to Groceries')).toHaveTextContent('Moved 09:38, £10.00 more than planned')
    expect(buttons('Move £335.47 to Groceries')).toEqual([])
  })

  it('gives only the plan’s amounts while the bank can’t be reached', () => {
    open(sentAllBut(JOINT_OPEN), read([move('bills', PLAN.bills, at(7, 5))]), { refresh: 'failed', lastGoodAt: () => at(8, 12) })
    expect(card()).toHaveTextContent('Can’t reach Made-up bank, last checked 08:12. These are the plan’s amounts.')
    expect(buttons('£325.47 to Groceries')).toEqual([])
    expect(row('£325.47 to Groceries')).toHaveClass('step--early')
    expect(row('Move £965.58 to Bills')).toHaveTextContent('Moved 07:05')
    expect(buttons('Move £1,489.23 to Emergency')).toEqual(['Copy £1,489.23', 'Sent it'])
    expect(navigator.clipboard.writeText).toHaveBeenCalledExactlyOnceWith('1489.23')
  })

  it('gives the plan’s amount, not what was left to move, while the bank can’t be reached', () => {
    open(saidFor(GROCERIES, ['groceries'], sentAllBut(JOINT_OPEN)), read([move('groceries', 31547)]), { refresh: 'failed', lastGoodAt: () => at(8, 12) })
    expect(row('£325.47 to Groceries')).toHaveTextContent('£315.47 moved, £10.00 less than planned')
    expect(screen.queryByText('£10.00 to Groceries')).not.toBeInTheDocument()
  })

  it('asks the bank as it opens', () => {
    const update = vi.fn(async () => 'good' as const)
    open(sentAllBut(JOINT_OPEN), read(), { update })
    expect(update).toHaveBeenCalledTimes(1)
  })
})

describe('Do my transfers', () => {
  const open = (document: BudgetDocument, data: ReturnType<typeof read>, { joint = false, bank = {} as Partial<Bank> } = {}) =>
    renderLinked(document, data, TODAY, (current, setDocument) => <TransfersFlow document={current} setDocument={setDocument} month={MONTH} today={TODAY} joint={joint} onClose={() => {}} onPayday={() => {}} onJoint={() => {}}/>, { bank })
  const fact = (term: string) => screen.queryByText(term, { selector: 'dt' })?.nextElementSibling?.textContent
  const linkedOwn = (moves: BankMove[] = []) => read(moves, [...JOINT_POTS, 'ada-spend'])
  const mine = () => sentAllBut([OWN, ...JOINT_OPEN])

  it('goes past the bank’s move with Next, with nothing to tick or skip', () => {
    const page = open(mine(), linkedOwn()), before = page.saved
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Move £1,135.42 to your Spending')
    expect(fact('Ticked')).toBe('When Made-up bank shows it')
    expect(screen.getAllByRole('button').map(button => button.textContent)).toEqual(['Close', 'Copy £1,135.42', 'Next', 'Back'])
    press('Next'); press('Next')
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('1 of your moves isn’t in Made-up bank yet')
    expect(screen.getByText(TICKS_ONE)).toBeInTheDocument()
    expect(page.saved).toBe(before)
    page.set({ data: linkedOwn([bankMove('own', 'ada-spend', 113542, at(9, 40))]) })
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Your moves are done')
  })

  it('leaves a move at what the bank shows', () => {
    const page = open(saidFor(OWN, ['own'], mine()), linkedOwn([bankMove('own', 'ada-spend', 112542, at(9, 38))]))
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Move £10.00 to your Spending')
    expect(fact('Changed')).toBe('£1,125.42 moved, £10.00 less than planned')
    press('Leave it at £1,125.42')
    expect(page.saved.ticks![MONTH]![OWN]).toMatchObject({ amountPence: 113542, by: 'ada' })
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Your moves are done')
  })

  it('gives no amount to copy while the bank can’t be reached', () => {
    open(mine(), linkedOwn(), { bank: { refresh: 'failed', lastGoodAt: () => at(8, 12) } })
    expect(screen.getByText('Can’t reach Made-up bank, last checked 08:12. This is the plan’s amount.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Copy/ })).not.toBeInTheDocument()
  })

  it('gives the plan’s amount, not what was left to move, while the bank can’t be reached', () => {
    const lost = { refresh: 'failed' as const, lastGoodAt: () => at(8, 12) }
    open(saidFor(OWN, ['own'], mine()), linkedOwn([bankMove('own', 'ada-spend', 112542, at(9, 38))]), { bank: lost })
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Planned £1,135.42 to your Spending')
    cleanup()
    open(saidFor(GROCERIES, ['groceries'], sentAllBut(JOINT_OPEN)), read([move('groceries', 31547)]), { joint: true, bank: lost })
    expect(row('£325.47 to Groceries')).toBeInTheDocument()
  })

  it('lists the joint moves with nothing to tick but the unlinked one', () => {
    const page = open(sentAllBut(JOINT_OPEN), read([move('bills')]), { joint: true })
    expect(screen.getByText(/into each pot\./)).toHaveTextContent(TICKS)
    expect(row('£965.58 to Bills')).toHaveTextContent('Moved 09:38')
    expect(buttons('£965.58 to Bills')).toEqual([])
    expect(buttons('£325.47 to Groceries')).toEqual(['Copy £325.47'])
    expect(buttons('£1,489.23 to Emergency')).toEqual(['Copy £1,489.23', 'Sent it'])
    expect(screen.queryByRole('button', { name: /^Sent (all|both|the)/ })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Back to Home' })).toBeInTheDocument()
    clock += 1000
    fireEvent.click(within(row('£1,489.23 to Emergency')).getByRole('button', { name: 'Sent it' }))
    page.set({ data: read([move('bills'), move('groceries'), move('holidays')]) })
    expect(screen.getByRole('heading', { level: 1, name: 'December is funded' })).toBeInTheDocument()
    expect(JSON.stringify(page.saved)).not.toContain('bank:')
  })
})

it('changes nothing in a shared household with no pot linked', () => {
  renderLinked(sentAllBut(JOINT_OPEN), read([], []), TODAY, (current, setDocument) => <PaydayFlow document={current} setDocument={setDocument} month={MONTH} onMonthChange={() => {}} today={TODAY}/>)
  expect(screen.getAllByRole('button', { name: 'Sent it' })).toHaveLength(4)
  expect(document.body).not.toHaveTextContent(/North ticks|isn’t linked/)
  expect(baselineDocument().budget.pots).toHaveLength(7)
})
