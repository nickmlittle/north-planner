// @vitest-environment jsdom
// Pay above or below a set amount once its pots are linked: the bank ticks the moves, and nobody taps.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react'
import type { AccountData, BankMove } from '../domain/accountData'
import type { BudgetDocument } from '../domain/budgetDocument'
import { confirmCame, extraSteps, liveOn, tickExtra } from '../domain/liveOn'
import { monthMoves } from '../domain/transfersRun'
import { setStepTick } from '../domain/transferTicks'
import type { Bank } from '../state/bank'
import { bankMove, linked, reading } from '../test/bank'
import { liveOnExample } from '../test/liveOnExample'
import { DoTransfers } from './DoTransfers'
import { Home } from './Home'
import { renderLinked } from './linkedBank.testkit'
import { PayCameIn } from './PayCameIn'
import { IncomeSheet } from './PlanIncome'
import { SENT_MS } from './TransferMove'

const MONTH = '2027-01', TODAY = '2026-12-23', at = (hour: number, minute: number) => new Date(2026, 11, 23, hour, minute).toISOString(), NOW = new Date(2026, 11, 23, 9, 41)
const move = (potId: string, pence: number, time = at(9, 38)): BankMove => bankMove(`${potId}${pence}`, potId, pence, time, { sourceAccountId: 'monzo-account' })
const read = (moves: BankMove[] = [], pots = ['course', 'contractor'], pence = 190000): AccountData => ({ ...linked(Object.fromEntries(pots.map(id => [id, reading(pence, at(9, 40))]))), moves })
const paid = (pence: number, document = liveOnExample()) => confirmCame(document, MONTH, 'ada', new Date(at(9, 30)), 'ada', pence)
const LOST: Partial<Bank> = { refresh: 'failed', lastGoodAt: () => at(8, 12) }

