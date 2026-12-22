// @vitest-environment jsdom
// Ada has a move open, perhaps with its amount copied, when Ben changes what it should be. What the page showed is what
// was sent, so that's what Sent it records, and the plan's change is asked for after. All through the real shared editor.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { StrictMode, useState, type Dispatch, type SetStateAction } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react'
import { decodeBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { cardLoop } from '../domain/cardLoop'
import { sortTransaction } from '../domain/cardSorting'
import { monthFunded } from '../domain/householdState'
import { resolveBudget, updateBudgetAtMonth } from '../domain/monthlyBudget'
import { movesModel, tickAllMoves, tickMove } from '../domain/moves'
import { monthPaydayPlans } from '../domain/monthStages'
import { confirmPay } from '../domain/payConfirmation'
import { paydaySteps, setStepTick } from '../domain/transferTicks'
import { MovesPage, type MovesDone } from './MovesPage'
import { PaydayFlow } from './PaydayFlow'
import { renderShared } from './shared.testkit'
import { TransfersFlow } from './TransfersFlow'

const api = vi.hoisted(() => ({ getHouseholdBudgetRoute: vi.fn(), readHouseholdBudget: vi.fn(), submitHouseholdBudget: vi.fn() }))
vi.mock('../state/householdBudgetApi', async original => ({ ...await original<typeof import('../state/householdBudgetApi')>(), ...api }))

type SetDocument = Dispatch<SetStateAction<BudgetDocument>>
type Change = (document: BudgetDocument) => BudgetDocument
const MONTH = '2027-01', NOW = new Date('2026-12-24T10:00:00Z'), EARLIER = new Date('2026-12-24T09:00:00Z')
const MINE = 'ada:fund:joint', BILLS = 'household:move:bills'
const baseline = () => decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
const january = () => ['ada', 'ben'].reduce((next, id) => confirmPay(next, MONTH, id, EARLIER), { ...baseline(), payDates: { [MONTH]: { ada: '2026-12-23', ben: '2026-12-24' } } } as BudgetDocument)
const stepsOf = (document: BudgetDocument) => paydaySteps(monthPaydayPlans(document, MONTH).plans)
/** Everything ticked at the plan's amount, but these. */
const allBut = (...left: string[]): Change => document => stepsOf(document).filter(step => !left.includes(step.key)).reduce((next, step) => setStepTick(next, MONTH, step.key, step.amountPence, EARLIER, 'ben'), document)
/** Ben changes what goes to a pot: Bills, which both of them share, unless named. £200 more there is £123.08 more from Ada. */
const plan = (pence: number, potId = 'bills'): Change => document => {
  const { id } = resolveBudget(document.budget, MONTH).items.find(item => item.destination.kind === 'pot' && item.destination.potId === potId && item.funding === 'proportional')!
  return { ...document, budget: updateBudgetAtMonth(document.budget, MONTH, items => items.map(item => item.id === id ? { ...item, entryAmountPence: item.entryAmountPence + pence, amountPence: item.amountPence + pence } : item)) }
}
const without = (potId: string): Change => document => ({ ...document, budget: updateBudgetAtMonth(document.budget, MONTH, items => items.filter(item => !(item.destination.kind === 'pot' && item.destination.potId === potId))) })
const tick = (key: string, pence: number, by = 'ben', at = EARLIER): Change => document => setStepTick(document, MONTH, key, pence, at, by)
const both = (...changes: Change[]): Change => document => changes.reduce((next, change) => change(next), document)

let app: ReturnType<typeof renderShared>
let turnDay: (day: string) => void
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
/** Past the save's wait, and any guard against a double tap. */
const settle = () => wait(1100)
let today = '2026-12-24'
const transfers = (joint: boolean) => (document: BudgetDocument, setDocument: SetDocument) => <StrictMode><TransfersFlow document={document} setDocument={setDocument} month={MONTH} today={today} joint={joint} onClose={() => {}} onPayday={() => {}} onJoint={() => {}}/></StrictMode>
const payday = (document: BudgetDocument, setDocument: SetDocument) => <StrictMode><PaydayFlow document={document} setDocument={setDocument} month={MONTH} person="ada" onMonthChange={() => {}} onOpenTarget={() => {}} onEditIncome={() => {}} today={today}/></StrictMode>
async function show(document: BudgetDocument, page: Parameters<typeof renderShared>[2]) {
  app = renderShared(api, document, page)
  turnDay = day => { today = day; act(() => app.editor.current.setDocument(current => ({ ...current }))) }
  await settle()
}
const ticks = () => app.server.document.ticks?.[MONTH] ?? {}
const funded = () => monthFunded(app.server.document, MONTH)
const heading = () => screen.getByRole('heading', { level: 1 })
const fact = (term: string) => screen.queryByText(term, { selector: 'dt' })?.nextElementSibling?.textContent
const press = async (name: string | RegExp) => { fireEvent.click(screen.getByRole('button', { name })); await settle() }
const toast = () => document.querySelector<HTMLElement>('.toast')!
const undo = async () => { fireEvent.click(within(toast()).getByRole('button', { name: 'Undo' })); await settle() }
const row = (key: string) => document.querySelector<HTMLElement>(`[data-step="${key}"]`)!
const textOf = (key: string) => row(key).querySelector('.step__text')!.textContent
const inRow = (key: string, name: string | RegExp) => within(row(key)).getByRole('button', { name })
const pressRow = async (key: string, name: string) => { fireEvent.click(inRow(key, name)); await settle() }

beforeEach(() => {
  vi.resetAllMocks()
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
  today = '2026-12-24'
  localStorage.setItem('north.transferPerson', 'ada')
  vi.stubGlobal('navigator', { ...window.navigator, clipboard: { writeText: vi.fn(async () => {}) } })
})
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear() })

