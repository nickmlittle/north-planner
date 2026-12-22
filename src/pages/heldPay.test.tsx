// @vitest-environment jsdom
// Ada has copied the bill's amount and gone to the bank when Ben changes the bill. What Pay showed is what was paid.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { StrictMode, useState, type Dispatch, type SetStateAction } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { newBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { billSum } from '../domain/billSum'
import { markWaiting } from '../domain/cardSorting'
import { SETTLE_PAY_KEY, setSettleTick } from '../domain/cardStatements'
import { emptyCardTracker, type CardTransaction } from '../domain/cardTracker'
import { floatTopUpId } from '../domain/payFloat'
import { recordMove } from '../domain/setAside'
import { recordGapMove, undoGapMove } from '../domain/setAsideCheck'
import { pot, tx } from '../domain/sort.testkit'
import { PayPage } from './PayPage'
import { renderShared } from './shared.testkit'

const api = vi.hoisted(() => ({ getHouseholdBudgetRoute: vi.fn(), readHouseholdBudget: vi.fn(), submitHouseholdBudget: vi.fn() }))
vi.mock('../state/householdBudgetApi', async original => ({ ...await original<typeof import('../state/householdBudgetApi')>(), ...api }))

type Change = (document: BudgetDocument) => BudgetDocument
const NOV = 'amex:2026-11-24', DEC = 'amex:2026-12-24', NOW = new Date('2026-12-18T10:00:00Z')
const row = (id: string, amountPence: number, overrides: Partial<CardTransaction> = {}) => tx(id, '2026-11-20', id.toUpperCase(), amountPence, { statementKey: NOV, ...overrides })
const add = (...rows: CardTransaction[]): Change => document => ({ ...document, card: { ...document.card!, transactions: [...document.card!.transactions, ...rows] } })
/** November's £50.00: £14.00 is in the Amex pot, and £36.00 waits on Ada, so the pot is that much short. */
function household(): BudgetDocument {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  document.workflow.setupComplete = true
  document.budget.accounts = [{ id: 'joint', name: 'Monzo Joint', provider: 'Monzo', ownerPersonIds: ['ada', 'ben'] }]
  document.budget.pots = [{ id: 'amex-pot', name: 'Amex', accountId: 'joint', kind: 'credit-card' }, { id: 'bills', name: 'Bills', accountId: 'joint' }]
  document.card = {
    ...emptyCardTracker(),
    cards: [{ id: 'amex', name: 'Amex', closeDay: 24, dueDaysAfterClose: 25, payFromAccountId: 'joint', cardholders: [{ suffix: '41001', personId: 'ada' }, { suffix: '41009', personId: 'ben' }], setAside: { potId: 'amex-pot', fromCloseDate: '2026-11-24' } }],
    transactions: [row('tesco', 1400, { sort: { lines: [{ amountPence: 1400, destination: pot('bills') }], by: 'person', at: '2026-11-21T09:00:00.000Z' } }), row('question', 3600)],
  }
  return markWaiting(recordMove(document, 'amex', ['tesco'], new Date('2026-12-01T09:00:00Z'), 'm1'), 'question', { kind: 'person', personId: 'ada' }, undefined, new Date('2026-11-21T09:00:00Z'))
}
const page = (key: string | null, today = '2026-12-18') => (document: BudgetDocument, setDocument: Dispatch<SetStateAction<BudgetDocument>>) => <StrictMode><PayPage document={document} setDocument={setDocument} statementKey={key} today={today} onMove={() => {}} onAnswer={() => {}} onSort={() => {}}/></StrictMode>

let app: ReturnType<typeof renderShared>
const settle = () => act(() => vi.advanceTimersByTimeAsync(1100))
const show = async (document: BudgetDocument, key: string | null = NOV) => { app = renderShared(api, document, page(key)); await settle() }
const press = async (name: string | RegExp) => { fireEvent.click(screen.getByRole('button', { name })); await settle() }
const paid = (key = NOV) => app.server.document.card!.statements[key]?.ticks?.[SETTLE_PAY_KEY]?.amountPence
const asked = () => screen.getByRole('button', { name: /^Copy/ }).textContent
const clip = () => vi.mocked(window.navigator.clipboard.writeText).mock.calls.flat().at(-1)
const pay = (pence: number | null): Change => document => setSettleTick(document, NOV, SETTLE_PAY_KEY, pence, NOW)