let clock = 0
beforeEach(() => { vi.spyOn(performance, 'now').mockImplementation(() => clock); localStorage.setItem('north.transferPerson', 'ada'); vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW); vi.stubGlobal('navigator', { ...window.navigator, clipboard: { writeText: vi.fn(async () => {}) } }) })
afterEach(() => { cleanup(); localStorage.clear(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks() })
const press = (name: string | RegExp) => { clock += 1000; fireEvent.click(screen.getAllByRole('button', { name })[0]!) }
const open = (document: BudgetDocument, data = read(), bank: Partial<Bank> = {}) => renderLinked(document, data, TODAY, (current, setDocument) =>
  <DoTransfers document={current} setDocument={setDocument} month={MONTH} today={TODAY} joint={false} payOf="ada" onClose={() => {}} onPayday={() => {}} onJoint={() => {}}/>, { bank })
const row = (text: string) => screen.getByText(text).closest('li')!
const buttons = (text: string) => within(row(text)).queryAllByRole('button').map(button => button.textContent)

const heading = () => screen.getByRole('heading', { level: 1 })
const count = () => document.querySelector('.funnel-top .count')!.textContent
const fact = (term: string) => screen.queryByText(term, { selector: 'dt' })?.nextElementSibling?.textContent
const onScreen = () => screen.getAllByRole('button').map(button => button.textContent)
/** Past every move still to make, to the list of them. */
const toList = () => { while (count() !== 'Your pay') press(/^(Skip|Next)/) }

describe('the moves for what came in, one to a screen', () => {
  it('go past the bank’s with Next, with nothing to tick or skip', () => {
    const page = open(paid(560000)), before = page.saved
    expect(heading()).toHaveTextContent('Send £2,500.00 to Monzo Ada')
    expect(onScreen()).toEqual(['Close', 'Back', 'Copy £2,500.00', 'Sent it', 'Skip for now'])
    expect(fact('Ticked')).toBeUndefined()
    press('Skip for now')
    expect(heading()).toHaveTextContent('Move £800.00 to Course fees')
    expect(fact('Ticked')).toBe('When Made-up bank shows it')
    expect(onScreen()).toEqual(['Close', 'Back', 'Copy £800.00', 'Next'])
    press('Next'); press('Next')
    expect(heading()).toHaveTextContent('Before your usual moves')
    expect(page.saved).toBe(before)
  })
  it('turn to made as the bank shows them, with Next and no Undo', () => {
    const page = open(paid(560000)), before = page.saved
    press('Skip for now')
    page.set({ data: read([move('course', 80000)]) })
    expect([count(), heading().textContent]).toEqual(['Your pay · 2 of 3', 'Moved 09:38 £800.00 to Course fees'])
    expect(heading()).toHaveFocus()
    expect(fact('Goal')).toBeUndefined()
    expect(onScreen()).toEqual(['Close', 'Back', 'Next'])
    expect([...document.querySelectorAll('.funnel-progress span')].map(segment => segment.className)).toEqual(['', 'is-done', ''])
    press('Next')
    page.set({ data: read([move('course', 80000), move('contractor', 170000)]) })
    expect(heading()).toHaveTextContent('Moved 09:38 £1,700.00 to Contractor savings')
    press('Next')
    expect(buttons('Send £2,500.00 to Monzo Ada')).toEqual(['Copy £2,500.00', 'Sent it'])
    expect(page.saved).toBe(before)
  })
  it('ask for the rest when only part has moved, and say nothing was copied', async () => {
    const page = open(paid(560000))
    press('Skip for now'); press('Next'); press('Copy £1,700.00')
    expect(await screen.findByText('£1,700.00 copied')).toBeInTheDocument()
    page.set({ data: read([move('contractor', 50000)]) })
    expect(heading()).toHaveTextContent('Move £1,200.00 to Contractor savings')
    expect(fact('Changed')).toBe('£500.00 moved, £1,200.00 less than planned')
    expect(screen.queryByText(/copied/)).not.toBeInTheDocument()
    expect(onScreen()).toEqual(['Close', 'Back', 'Copy £1,200.00', 'Next'])
  })
  it('say Skip to the end once the bank has made every one after', () => {
    const page = open(paid(560000))
    expect(screen.getByRole('button', { name: 'Skip for now' })).toBeInTheDocument()
    page.set({ data: read([move('course', 80000), move('contractor', 170000)]) })
    press('Skip to the end')
    expect(heading()).toHaveTextContent('Before your usual moves')
  })
  it('aren’t shown again once passed, and Back from the usual moves finds the list', () => {
    open(paid(560000), read([], ['course']))
    press('Sent it'); press('Next')
    expect(onScreen()).toEqual(['Close', 'Back', 'Copy £1,700.00', 'Sent it', 'Skip to the end', 'Undo'])
    press('Sent it')
    expect(heading()).toHaveTextContent('Before your usual moves')
    expect(buttons('Move £800.00 to Course fees')).toEqual(['Copy £800.00'])
    press('Skip to your 3 moves'); press('Back')
    expect(heading()).toHaveTextContent('Before your usual moves')
  })
  it('give no amount while the bank can’t be reached, and only pass', () => {
    const page = open(paid(275000), read(), LOST)
    expect(heading()).toHaveTextContent('Planned Move to Monzo Ada')
    expect(fact('From')).toBe('Contractor savings')
    expect(document.querySelector('.funnel-body')).not.toHaveTextContent('£')
    expect(document.body).toHaveTextContent('Can’t reach Made-up bank, last checked 08:12.')
    expect(onScreen()).toEqual(['Close', 'Back', 'Next'])
    press('Next')
    // The send back is ticked by hand, but its amount goes by what the pot held.
    expect(heading()).toHaveTextContent('Planned Send to Barclays Ada')
    expect(document.querySelector('.funnel-body')).not.toHaveTextContent('£')
    expect(onScreen()).toEqual(['Close', 'Back', 'Next'])
    // Next turns into Sent it as the bank answers, so a press meant for Next records nothing.
    page.set({ bank: { refresh: 'idle', lastGoodAt: () => at(9, 40) } })
    expect(heading()).toHaveTextContent('Send £350.00 to Barclays Ada')
    fireEvent.click(screen.getByRole('button', { name: 'Sent it' }))
    expect(page.saved.ticks).toBeUndefined()
    press('Sent it')
    expect(Object.values(page.saved.ticks![MONTH]!).map(tick => tick.amountPence)).toEqual([35000])
  })
})

describe('a tap that was meant for the screen before', () => {
  // The button says Sent for a moment, as it does outside a test, and the tick comes at the end of it.
  const animate = Element.prototype.animate
  beforeEach(() => {
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }))
    Element.prototype.animate = (() => ({})) as unknown as typeof animate
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: NOW })
  })
  afterEach(() => { Element.prototype.animate = animate })
  const tap = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
  const pass = (ms: number) => { clock += ms; act(() => { vi.advanceTimersByTime(ms) }) }

  it('records nothing when it lands on the next move’s Sent it', () => {
    const page = open(paid(560000), read([], ['course']))
    press('Skip for now'); press('Next')
    pass(200); tap('Sent it'); pass(SENT_MS)
    expect(page.saved.ticks).toBeUndefined()
    expect(heading()).toHaveTextContent('Move £1,700.00 to Contractor savings')
    press('Sent it')
    expect(screen.getByRole('button', { name: 'Moved' })).toBeInTheDocument()
    pass(SENT_MS)
    expect(Object.values(page.saved.ticks![MONTH]!).map(tick => tick.amountPence)).toEqual([170000])
  })
  it('records nothing when Next turns into Sent it as the bank comes back', () => {
    const page = open(paid(275000), read(), LOST)
    press('Next')
    page.set({ bank: { refresh: 'idle', lastGoodAt: () => at(9, 40) } })
    pass(100); tap('Sent it'); pass(SENT_MS)
    expect(page.saved.ticks).toBeUndefined()
  })
  it('records nothing when the bank goes away while the button says Sent', () => {
    const page = open(paid(275000))
    press('Next'); press('Sent it')
    page.set({ bank: LOST })
    pass(SENT_MS)
    expect(heading()).toHaveTextContent('Planned Send to Barclays Ada')
    expect(page.saved.ticks).toBeUndefined()
  })
  it('keeps the tick when Back or Skip is pressed before the button has finished', () => {
    const page = open(paid(560000))
    press('Sent it'); tap('Back'); tap('Skip for now'); pass(SENT_MS)
    expect(Object.values(page.saved.ticks![MONTH]!).map(tick => tick.amountPence)).toEqual([250000])
    expect(heading()).toHaveTextContent('Move £800.00 to Course fees')
  })
})