describe('your own move', () => {
  it('records what was shown when the plan goes up, then asks for the rest', async () => {
    await show(allBut(MINE)(january()), transfers(false))
    await press('Copy £2,215.45')
    await app.comesBack(both(plan(20000), allBut(MINE)))
    // Nothing on it has changed, so nothing waits: what was copied, what's shown and what's recorded are one amount.
    expect(heading()).toHaveAccessibleName('Send £2,215.45 to Monzo Joint')
    expect(screen.getByRole('button', { name: 'Copy £2,215.45' })).toBeInTheDocument()
    expect(screen.getByText('£2,215.45 copied')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Sent it' }))
    // It stays on this move, and the second half of a double tap doesn't send the rest.
    expect(heading()).toHaveAccessibleName('Send £123.08 to Monzo Joint')
    expect(heading()).toHaveFocus()
    fireEvent.click(screen.getByRole('button', { name: 'Sent it' }))
    await settle()
    expect(ticks()[MINE]).toMatchObject({ amountPence: 221545, by: 'ada' })
    expect(funded()).toBe(false)
    expect(fact('Changed')).toBe('£2,215.45 already sent')
    expect(toast()).toHaveTextContent('£2,215.45 sent')
    await press('Sent it')
    expect(ticks()[MINE]!.amountPence).toBe(233853)
    expect(funded()).toBe(true)
    expect(heading()).toHaveAccessibleName('January is funded')
  })

  it('records what was shown when the plan goes down, then says it was already sent', async () => {
    await show(allBut(MINE)(january()), transfers(false))
    await app.comesBack(both(plan(-5000), allBut(MINE)))
    expect(heading()).toHaveAccessibleName('Send £2,215.45 to Monzo Joint')
    await press('Sent it')
    expect(ticks()[MINE]!.amountPence).toBe(221545)
    expect(funded()).toBe(false)
    expect(heading()).toHaveAccessibleName('Already sent £2,215.45 to Monzo Joint')
    expect(fact('Changed')).toBe('£30.77 less is needed now')
    await press('Got it')
    expect(ticks()[MINE]!.amountPence).toBe(218468)
    expect(heading()).toHaveAccessibleName('January is funded')
  })

  it('holds one amount while the plan goes up, down and back, and then goes on', async () => {
    await show(january(), transfers(false))
    for (const pence of [20000, -25000, 5000]) {
      await app.comesBack(plan(pence))
      expect(heading()).toHaveAccessibleName('Send £2,215.45 to Monzo Joint')
      await wait(1000)
    }
    await press('Sent it')
    expect(ticks()[MINE]!.amountPence).toBe(221545)
    expect(heading()).toHaveAccessibleName('Send £704.75 to Monzo Joint Savings')
  })

  it('holds what was left of a move part sent before, and adds it to what went then', async () => {
    const earlier = tick(MINE, 200000, 'ada')
    await show(both(allBut(MINE), earlier)(january()), transfers(false))
    expect(heading()).toHaveAccessibleName('Send £215.45 to Monzo Joint')
    await app.comesBack(both(plan(20000), allBut(MINE), earlier))
    expect(heading()).toHaveAccessibleName('Send £215.45 to Monzo Joint')
    await press('Sent it')
    expect(ticks()[MINE]!.amountPence).toBe(221545)
    expect(heading()).toHaveAccessibleName('Send £123.08 to Monzo Joint')
    await undo()
    // The earlier send is back, and the plan says what's left of it.
    expect(ticks()[MINE]).toEqual({ amountPence: 200000, at: EARLIER.toISOString(), by: 'ada' })
    expect(heading()).toHaveAccessibleName('Send £338.53 to Monzo Joint')
  })

  it('is not at its end while a move the plan no longer needs is still open', async () => {
    // Part sent at what the plan is about to come down to.
    const earlier = tick(MINE, 218468, 'ada')
    await show(both(allBut(MINE), earlier)(january()), transfers(false))
    expect(heading()).toHaveAccessibleName('Send £30.77 to Monzo Joint')
    await app.comesBack(both(plan(-5000), allBut(MINE), earlier))
    expect(heading()).toHaveAccessibleName('Send £30.77 to Monzo Joint')
    await press('Skip for now')
    for (let move = 0; move < 4; move++) await press('Next')
    expect(heading()).toHaveAccessibleName('1 of your moves is still to send')
    cleanup()
    await show(app.server.document, transfers(false))
    expect(heading()).toHaveAccessibleName('January is funded')
  })

  it('shows the plan’s amount again after Undo, and after closing and opening it', async () => {
    await show(january(), transfers(false))
    await app.comesBack(plan(20000))
    await press('Sent it')
    await undo()
    expect(ticks()).toEqual({})
    expect(heading()).toHaveAccessibleName('Send £2,338.53 to Monzo Joint')
    await app.comesBack(plan(-20000))
    expect(heading()).toHaveAccessibleName('Send £2,338.53 to Monzo Joint')
    cleanup()
    await show(app.server.document, transfers(false))
    expect(heading()).toHaveAccessibleName('Send £2,215.45 to Monzo Joint')
  })

  it('lets go once Ben sends that move, whatever the amount', async () => {
    await show(january(), transfers(false))
    await app.comesBack(both(plan(20000), tick(MINE, 233853, 'ben', NOW)))
    expect(heading()).toHaveAccessibleName('Sent 10:00 £2,338.53 to Monzo Joint')
    await settle()
    await app.comesBack(tick(MINE, 221545, 'ben', new Date('2026-12-24T10:00:01Z')))
    expect(heading()).toHaveAccessibleName('Send £123.08 to Monzo Joint')
  })

  it('goes on when the plan drops the move, and records nothing for it', async () => {
    const key = 'ada:move:ada-spend'
    await show(allBut(key, MINE)(january()), transfers(false))
    await press('Skip for now')
    await press('Next')
    await press('Next')
    expect(heading()).toHaveAccessibleName('Move £1,135.42 to your Spending')
    // Pressed in the moment it goes.
    const button = screen.getByRole('button', { name: 'Sent it' })
    act(() => { app.editor.current.setDocument(without('ada-spend')); button.click() })
    await settle()
    expect(ticks()[key]).toBeUndefined()
    expect(toast()).toBeEmptyDOMElement()
    expect(heading()).toHaveAccessibleName('Sent 09:00 £810.74 to Nationwide Ben')
  })

  it('shows the same amount if the plan drops the move and brings it back at another', async () => {
    const key = 'ada:move:ada-spend', start = allBut(key)(january())
    await show(start, transfers(false))
    expect(heading()).toHaveAccessibleName('Move £1,135.42 to your Spending')
    await app.comesBack(without('ada-spend'))
    expect(heading()).toHaveAccessibleName('Sent 09:00 £810.74 to Nationwide Ben')
    await app.comesBack(() => plan(5000, 'ada-spend')(start))
    expect(heading()).toHaveAccessibleName('Move £1,135.42 to your Spending')
    await settle()
    await press('Sent it')
    expect(ticks()[key]!.amountPence).toBe(113542)
    expect(heading().textContent).toMatch(/^Move £\d+\.\d\d to your Spending$/)
  })

  it('shows the plan as it is after turning to a month with nothing open and back', async () => {
    const DECEMBER = '2026-12'
    const quiet = paydaySteps(monthPaydayPlans(january(), DECEMBER).plans).reduce((next, step) => setStepTick(next, DECEMBER, step.key, step.amountPence, EARLIER, 'ben'), allBut(MINE)(january()))
    let turn: (month: string) => void = () => {}
    const Months = ({ document, setDocument }: { document: BudgetDocument; setDocument: SetDocument }) => {
      const [month, setMonth] = useState(MONTH)
      turn = next => act(() => setMonth(next))
      return <PaydayFlow document={document} setDocument={setDocument} month={month} person="ada" onMonthChange={() => {}} onOpenTarget={() => {}} onEditIncome={() => {}} today={today}/>
    }
    await show(quiet, (document, setDocument) => <StrictMode><Months document={document} setDocument={setDocument}/></StrictMode>)
    expect(textOf(MINE)).toBe('Send £2,215.45 to Monzo Joint')
    turn(DECEMBER)
    expect(screen.queryByRole('button', { name: 'Sent it' })).not.toBeInTheDocument()
    await app.comesBack(plan(20000))
    turn(MONTH)
    expect(textOf(MINE)).toBe('Send £2,338.53 to Monzo Joint')
  })

  it('holds it as the month turns', async () => {
    today = '2026-12-31'
    await show(january(), transfers(false))
    await app.comesBack(plan(20000))
    turnDay('2027-01-01')
    expect(heading()).toHaveAccessibleName('Send £2,215.45 to Monzo Joint')
    await press('Sent it')
    expect(ticks()[MINE]!.amountPence).toBe(221545)
  })

  it('takes the plan’s amount for a move not shown yet', async () => {
    await show(january(), transfers(false))
    await press('Skip for now')
    await app.comesBack(plan(20000))
    // On screen now, but not one this changes. The first is held from when it was seen.
    expect(heading()).toHaveAccessibleName('Send £704.75 to Monzo Joint Savings')
    await press('Back')
    expect(heading()).toHaveAccessibleName('Send £2,215.45 to Monzo Joint')
    cleanup()
    await show(allBut('ada:fund:saving', MINE)(january()), transfers(false))
    expect(heading()).toHaveAccessibleName('Send £2,215.45 to Monzo Joint')
  })
})

describe('the joint pot moves', () => {
  it('records what a row showed when the plan goes up, then asks for the rest with an Undo', async () => {
    await show(allBut(BILLS)(january()), transfers(true))
    await app.comesBack(both(plan(20000), allBut(BILLS)))
    expect(textOf(BILLS)).toBe('£965.58 to Bills')
    expect(inRow(BILLS, 'Copy £965.58')).toBeInTheDocument()
    // Straight away: the row didn't change, so no press on it waits.
    fireEvent.click(inRow(BILLS, 'Sent it'))
    expect(textOf(BILLS)).toBe('£200.00 more to Bills')
    fireEvent.click(inRow(BILLS, 'Sent it'))
    await settle()
    expect(ticks()[BILLS]).toMatchObject({ amountPence: 96558, by: 'ada' })
    expect(funded()).toBe(false)
    expect(heading()).toHaveAccessibleName('Joint pot moves')
    expect(row(BILLS)).toHaveTextContent('Changed, £965.58 already moved')
    expect(inRow(BILLS, 'Sent it')).toHaveFocus()
    // The row asks again, so it has no Undo of its own.
    await undo()
    expect(ticks()[BILLS]).toBeUndefined()
    expect(textOf(BILLS)).toBe('£1,165.58 to Bills')
    await pressRow(BILLS, 'Sent it')
    expect(ticks()[BILLS]!.amountPence).toBe(116558)
    expect(heading()).toHaveAccessibleName('January is funded')
  })

  it('records what a row showed when the plan goes down, then says it was already moved', async () => {
    await show(allBut(BILLS)(january()), transfers(true))
    await app.comesBack(both(plan(-5000), allBut(BILLS)))
    await pressRow(BILLS, 'Sent it')
    expect(ticks()[BILLS]!.amountPence).toBe(96558)
    expect(funded()).toBe(false)
    expect(textOf(BILLS)).toBe('Already moved £965.58 to Bills')
    await pressRow(BILLS, 'Got it')
    expect(ticks()[BILLS]!.amountPence).toBe(91558)
    expect(heading()).toHaveAccessibleName('January is funded')
  })

  it('Sent all records what every row showed', async () => {
    const joint = ['bills', 'groceries', 'holidays', 'emergency'].map(id => `household:move:${id}`)
    await show(allBut(...joint)(january()), transfers(true))
    await app.comesBack(both(plan(20000), allBut(...joint)))
    await press('Sent all 4')
    expect(joint.map(key => ticks()[key]!.amountPence)).toEqual([96558, 32547, 158636, 148923])
    expect(toast()).toHaveTextContent('4 moves sent')
    expect(funded()).toBe(false)
    expect(heading()).toHaveAccessibleName('Joint pot moves')
    expect(textOf(BILLS)).toBe('£200.00 more to Bills')
    expect(screen.getByRole('button', { name: 'Sent the last one' })).toBeInTheDocument()
    await undo()
    expect(joint.map(key => ticks()[key])).toEqual([undefined, undefined, undefined, undefined])
  })

  it('lets go of a row Ben makes, and holds the others', async () => {
    const joint = [BILLS, 'household:move:groceries']
    await show(allBut(...joint)(january()), transfers(true))
    await app.comesBack(both(plan(20000), tick(joint[1]!, 32547, 'ben', NOW)))
    expect(row(joint[1]!)).toHaveTextContent('Made by Ben')
    expect(textOf(BILLS)).toBe('£965.58 to Bills')
  })

  it('does not end while a row the plan no longer needs is still open', async () => {
    const earlier = tick(BILLS, 91558)
    await show(both(allBut(BILLS), earlier)(january()), transfers(true))
    expect(textOf(BILLS)).toBe('£50.00 more to Bills')
    await app.comesBack(both(plan(-5000), allBut(BILLS), earlier))
    expect(heading()).toHaveAccessibleName('Joint pot moves')
    await pressRow(BILLS, 'Sent it')
    expect(ticks()[BILLS]!.amountPence).toBe(96558)
    expect(textOf(BILLS)).toBe('Already moved £965.58 to Bills')
  })

  it('takes a row out with its move, and records nothing for it', async () => {
    const joint = [BILLS, 'household:move:groceries']
    await show(allBut(...joint)(january()), transfers(true))
    const button = inRow(joint[1]!, 'Sent it')
    act(() => { app.editor.current.setDocument(without('groceries')); button.click() })
    await settle()
    expect(row(joint[1]!)).toBeNull()
    expect(ticks()[joint[1]!]).toBeUndefined()
  })
})

describe('Payday', () => {
  it('records what a row showed when the plan goes up, then asks for the rest', async () => {
    await show(allBut(MINE)(january()), payday)
    expect(window.navigator.clipboard.writeText).toHaveBeenCalledWith('2215.45')
    await app.comesBack(both(plan(20000), allBut(MINE)))
    expect(textOf(MINE)).toBe('Send £2,215.45 to Monzo Joint')
    expect(inRow(MINE, 'Copy £2,215.45')).toBeInTheDocument()
    fireEvent.click(inRow(MINE, 'Sent it'))
    expect(textOf(MINE)).toBe('Send £123.08 more to Monzo Joint')
    // The second half of a double tap isn't a second send.
    fireEvent.click(inRow(MINE, 'Sent it'))
    await settle()
    expect(ticks()[MINE]).toMatchObject({ amountPence: 221545, by: 'ada' })
    expect(funded()).toBe(false)
    expect(screen.queryByText('January is funded')).not.toBeInTheDocument()
    await undo()
    expect(ticks()[MINE]).toBeUndefined()
    expect(textOf(MINE)).toBe('Send £2,338.53 to Monzo Joint')
    await pressRow(MINE, 'Sent it')
    expect(screen.getByText('January is funded')).toBeInTheDocument()
  })

  it('records what a row showed when the plan goes down, then says it was already sent', async () => {
    await show(allBut(MINE, BILLS)(january()), payday)
    await app.comesBack(both(plan(-5000), allBut(MINE, BILLS)))
    expect(screen.getByRole('group', { name: 'From Monzo Joint' })).toHaveTextContent('Ready once your £2,215.45 is sent')
    expect(textOf(BILLS)).toBe('Move £965.58 to Bills')
    await pressRow(MINE, 'Sent it')
    expect(ticks()[MINE]!.amountPence).toBe(221545)
    expect(textOf(MINE)).toBe('Already sent £2,215.45 to Monzo Joint')
    await pressRow(MINE, 'Got it')
    expect(ticks()[MINE]!.amountPence).toBe(218468)
    await pressRow(BILLS, 'Sent it')
    expect(ticks()[BILLS]!.amountPence).toBe(96558)
    expect(funded()).toBe(false)
  })

  it('is not funded while a row the plan no longer needs is still open', async () => {
    const earlier = tick(MINE, 218468, 'ada')
    await show(both(allBut(MINE), earlier)(january()), payday)
    expect(textOf(MINE)).toBe('Send £30.77 more to Monzo Joint')
    await app.comesBack(both(plan(-5000), allBut(MINE), earlier))
    expect(screen.queryByText('January is funded')).not.toBeInTheDocument()
    await pressRow(MINE, 'Sent it')
    expect(ticks()[MINE]!.amountPence).toBe(221545)
    expect(textOf(MINE)).toBe('Already sent £2,215.45 to Monzo Joint')
  })

  it('takes a row out with its move, and records nothing for it', async () => {
    const key = 'ada:move:ada-spend'
    await show(allBut(key, MINE)(january()), payday)
    const button = inRow(key, 'Sent it')
    act(() => { app.editor.current.setDocument(without('ada-spend')); button.click() })
    await settle()
    expect(ticks()[key]).toBeUndefined()
    expect(toast()).toBeEmptyDOMElement()
  })
})

describe('what Payday copies', () => {
  const HOLIDAYS = 'household:move:holidays', GROCERIES = 'household:move:groceries'
  const clip = () => vi.mocked(window.navigator.clipboard.writeText).mock.calls.flat().at(-1)
  const said = () => [...document.querySelectorAll('.visually-hidden[role="status"]')].map(each => each.textContent).join('')
  const isCopied = (key: string) => /Copied/.test(row(key).textContent!)
  const pressCopy = async (key: string) => { await act(async () => { fireEvent.click(inRow(key, /^Copy/)) }) }

  it('never says Copied beside an amount that wasn’t, after Sent it or its Undo', async () => {
    await show(allBut(MINE)(january()), payday)
    expect(clip()).toBe('2215.45')
    expect(isCopied(MINE)).toBe(true)
    await app.comesBack(plan(20000))
    expect(isCopied(MINE)).toBe(true)
    await pressRow(MINE, 'Sent it')
    expect(textOf(MINE)).toBe('Send £123.08 more to Monzo Joint')
    expect(clip()).toBe('2215.45')
    expect(isCopied(MINE)).toBe(false)
    expect(said()).toBe('£2,215.45 copied')
    await undo()
    expect(textOf(MINE)).toBe('Send £2,338.53 to Monzo Joint')
    expect(clip()).toBe('2215.45')
    expect(isCopied(MINE)).toBe(false)
    await pressCopy(MINE)
    expect(clip()).toBe('2338.53')
    expect(isCopied(MINE)).toBe(true)
  })

  it('leaves the clipboard alone when Ben makes the move that was copied', async () => {
    await show(allBut(BILLS, GROCERIES, HOLIDAYS)(january()), payday)
    expect(clip()).toBe('965.58')
    await app.comesBack(tick(BILLS, 96558))
    await settle()
    expect(clip()).toBe('965.58')
    await pressCopy(HOLIDAYS)
    await settle()
    expect(clip()).toBe('1586.36')
    expect(isCopied(HOLIDAYS)).toBe(true)
    expect(isCopied(GROCERIES)).toBe(false)
    // Ada's own Sent it does copy the next.
    await pressRow(GROCERIES, 'Sent it')
    expect(clip()).toBe('1586.36')
    expect(isCopied(HOLIDAYS)).toBe(true)
  })

  it('copies nothing when Ben gives it something to copy, only as it opens', async () => {
    await show(allBut()(january()), payday)
    expect(clip()).toBeUndefined()
    await app.comesBack(plan(20000))
    await settle()
    expect(row(MINE)).toHaveTextContent('Send £123.08 more')
    expect(clip()).toBeUndefined()
  })

  it('says Copied for the last one pressed, whichever the browser answers first', async () => {
    const answers: (() => void)[] = []
    vi.mocked(window.navigator.clipboard.writeText).mockImplementation(() => new Promise(resolve => { answers.push(resolve) }))
    await show(allBut(BILLS, HOLIDAYS)(january()), payday)
    await pressCopy(HOLIDAYS)
    expect(clip()).toBe('1586.36')
    await act(async () => { answers[1]!() })
    await act(async () => { answers[0]!() })
    expect(isCopied(HOLIDAYS)).toBe(true)
    expect(isCopied(BILLS)).toBe(false)
  })

  it('doesn’t say the next amount was copied when it couldn’t be', async () => {
    await show(allBut(BILLS, HOLIDAYS)(january()), payday)
    vi.mocked(window.navigator.clipboard.writeText).mockRejectedValue(new Error('denied'))
    await pressRow(BILLS, 'Sent it')
    expect(toast()).toHaveTextContent('Move to Bills ticked')
    expect(toast()).not.toHaveTextContent('copied')
    expect(isCopied(HOLIDAYS)).toBe(false)
  })
})

describe('the card’s moves', () => {
  const DAY = '2026-12-09', AT = new Date(2026, 11, 9, 9, 41)
  const onDone = vi.fn<(done: MovesDone) => void>()
  const moves = (document: BudgetDocument, setDocument: SetDocument) => <StrictMode><MovesPage document={document} setDocument={setDocument} onDone={onDone} today={DAY}/></StrictMode>
  const start = baseline()
  const groceries = movesModel(start, DAY).accounts[0]!.rows[0]!, shop = groceries.items[0]!.transaction
  /** Not sorted yet, until Ben sorts it. */
  const later = start.card!.transactions.find(row => !row.sort && !row.waiting && row.kind === 'purchase')!
  const extra = `£${(later.amountPence / 100).toFixed(2)}`
  const sortTo = (id: string, pence: number, potId: string): Change => document => sortTransaction(document, id, [{ amountPence: pence, destination: { kind: 'pot', potId } }], AT)
  const benSorts = sortTo(later.id, later.amountPence, 'groceries')
  const line = (text: string) => screen.getByText(text).closest('li')!
  const texts = () => [...document.querySelectorAll('.step__text')].map(each => each.textContent)
  const sent = (text: string) => within(line(text)).getByRole('button', { name: 'Sent it' })
  /** Each move since: who made it, then every transaction's id and pence. */
  const recorded = () => app.server.document.card!.moves!.slice(start.card!.moves!.length).map(move => ({ by: move.by, rows: move.transactions.flatMap(each => each.lines.map(part => ({ id: each.transactionId, pence: part.amountPence }))) }))
  const left = () => cardLoop(app.server.document, DAY)!.toMovePence
  beforeEach(() => { onDone.mockReset(); vi.setSystemTime(AT) })

  it('records the rows that were shown, and what Ben sorted since stays to move', async () => {
    await show(start, moves)
    await app.comesBack(benSorts)
    expect(texts()).toEqual(['£62.40 from Groceries', '£19.99 from Bills', '£58.20 from Spending'])
    expect(screen.getByText('Move £140.59 into the Amex pot')).toBeInTheDocument()
    fireEvent.click(sent('£62.40 from Groceries'))
    // The second half of a double tap isn't a second move.
    fireEvent.click(sent(`${extra} from Groceries`))
    await settle()
    expect(recorded()).toEqual([{ by: 'ada', rows: [{ id: shop.id, pence: 6240 }] }])
    expect(left()).toBe(14059 - 6240 + later.amountPence)
    fireEvent.click(sent(`${extra} from Groceries`))
    await settle()
    expect(recorded()[1]).toEqual({ by: 'ada', rows: [{ id: later.id, pence: later.amountPence }] })
  })

  it('finishes with the rows that were shown, says what they came to, and undoes only those', async () => {
    await show(start, moves)
    await app.comesBack(benSorts)
    await press('Sent all 3')
    expect(recorded()).toHaveLength(1)
    expect(recorded()[0]!.rows.map(each => each.id)).not.toContain(later.id)
    expect(left()).toBe(later.amountPence)
    const done = onDone.mock.calls[0]![0]
    expect(done.text).toBe('Moved £140.59')
    act(() => app.editor.current.setDocument(done.undo!))
    await settle()
    expect(recorded()).toEqual([])
    expect(left()).toBe(14059 + later.amountPence)
  })

  it('records a row Ben has sorted elsewhere since as it was shown, so what went is put right', async () => {
    await show(start, moves)
    await app.comesBack(sortTo(shop.id, 6240, 'bills'))
    expect(texts()).toEqual(['£62.40 from Groceries', '£19.99 from Bills', '£58.20 from Spending'])
    fireEvent.click(sent('£62.40 from Groceries'))
    await settle()
    expect(recorded()).toEqual([{ by: 'ada', rows: [{ id: shop.id, pence: 6240 }] }])
    cleanup()
    await show(app.server.document, moves)
    expect(texts()).toEqual(['£82.39 from Bills', '£58.20 from Spending', '£62.40 back to Groceries'])
  })

  it('lets go of a row Ben moves, and never records it twice', async () => {
    await show(start, moves)
    await app.comesBack(document => tickMove(benSorts(document), groceries.key, 'ben', AT, DAY))
    expect(line(`£${((6240 + later.amountPence) / 100).toFixed(2)} from Groceries`)).toHaveTextContent('Made by Ben')
    expect(sent('£19.99 from Bills')).toBeInTheDocument()
    cleanup()
    // In the same moment as the press, on the row and on the button for all of them.
    for (const name of ['Sent it', 'Sent all 3']) {
      await show(start, moves)
      const button = screen.getAllByRole('button', { name })[0]!
      act(() => { app.editor.current.setDocument(document => tickMove(document, groceries.key, 'ben', AT, DAY)); button.click() })
      await settle()
      expect(recorded().flatMap(each => each.rows).filter(each => each.id === shop.id)).toHaveLength(1)
      cleanup()
    }
  })

  it('has nothing left once Ben moves everything', async () => {
    await show(start, moves)
    await app.comesBack(document => tickAllMoves(document, 'ben', AT, DAY).document)
    expect(screen.getByText('Nothing to move')).toBeInTheDocument()
  })

  it('lets go of a row whose transaction has gone', async () => {
    await show(start, moves)
    await app.comesBack(document => ({ ...document, card: { ...document.card!, transactions: document.card!.transactions.filter(each => each.id !== shop.id) } }))
    expect(texts()).toEqual(['£19.99 from Bills', '£58.20 from Spending'])
  })

  it('says Copied only beside the amount that was', async () => {
    const clip = () => vi.mocked(window.navigator.clipboard.writeText).mock.calls.flat().at(-1)
    await show(start, moves)
    await act(async () => { fireEvent.click(within(line('£62.40 from Groceries')).getByRole('button', { name: /^Copy/ })) })
    await app.comesBack(benSorts)
    expect(line('£62.40 from Groceries')).toHaveTextContent('Copied')
    fireEvent.click(sent('£62.40 from Groceries'))
    await settle()
    expect(clip()).toBe('62.40')
    expect(line(`${extra} from Groceries`)).not.toHaveTextContent('Copied')
  })

  it('has a transaction in the row that holds it, and nowhere else until that’s sent', async () => {
    await show(start, moves)
    await app.comesBack(sortTo(shop.id, 6240, 'holidays'))
    expect(texts()).toEqual(['£62.40 from Groceries', '£19.99 from Bills', '£58.20 from Spending'])
    expect(screen.getByText('Move £140.59 into the Amex pot')).toBeInTheDocument()
    await press('Sent all 3')
    expect(recorded().flatMap(each => each.rows).filter(each => each.id === shop.id)).toEqual([{ id: shop.id, pence: 6240 }])
    expect(onDone.mock.calls[0]![0].text).toBe('Moved £140.59')
    cleanup()
    await show(app.server.document, moves)
    expect(texts()).toEqual(['£62.40 from Holidays', '£62.40 back to Groceries'])
  })

  it('keeps both parts of a split, and leaves out only what Ben changes of it', async () => {
    const split = (...parts: [number, string][]): Change => document => sortTransaction(document, shop.id, parts.map(([amountPence, potId]) => ({ amountPence, destination: { kind: 'pot' as const, potId } })), AT)
    await show(split([4000, 'groceries'], [2240, 'holidays'])(start), moves)
    const both = texts()
    expect(both).toEqual(expect.arrayContaining(['£40.00 from Groceries', '£22.40 from Holidays']))
    // Ben moves one part and takes it back: it's still the same split, so both are to move.
    await app.comesBack(document => tickMove(document, 'pot:holidays', 'ben', AT, DAY))
    await app.comesBack(document => ({ ...document, card: { ...document.card!, moves: start.card!.moves! } }))
    expect(texts()).toEqual(both)
    await app.comesBack(split([4000, 'groceries'], [2240, 'emergency']))
    expect(texts()).toEqual(both)
    await press(/^Sent all/)
    expect(recorded().flatMap(each => each.rows).filter(each => each.id === shop.id).map(each => each.pence)).toEqual([4000, 2240])
  })

  it('shows it all when it’s opened again', async () => {
    await show(start, moves)
    await app.comesBack(benSorts)
    cleanup()
    await show(app.server.document, moves)
    expect(texts()[0]).toBe(`£${((6240 + later.amountPence) / 100).toFixed(2)} from Groceries`)
  })
})