beforeEach(() => {
  vi.resetAllMocks()
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
  localStorage.setItem('north.transferPerson', 'ada')
  vi.stubGlobal('navigator', { ...window.navigator, clipboard: { writeText: vi.fn(async () => {}) } })
})
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear() })

it.each([['up', 1500, 6500], ['down', -1500, 3500]])('records the bill as it was shown when it goes %s', async (_, extra, now) => {
  await show(household())
  await press('Copy £50.00')
  await app.comesBack(add(row('late', extra)))
  expect(asked()).toBe('£50.00')
  await press(/^Copy/)
  expect(clip()).toBe('50.00')
  await press('Paid it')
  expect(paid()).toBe(5000)
  expect(screen.getByText(/^Paid 18 December · £50\.00 from the Amex pot/)).toBeInTheDocument()
  expect(billSum(app.server.document, NOV, '2026-12-18')!.billPence).toBe(now)
  // Undo is a fresh look: the bill as it is.
  fireEvent.click(within(document.querySelector<HTMLElement>('.toast')!).getByRole('button', { name: 'Undo' }))
  await settle()
  expect(paid()).toBeUndefined()
  expect(asked()).toBe(`£${now / 100}.00`)
  await press('Paid it')
  expect(paid()).toBe(now)
})

it('works out what the pot is short, and the top-up, from the amount shown', async () => {
  await show(household())
  const short = () => screen.getByText(/The Amex pot is/).textContent
  expect(short()).toMatch(/£36\.00 short/)
  await press('Top up')
  await app.comesBack(add(row('late', 1500)))
  expect(short()).toMatch(/£36\.00 short/)
  expect(screen.getByText('Where do you want to take £36.00 from?')).toBeInTheDocument()
  // What has come into the pot since still counts.
  await app.comesBack(document => recordMove({ ...document, card: { ...document.card!, transactions: document.card!.transactions.map(each => each.id === 'question' ? { ...each, waiting: undefined, sort: { lines: [{ amountPence: 3600, destination: pot('bills') }], by: 'person' as const, at: NOW.toISOString() } } : each) } }, 'amex', ['question'], NOW, 'm2'))
  expect(screen.getByText('✓ The Amex pot covers it')).toBeInTheDocument()
  expect(asked()).toBe('£50.00')
})

it('shows the bill as it is once it’s opened again, or after someone pays it and takes that back', async () => {
  await show(household())
  await app.comesBack(add(row('late', 1500)))
  expect(asked()).toBe('£50.00')
  await app.comesBack(pay(6500))
  expect(screen.getByText(/^Paid 18 December · £65\.00/)).toBeInTheDocument()
  await app.comesBack(pay(null))
  expect(asked()).toBe('£65.00')
  await app.comesBack(add(row('later', 500)))
  expect(asked()).toBe('£65.00')
  cleanup()
  await show(app.server.document)
  expect(asked()).toBe('£70.00')
})

it('unticking Paid shows the bill as it is', async () => {
  await show(household())
  await app.comesBack(add(row('late', 1500)))
  await press('Paid it')
  await press('Untick Paid')
  expect(asked()).toBe('£65.00')
})

it('holds each bill on its own when another takes its place', async () => {
  const start = add(row('december', 7700, { date: '2026-12-02', statementKey: DEC }))(household())
  let turn: (key: string) => void = () => {}
  const Switch = ({ document, setDocument }: { document: BudgetDocument; setDocument: Dispatch<SetStateAction<BudgetDocument>> }) => {
    const [key, setKey] = useState(NOV)
    turn = setKey
    return page(key)(document, setDocument)
  }
  app = renderShared(api, start, (document, setDocument) => <Switch document={document} setDocument={setDocument}/>)
  await settle()
  await app.comesBack(add(row('late', 1500), row('gift', 300, { statementKey: DEC })))
  expect(asked()).toBe('£50.00')
  act(() => turn(DEC))
  expect(asked()).toBe('£80.00')
  act(() => turn(NOV))
  expect(asked()).toBe('£65.00')
})

