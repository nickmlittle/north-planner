// @vitest-environment jsdom
import { StrictMode, useState } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { BudgetDocument } from '../domain/budgetDocument'
import { extraSteps } from '../domain/liveOn'
import { confirmPay } from '../domain/payConfirmation'
import { potBalance } from '../domain/potBalances'
import { LIVE_ON_RULE, liveOnExample } from '../test/liveOnExample'
import { DoTransfers } from './DoTransfers'
import { Home } from './Home'
import { PayCameIn } from './PayCameIn'

const MONTH = '2027-01', TODAY = '2026-12-23', NOW = new Date(2026, 11, 23, 9, 41)
let saved: BudgetDocument, clock = 0
const onClose = vi.fn(), onOpen = vi.fn()
function open(document: BudgetDocument, { payOf = null as string | null, month = MONTH, today = TODAY } = {}) {
  function Harness() {
    const [value, setValue] = useState(document)
    saved = value
    return <DoTransfers document={value} setDocument={setValue} month={month} today={today} joint={false} payOf={payOf} onClose={onClose} onPayday={vi.fn()} onJoint={vi.fn()}/>
  }
  return render(<StrictMode><Harness/></StrictMode>)
}
const paid = (document: BudgetDocument, pence?: number) => confirmPay(document, MONTH, 'ada', NOW, 'ada', pence)
const heading = () => screen.getByRole('heading', { level: 1 }).textContent
const press = (name: string | RegExp, index = 0) => { clock += 1000; fireEvent.click(screen.getAllByRole('button', { name })[index]!) }
const type = (value: string) => fireEvent.change(screen.getByLabelText('Amount in'), { target: { value } })
const confirm = (value: string) => { type(value); press('Confirm') }
const moves = () => within(screen.getByRole('list', { name: /Moves for your pay/ })).getAllByRole('listitem').map(row => row.querySelector('.step__text')!.textContent)
const segments = () => [...document.querySelectorAll('.funnel-progress span')].length
const amounts = () => Object.entries(saved.ticks?.[MONTH] ?? {}).map(([key, tick]) => [key, tick.amountPence])

