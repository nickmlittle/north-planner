// @vitest-environment jsdom
// Pay above or below a set amount once its pots are linked: the bank ticks the moves, and nobody taps.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, within } from '@testing-library/react'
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

describe('the moves for what came in', () => {
  it('have Copy and no Sent it, but for the send, and say who ticks them', () => {
    open(paid(560000))
    expect(buttons('Send £2,500.00 to Monzo Ada')).toEqual(['Copy £2,500.00', 'Sent it'])
    expect(buttons('Move £800.00 to Course fees')).toEqual(['Copy £800.00'])
    expect(buttons('Move £1,700.00 to Contractor savings')).toEqual(['Copy £1,700.00'])
    expect(document.body).toHaveTextContent('North ticks these when Made-up bank shows them.')
  })
  it('are ticked as the bank shows them, with nothing to undo and nothing saved', () => {
    const page = open(paid(560000)), before = page.saved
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
    expect(document.body).toHaveTextContent('Contractor savings isn’t linked, so tick it yourself.')
    expect(buttons('Move £1,700.00 to Contractor savings')).toEqual(['Copy £1,700.00', 'Sent it'])
    clock += 1000; fireEvent.click(within(row('Move £1,700.00 to Contractor savings')).getByRole('button', { name: 'Sent it' }))
    expect(Object.keys(page.saved.ticks![MONTH]!)).toEqual(['ada:move:extra:rest:contractor'])
  })
  it('ask for no amount while the bank can’t be reached', () => {
    open(paid(275000), read(), LOST)
    expect(document.body).toHaveTextContent('Can’t reach Made-up bank, last checked 08:12.')
    expect(screen.queryByRole('button', { name: /Copy/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Sent it' })).not.toBeInTheDocument()
    expect(screen.getByText('Move from Contractor savings')).toBeInTheDocument()
    expect(document.querySelector('.steps')).not.toHaveTextContent('£')
  })
  it('stay made when the amount is corrected, and ask for the difference back', () => {
    const page = open(paid(560000), read([move('course', 80000), move('contractor', 170000)]))
    press('Change')
    fireEvent.change(screen.getByLabelText('Amount in'), { target: { value: '2,900' } }); press('Confirm')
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
    cleanup(); open(saved, data)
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