describe('Upload again', () => {
  const sample = () => new File([new Uint8Array(readFileSync(resolve(process.cwd(), 'docs/fixtures/amex-export-sample.xlsx')))], 'activity.xlsx')
  const upload = async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }))
    const dialog = screen.getByRole('dialog', { name: 'Upload' })
    // Reading the file takes real time.
    vi.useRealTimers()
    vi.useFakeTimers({ toFake: ['Date'], now: NOW })
    fireEvent.change(within(dialog).getByLabelText('Choose the Excel file'), { target: { files: [sample()] } })
    await waitFor(() => expect(dialog.querySelector('.bring-in-file-name')).toBeInTheDocument())
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }))
  }
  const billOf = (document: BudgetDocument) => billSum(document, NOV, '2026-12-18')!.billPence

  it('shows the bill it brought in, and holds that', async () => {
    await show(household())
    await app.comesBack(add(row('late', 1500)))
    expect(asked()).toBe('£50.00')
    await upload()
    const now = billOf(app.editor.current.document!)
    expect(now).toBeGreaterThan(6500)
    const shown = asked()
    expect(shown!.replace(/[£,.]/g, '')).toBe(String(now))
    await app.otherSaves(document => document)
    expect(asked()).toBe(shown)
  })

  it('does so for a budget kept only on this device', async () => {
    let latest = household()
    const Local = () => {
      const [current, setCurrent] = useState(latest)
      return page(NOV)(current, update => setCurrent(value => latest = typeof update === 'function' ? update(value) : update))
    }
    render(<Local/>)
    expect(asked()).toBe('£50.00')
    await upload()
    const now = billOf(latest)
    expect(now).toBeGreaterThan(5000)
    expect(asked()!.replace(/[£,.]/g, '')).toBe(String(now))
    fireEvent.click(screen.getByRole('button', { name: 'Paid it' }))
    expect(latest.card!.statements[NOV]!.ticks![SETTLE_PAY_KEY]!.amountPence).toBe(now)
  })
})

const button = (name: string | RegExp, within_: HTMLElement = document.body) => within(within_).getByRole('button', { name })
const ticks = () => Object.fromEntries(Object.entries(app.server.document.card!.statements).flatMap(([key, each]) => each.ticks?.[SETTLE_PAY_KEY] ? [[key, each.ticks[SETTLE_PAY_KEY].amountPence]] : []))
const undoToast = async () => { fireEvent.click(button('Undo', document.querySelector<HTMLElement>('.toast')!)); await settle() }

describe('Paid it, when no bill is named', () => {
  const two = add(row('december', 7700, { date: '2026-12-02', statementKey: DEC }))
  const LATER = new Date('2026-12-28T10:00:00Z')
  const showTwo = async () => { vi.setSystemTime(LATER); app = renderShared(api, two(household()), page(null, '2026-12-28')); await settle() }

  const payDecember: Change = document => setSettleTick(document, DEC, SETTLE_PAY_KEY, 7700, LATER)

  it('pays one bill for a double tap, and the next for a press meant for it', async () => {
    await showTwo()
    expect(asked()).toBe('£77.00')
    fireEvent.click(button('Paid it'))
    expect(asked()).toBe('£50.00')
    fireEvent.click(button('Paid it'))
    await act(() => vi.advanceTimersByTimeAsync(400))
    fireEvent.click(button('Paid it'))
    await settle()
    expect(ticks()).toEqual({ [DEC]: 7700 })
    await press('Paid it')
    expect(ticks()).toEqual({ [NOV]: 5000, [DEC]: 7700 })
  })

  it('ignores a press that lands as Ben’s payment turns the page to the next bill', async () => {
    await showTwo()
    await app.comesBack(payDecember)
    expect(asked()).toBe('£50.00')
    fireEvent.click(button('Paid it'))
    await settle()
    expect(ticks()).toEqual({ [DEC]: 7700 })
    await press('Paid it')
    expect(ticks()).toEqual({ [NOV]: 5000, [DEC]: 7700 })
  })
})