beforeEach(() => {
  clock = 0
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
  localStorage.setItem('north.transferPerson', 'ada')
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  vi.stubGlobal('navigator', { ...window.navigator, clipboard: { writeText: vi.fn(async () => {}) } })
})
afterEach(() => { cleanup(); localStorage.clear(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.clearAllMocks() })

it('asks how much came in, without a progress bar, and says where it goes as it’s typed', () => {
  open(liveOnExample())
  expect(heading()).toBe('How much came in?')
  expect(segments()).toBe(0)
  expect(screen.getByText('You live on £3,100.00')).toBeInTheDocument()
  type('5,600')
  expect(screen.getByText('£800.00').parentElement).toHaveTextContent('£800.00 to Course fees2 more paydays after this')
  expect(screen.getByText('£1,700.00').parentElement).toHaveTextContent('£1,700.00 to Contractor savings')
  expect(screen.getByText(/^Then your 3 moves, £\d/)).toBeInTheDocument()
  expect(document.body).not.toHaveTextContent('£2,500.00')
  type('2,750')
  expect(screen.getByText('£350.00').parentElement).toHaveTextContent('£350.00 from Contractor savingsMakes your pay up to £3,100.00')
  expect(screen.getByText('Nothing to Course fees this payday')).toBeInTheDocument()
  type('1000')
  expect(screen.getByText('£200.00').parentElement).toHaveTextContent('Contractor savings holds £1,900.00, so you’d still be £200.00 short')
})

it('gives one send and a move for each pot, then goes on to the usual moves', () => {
  open(liveOnExample())
  confirm('5600')
  expect(saved.payConfirmations![MONTH]!.ada).toMatchObject({ amountPence: 560000, by: 'ada' })
  expect(heading()).toBe('Before your usual moves')
  expect(moves()).toEqual(['Send £2,500.00 to Monzo Ada', 'Move £800.00 to Course fees', 'Move £1,700.00 to Contractor savings'])
  expect(segments()).toBe(3)
  expect(screen.queryByText(/Then your/)).not.toBeInTheDocument()
  press('Sent it'); press('Sent it'); press('Sent it')
  expect(amounts()).toEqual([['ada:fund:extra:out:monzo', 250000], ['ada:move:extra:goal:course', 80000], ['ada:move:extra:rest:contractor', 170000]])
  expect(heading()).toBe('Now your usual moves')
  expect(screen.getByRole('button', { name: 'All 3 moves made' })).toHaveAttribute('aria-expanded', 'false')
  press('Do your 3 moves')
  expect(heading()).toMatch(/^Send £/)
  press('Back')
  expect(heading()).toBe('Now your usual moves')
})

it('skips the step for exactly the set amount, and Back can still change it', () => {
  open(liveOnExample())
  confirm('3,100.00')
  expect(heading()).toMatch(/^Send £/)
  expect(saved.ticks).toBeUndefined()
  press('Back')
  expect(screen.getByLabelText('Amount in')).toHaveValue('3,100.00')
  press('Cancel')
  expect(heading()).toMatch(/^Send £/)
})

it('skipping leaves the moves to do, and coming back finds them', () => {
  open(paid(liveOnExample(), 560000))
  press('Skip to your 3 moves')
  expect(heading()).toMatch(/^Send £/)
  cleanup()
  open(saved)
  expect(heading()).toBe('Before your usual moves')
})

it('makes a low payday up from the pot, and sends it where the pay lands', () => {
  open(liveOnExample())
  confirm('2750')
  expect(moves()).toEqual(['Move £350.00 from Contractor savings', 'Send £350.00 to Barclays Ada'])
  press('Sent it'); press('Sent it')
  expect(potBalance(saved, 'contractor', TODAY).balancePence).toBe(155000)
})

it('says an amount is needed, and changes nothing', () => {
  open(liveOnExample())
  press('Confirm')
  expect(screen.getByRole('alert')).toHaveTextContent('Enter the amount that came in')
  confirm('five')
  expect(screen.getByLabelText('Amount in')).toHaveAttribute('aria-invalid', 'true')
  expect(saved.payConfirmations).toBeUndefined()
  confirm('0')
  expect(moves()[0]).toBe('Move £1,900.00 from Contractor savings')
})

it('asks only for the difference when the amount is corrected after some moves are made', () => {
  open(paid(liveOnExample(), 560000))
  press('Sent it'); press('Sent it'); press('Sent it')
  press('Change'); confirm('6000')
  expect(moves()).toEqual(['Send £400.00 more to Monzo Ada', 'Move £800.00 to Course fees', 'Move £400.00 more to Contractor savings'])
  press('Sent it')
  expect(amounts()[0]).toEqual(['ada:fund:extra:out:monzo', 290000])
  // Undo puts back what had gone before it.
  press('Undo')
  expect(amounts()[0]).toEqual(['ada:fund:extra:out:monzo', 250000])
  press('Change'); confirm('5000')
  expect(moves()).toEqual(['Send £2,500.00 to Monzo Ada', 'Move £800.00 to Course fees', 'Move £1,700.00 to Contractor savings', 'Move £600.00 from Contractor savings', 'Send £600.00 to Barclays Ada'])
  press('Sent it'); press('Sent it')
  expect(potBalance(saved, 'contractor', TODAY).balancePence).toBe(190000 + 110000)
  expect(extraSteps(saved, MONTH, 'ada', TODAY).every(step => !step.amountPence)).toBe(true)
})

it('undoes the amount from its toast, and keeps a move already made', () => {
  open(liveOnExample())
  confirm('5600')
  press('Undo')
  expect(heading()).toBe('How much came in?')
  expect(saved.payConfirmations).toBeUndefined()
  confirm('5600'); press('Sent it')
  press('Change'); press('Cancel')
  expect(moves()).toHaveLength(3)
})

it('Not yet asks again later and records no amount', () => {
  open(liveOnExample())
  press('Not yet')
  expect(saved.payConfirmations![MONTH]!.ada).toEqual({ notYetOn: TODAY, notYetAt: NOW.toISOString() })
  expect(onClose).toHaveBeenCalledOnce()
})

it('opens moves left from a month that’s behind, with nothing after them but Home', () => {
  open(paid(liveOnExample(), 560000), { today: '2027-02-20', payOf: 'ada' })
  expect(heading()).toBe('Where your pay goes')
  press('Back to Home')
  expect(onClose).toHaveBeenCalledOnce()
})

it('isn’t there for anyone who doesn’t live on a set amount', () => {
  open(confirmPay(liveOnExample(null), MONTH, 'ada', NOW, 'ada'))
  expect(heading()).toMatch(/^Send £/)
  expect(screen.queryByRole('button', { name: 'Back' })).not.toBeInTheDocument()
})

it('Home’s “Yes, it’s in” leads to the amount, names no pay it can’t know, and keeps skipped moves to do', () => {
  const home = (document: BudgetDocument) => { function Harness() { const [value, setValue] = useState(document); saved = value; return <Home document={value} setDocument={setValue} today={TODAY} onOpen={onOpen}/> } render(<Harness/>) }
  home(liveOnExample())
  expect(screen.getByRole('region', { name: 'Next' })).not.toHaveTextContent('£')
  fireEvent.click(screen.getByRole('button', { name: 'Yes, it’s in' }))
  expect(onOpen).toHaveBeenCalledWith({ flow: 'transfers', month: MONTH, person: 'ada' })
  expect(saved.payConfirmations).toBeUndefined()
  cleanup()
  home(paid(liveOnExample(), 560000))
  expect(screen.getByRole('button', { name: /Move the rest of your pay/ })).toHaveTextContent('3 moves to make')
  for (const total of ['£2,500', '£1,700', '£800', '£5,600', 'Contractor savings', 'Course fees']) expect(document.body).not.toHaveTextContent(total)
  cleanup()
  home(confirmPay(liveOnExample(null), MONTH, 'ada', NOW, 'ada'))
  expect(screen.queryByText('Move the rest of your pay')).not.toBeInTheDocument()
})

it('Payday says what came in and opens it again', () => {
  const show = (document: BudgetDocument) => render(<PayCameIn document={document} month={MONTH} person="ada" today={TODAY} onOpen={onOpen}/>)
  show(paid(liveOnExample(), 310000))
  expect(screen.getByText('£3,100.00 of pay came in.')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Change' }))
  expect(onOpen).toHaveBeenCalledWith({ flow: 'transfers', month: MONTH, person: 'ada' })
  cleanup()
  show(paid(liveOnExample(), 560000))
  expect(screen.getByRole('button', { name: 'Do them' })).toBeInTheDocument()
  cleanup()
  expect(show(liveOnExample(null)).container).toBeEmptyDOMElement()
  open(paid(liveOnExample(), 310000), { payOf: 'ada' })
  expect(heading()).toBe('How much came in?')
})

it('says the last goal payment is the last', () => {
  open(liveOnExample({ ...LIVE_ON_RULE, goal: { ...LIVE_ON_RULE.goal!, leftPence: 30000 } }))
  type('5600')
  expect(screen.getByText('£300.00').parentElement).toHaveTextContent('The last one')
  expect(screen.getByText('£2,200.00')).toBeInTheDocument()
})
