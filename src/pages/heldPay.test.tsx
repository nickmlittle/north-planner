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
import { recordMove } from '../domain/setAside'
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