it('shows a bill as it is when Ben unticks it, after the page had turned to nothing to pay', async () => {
  app = renderShared(api, household(), page(null))
  await settle()
  expect(asked()).toBe('£50.00')
  await press('Paid it')
  expect(screen.getByText('Nothing to pay')).toBeInTheDocument()
  await app.comesBack(document => pay(null)(add(row('late', 1500))(document)))
  expect(asked()).toBe('£65.00')
  await settle()
  await press('Paid it')
  expect(paid()).toBe(6500)
})

describe('Paid it, when Ben has paid the bill', () => {
  const bens: Change = document => setSettleTick(document, NOV, SETTLE_PAY_KEY, 4900, new Date('2026-12-17T10:00:00Z'))

  it('changes nothing, and shows Ben’s payment', async () => {
    await show(household())
    const paidIt = button('Paid it')
    // Ben's payment is in the budget and not drawn yet.
    act(() => { app.editor.current.setDocument(bens); fireEvent.click(paidIt) })
    await settle()
    expect(paid()).toBe(4900)
    expect(screen.getByText(/^Paid 17 December · £49\.00/)).toBeInTheDocument()
    expect(document.querySelector('.toast')).not.toHaveTextContent('Paid the November bill')
  })

  it('Undo leaves a payment Ben makes after Ada’s', async () => {
    await show(household())
    await press('Paid it')
    await app.comesBack(bens)
    await undoToast()
    expect(paid()).toBe(4900)
    expect(document.querySelector('.toast')).toHaveTextContent('Changed since, so it wasn’t undone')
  })
})