describe('the list after them', () => {
  it('have Copy and no Sent it, but for the send, and say who ticks them', () => {
    open(paid(560000)); toList()
    expect(buttons('Send £2,500.00 to Monzo Ada')).toEqual(['Copy £2,500.00', 'Sent it'])
    expect(buttons('Move £800.00 to Course fees')).toEqual(['Copy £800.00'])
    expect(buttons('Move £1,700.00 to Contractor savings')).toEqual(['Copy £1,700.00'])
    expect(document.body).toHaveTextContent('North ticks these when Made-up bank shows them.')
  })
  it('are ticked as the bank shows them, with nothing to undo and nothing saved', () => {
    const page = open(paid(560000)), before = page.saved
    toList()
    page.set({ data: read([move('course', 80000), move('contractor', 50000)]) })
    expect(row('Move £800.00 to Course fees')).toHaveTextContent('Moved 09:38')
    expect(buttons('Move £800.00 to Course fees')).toEqual([])
    expect(row('Move £1,200.00 more to Contractor savings')).toHaveTextContent('£500.00 moved, £1,200.00 less than planned')
    expect(buttons('Move £1,200.00 more to Contractor savings')).toEqual(['Copy £1,200.00'])
    expect(document.body).toHaveTextContent('North ticks this when Made-up bank shows it.')
    expect(page.saved).toBe(before)
  })
  it('keep Sent it for a pot that isn’t linked, and say so', () => {
    const page = open(paid(560000), read([], ['course']))
    toList()
    expect(document.body).toHaveTextContent('Contractor savings isn’t linked, so tick it yourself.')
    expect(buttons('Move £1,700.00 to Contractor savings')).toEqual(['Copy £1,700.00', 'Sent it'])
    clock += 1000; fireEvent.click(within(row('Move £1,700.00 to Contractor savings')).getByRole('button', { name: 'Sent it' }))
    expect(Object.keys(page.saved.ticks![MONTH]!)).toEqual(['ada:move:extra:rest:contractor'])
  })
  it('ask for no amount while the bank can’t be reached', () => {
    open(paid(275000), read(), LOST); toList()
    expect(document.body).toHaveTextContent('Can’t reach Made-up bank, last checked 08:12.')
    expect(screen.queryByRole('button', { name: /Copy/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Sent it' })).not.toBeInTheDocument()
    expect(screen.getByText('Move from Contractor savings')).toBeInTheDocument()
    expect(document.querySelector('.steps')).not.toHaveTextContent('£')
  })
  it('stay made when the amount is corrected, and ask for the difference back', () => {
    const page = open(paid(560000), read([move('course', 80000), move('contractor', 170000)]))
    toList(); press('Change')
    fireEvent.change(screen.getByLabelText('Amount in'), { target: { value: '2,900' } }); press('Confirm'); toList()
    expect(row('Move £1,700.00 to Contractor savings')).toHaveTextContent('Moved 09:38')
    expect(buttons('Move £1,900.00 from Contractor savings')).toEqual(['Copy £1,900.00'])
    expect(JSON.stringify(page.saved)).not.toContain('bank:')
    expect(page.saved.ticks).toBeUndefined()
  })
})

it('Payday counts only the moves that can be asked for', () => {
  const show = (bank: Partial<Bank> = {}) => renderLinked(paid(560000), read([move('course', 80000)]), TODAY, current => <PayCameIn document={current} month={MONTH} person="ada" today={TODAY} onOpen={() => {}}/>, { bank })
  show()
  expect(document.body).toHaveTextContent('2 moves to make')
  cleanup(); show(LOST)
  expect(document.body).toHaveTextContent('1 move to make')
})

describe('Home', () => {
  const home = (document: BudgetDocument, data: AccountData, bank: Partial<Bank> = {}) => renderLinked(document, data, TODAY, (current, setDocument) => <Home document={current} setDocument={setDocument} today={TODAY} onOpen={() => {}}/>, { bank })
  it('never says you’re done while a move is only held back', () => {
    let start = extraSteps(paid(560000), MONTH, 'ada', TODAY).filter(step => step.kind === 'send').reduce((next, step) => tickExtra(next, MONTH, step, NOW, 'ada'), paid(560000))
    for (const step of monthMoves(start, MONTH, 'ada', TODAY).yours) start = setStepTick(start, MONTH, step.id, step.amount, NOW, 'ada')
    home(start, read())
    expect(screen.getByRole('region', { name: 'Next' })).toHaveTextContent('Move the rest of your pay')
    cleanup(); home(start, read(), LOST)
    expect(document.body).not.toHaveTextContent('Your moves are done')
    expect(document.body).not.toHaveTextContent('Move the rest of your pay')
  })
  it('says there’s a move to explain, with no pot or amount', () => {
    home(paid(275000), read([move('contractor', -90000, at(8, 0))]))
    press(/other things to do/)
    expect(document.body).toHaveTextContent('1 move to explain')
    for (const text of ['Contractor', '£900']) expect(document.body).not.toHaveTextContent(text)
  })
})

describe('the income form', () => {
  const edit = (data: AccountData) => {
    const page = renderLinked(paid(560000), data, TODAY, (current, setDocument) => <IncomeSheet document={current} now={MONTH} onClose={() => {}} notify={() => {}} setDocument={setDocument}/>)
    fireEvent.click(screen.getByRole('button', { name: 'Edit Ada · Salary' }))
    return page
  }
  const save = () => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save income' }))
  it('has no balance to type for a linked pot', () => {
    const page = edit(read([], ['course', 'contractor', 'fun'])), checks = page.saved.card
    expect(screen.queryByLabelText('In it now')).not.toBeInTheDocument()
    fireEvent.change(screen.getAllByLabelText('Goes to')[1]!, { target: { value: 'fun' } })
    expect(screen.queryByLabelText('In it now')).not.toBeInTheDocument()
    save()
    expect(liveOn(page.saved.budget, 'ada', MONTH)!.restPotId).toBe('fun')
    expect(page.saved.card).toEqual(checks)
  })
  it('keeps this payday finished when the pot changes after its moves are made', () => {
    const data = read([move('course', 80000), move('contractor', 170000)]), page = edit(data)
    fireEvent.change(screen.getAllByLabelText('Goes to')[1]!, { target: { value: 'fun' } }); save()
    const { saved } = page
    cleanup(); open(saved, data); toList()
    expect(document.body).toHaveTextContent('Move £1,700.00 to Contractor savings')
    expect(document.body).not.toHaveTextContent('to Spending')
    expect(JSON.stringify(saved)).not.toContain('bank:')
  })
  it('saves nothing when nothing changed', () => {
    const page = edit(read([move('course', 80000)])), before = page.saved
    save()
    expect(page.saved).toEqual(before)
  })
})