describe('a top-up on Pay', () => {
  const gaps = () => (app.server.document.card!.gapMoves ?? []).map(each => each.pence)
  const steps = () => [...document.querySelectorAll<HTMLElement>('.top-up .step')]
  const lines = () => steps().map(each => each.querySelector('.step__text')!.textContent)
  const isCopied = (each: HTMLElement) => /Copied/.test(each.textContent!)
  const take = async (index: number, amount?: string) => {
    if (amount) fireEvent.change(screen.getByLabelText('Amount'), { target: { value: amount } })
    fireEvent.click(screen.getAllByRole('radio')[index]!)
    await press('Take it from here')
  }
  const copyStep = (each: HTMLElement) => act(async () => { fireEvent.click(button(/^Copy/, each)) })
  /** Ben sorts £15.00 of the £36.00 question and moves it in, and the other £21.00 is still to answer. */
  const benMoves: Change = document => recordMove({ ...document, card: { ...document.card!, transactions: [...document.card!.transactions.map(each => each.id === 'question' ? { ...each, amountPence: 2100 } : each),
    row('bens', 1500, { sort: { lines: [{ amountPence: 1500, destination: pot('bills') }], by: 'person', at: NOW.toISOString() } })] } }, 'amex', ['bens'], NOW, 'm2')

  /** Ben tops the pot up by this much too. */
  const benTops = (pence: number): Change => document => recordGapMove(document, 'amex', -pence, NOW, floatTopUpId(NOV, 'ben'), { kind: 'account', accountId: 'joint' })

  it.each([['less', benMoves, 'The Amex pot is £21.00 short', []], ['nothing', benTops(3600), '✓ The Amex pot covers it', [-3600]]])('records the move as it was shown when %s is short now', async (_, change, now, bens) => {
    await show(household())
    await press('Top up')
    await take(0)
    await copyStep(steps()[0]!)
    await app.comesBack(change)
    expect(document.body).toHaveTextContent(now)
    expect(lines()).toEqual(['Move £36.00 from Monzo Joint into the Amex pot'])
    expect(isCopied(steps()[0]!)).toBe(true)
    expect(clip()).toBe('36.00')
    await press('Sent it')
    expect(gaps()).toEqual([...bens, -3600])
    expect(document.querySelector('.toast')).toHaveTextContent('Moved £36.00 into the Amex pot')
  })

  it('asks for the rest when more is short, and keeps the move', async () => {
    await show(benTops(1500)(household()))
    await press('Top up')
    await take(0)
    await app.comesBack(document => undoGapMove(document, floatTopUpId(NOV, 'ben')))
    expect(lines()).toEqual(['Move £21.00 from Monzo Joint into the Amex pot'])
    expect(screen.getByText('£15.00 still to find')).toBeInTheDocument()
    await press('Sent it')
    expect(gaps()).toEqual([-2100])
    expect(screen.getByText('£15.00 still to find')).toBeInTheDocument()
  })

  it('records each move as it’s sent, and takes back only that one', async () => {
    await show(household())
    await press('Top up')
    await take(0, '20.00')
    fireEvent.click(button('Sent it'))
    await settle()
    expect(gaps()).toEqual([-2000])
    expect(screen.getByText('£16.00 still to find')).toBeInTheDocument()
    await take(0)
    expect(lines()).toEqual(['Move £20.00 from Monzo Joint into the Amex pot', 'Move £16.00 from Bills · Monzo Joint into the Amex pot'])
    fireEvent.click(button('Undo', steps()[0]!))
    await settle()
    expect(gaps()).toEqual([])
    fireEvent.click(button('Sent it', steps()[1]!))
    await settle()
    expect(gaps()).toEqual([-1600])
    // Leaving now keeps what was sent, and asks only for the rest.
    cleanup()
    await show(app.server.document)
    expect(screen.getByText(/The Amex pot is/)).toHaveTextContent('£20.00 short')
  })

  it('says Copied beside one step at a time, and not once the bill or a list is copied', async () => {
    await show(household())
    await press('Top up')
    await take(0, '20.00')
    await take(0)
    const [first, second] = steps() as [HTMLElement, HTMLElement]
    await copyStep(first)
    expect([first, second].map(isCopied)).toEqual([true, false])
    await copyStep(second)
    expect(clip()).toBe('16.00')
    expect([first, second].map(isCopied)).toEqual([false, true])
    await act(async () => { fireEvent.click(button('Copy £50.00')) })
    expect([first, second].map(isCopied)).toEqual([false, false])
  })

  it('starts afresh once the bill has been paid and unticked', async () => {
    await show(household())
    await press('Top up')
    await take(0, '20.00')
    await press('Sent it')
    await app.comesBack(pay(5000))
    await app.comesBack(pay(null))
    expect(screen.getByText(/The Amex pot is/)).toHaveTextContent('£16.00 short')
    expect(steps()).toEqual([])
    await press('Top up')
    expect(screen.getByText('Where do you want to take £16.00 from?')).toBeInTheDocument()
  })

  it('doesn’t pay the bill with the tail of a double tap on its last Sent it', async () => {
    await show(household())
    await press('Top up')
    await take(0)
    fireEvent.click(button('Sent it'))
    fireEvent.click(button('Paid it'))
    await settle()
    expect(gaps()).toEqual([-3600])
    expect(paid()).toBeUndefined()
    await press('Paid it')
    expect(paid()).toBe(5000)
  })

  it('goes when the page turns to another bill', async () => {
    vi.setSystemTime(new Date('2026-12-28T10:00:00Z'))
    app = renderShared(api, add(row('december', 7700, { date: '2026-12-02', statementKey: DEC }))(household()), page(null, '2026-12-28'))
    await settle()
    await press('Top up')
    await take(0)
    await app.comesBack(document => setSettleTick(document, DEC, SETTLE_PAY_KEY, 7700, NOW))
    expect(asked()).toBe('£50.00')
    expect(steps()).toEqual([])
  })
})
